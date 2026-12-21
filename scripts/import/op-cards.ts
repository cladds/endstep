// One Piece cards and sets from optcgapi.com into public.cards / public.sets (service role SQL),
// plus one leader archetype per Leader card as endstep-bot revisions.
//
//   node --experimental-strip-types scripts/import/op-cards.ts <out-dir> [--refresh] [--offline]
//
// Dry run by design: responses are cached in .scrape/op/optcgapi/ (one request every 2s, --refresh to
// re-fetch) and the output is SQL files. Nothing touches the database. --offline skips the read-only
// lookup of existing leader archetypes (then every leader gets a revision; reruns are harmless because
// ids come from the leader card id).
//
// Order to apply: op-cards.sql (cards and sets) before op-leaders.sql (archetypes reference cards).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { OPTCG_API, OPTCG_UA, opCardRows, setNameMap, type OptcgCard, type OptcgDeck, type OptcgSet } from "../../lib/import/op-cards.ts";
import { leaderArchetype } from "../../lib/import/op-leaders.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
const CACHE = ".scrape/op/optcgapi";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const q = (v: unknown) => (v == null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const j = (v: unknown) => `'${JSON.stringify(v ?? null).replace(/'/g, "''")}'::jsonb`;
const arr = (v: string[]) => `ARRAY[${v.map(q).join(", ")}]::text[]`;

let requests = 0;
async function get<T>(endpoint: string, refresh: boolean): Promise<T> {
  const file = `${CACHE}/${endpoint}.json`;
  if (!refresh && existsSync(file)) return JSON.parse(readFileSync(file, "utf8"));
  if (requests++) await sleep(2000);
  const r = await fetch(`${OPTCG_API}/${endpoint}/`, { headers: { "user-agent": OPTCG_UA } });
  if (!r.ok) throw new Error(`${endpoint}: ${r.status}`);
  const text = await r.text();
  writeFileSync(file, text);
  return JSON.parse(text);
}

async function main() {
  const [outDir, ...rest] = process.argv.slice(2);
  if (!outDir) throw new Error("usage: op-cards.ts <out-dir> [--refresh] [--offline]");
  const refresh = rest.includes("--refresh");
  mkdirSync(outDir, { recursive: true });
  mkdirSync(CACHE, { recursive: true });

  const sets = await get<OptcgSet[]>("allSets", refresh);
  const decks = await get<OptcgDeck[]>("allDecks", refresh);
  const boosters = await get<OptcgCard[]>("allSetCards", refresh);
  const starters = await get<OptcgCard[]>("allSTCards", refresh);
  // allPromoCards is listed in the docs but returned 404 on 2026-12-21; promos reprinted in sets still come through
  const { cards, sets: setRows, skipped } = opCardRows([...boosters, ...starters], setNameMap(sets, decks));

  const cardSql = cards.map((c) =>
    `('op', ${q(c.id)}, ${q(c.name)}, ${q(c.cost)}, ${q(c.power)}, ${q(c.type_text)}, ${arr(c.types)}, ${j(c.printings)}, ${j(c.legality)}, ${j(c.attributes)})`);
  const chunks: string[] = [];
  for (let i = 0; i < cardSql.length; i += 1000) {
    chunks.push(`insert into cards (game_id, id, name, cost, power, type_text, types, printings, legality, attributes) values\n${cardSql.slice(i, i + 1000).join(",\n")}\non conflict (game_id, id) do update set name = excluded.name, cost = excluded.cost, power = excluded.power, type_text = excluded.type_text, types = excluded.types, printings = excluded.printings, attributes = excluded.attributes, synced_at = now();`);
  }
  chunks.push(`insert into sets (game_id, id, name, series, card_count, attributes) values\n${setRows.map((s) => `('op', ${q(s.id)}, ${q(s.name)}, ${q(s.series)}, ${s.card_count}, ${j(s.attributes)})`).join(",\n")}\non conflict (game_id, id) do update set name = excluded.name, series = excluded.series, card_count = excluded.card_count, synced_at = now();`);
  writeFileSync(`${outDir}/op-cards.sql`, `begin;\n${chunks.join("\n")}\ncommit;\n`);

  // leaders: one archetype per Leader card id; skip ones already on the wiki
  let have = new Set<string>();
  if (!rest.includes("--offline")) {
    const r = await fetch(`${SUPABASE}/rest/v1/archetypes?select=id,card_id&game_id=eq.op`, { headers: { apikey: ANON, Range: "0-9999" } });
    if (r.ok) have = new Set((await r.json()).flatMap((a: any) => [a.id, a.card_id].filter(Boolean)));
  }
  const leaders = cards.filter((c) => c.type_text === "Leader").map((c) => leaderArchetype(c));
  const fresh = leaders.filter((a) => !have.has(a.id) && !have.has(a.card_id));
  const revs = fresh.map((a) => `('archetype', '${a.id}', ${j(a)}, 'Import: leader from card data', 'https://optcgapi.com/api/sets/card/${a.card_id}/', '${BOT}')`);
  writeFileSync(`${outDir}/op-leaders.sql`, revs.length
    ? `begin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\ninsert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n${revs.join(",\n")};\ncommit;\n`
    : "-- nothing\n");

  const report = {
    requests, raw_rows: boosters.length + starters.length, cards: cards.length, sets: setRows.length, leaders: leaders.length,
    leader_revisions: fresh.length, skipped_ids: skipped,
    by_type: Object.fromEntries([...new Set(cards.map((c) => c.type_text))].map((t) => [t, cards.filter((c) => c.type_text === t).length])),
    newest_sets: setRows.filter((s) => /^OP1[6-9]|^EB0[5-9]/.test(s.id)).map((s) => `${s.id} ${s.name} (${s.card_count})`),
    sample_cards: cards.filter((c) => c.id.startsWith("OP18-")).slice(0, 3),
    sample_leaders: leaders.filter((l) => /^OP1[2-8]-/.test(l.card_id)).slice(0, 12).map((l) => `${l.card_id} ${l.name} (${l.slug})`),
  };
  writeFileSync(`${outDir}/op-cards-report.json`, JSON.stringify({ ...report, leader_names: leaders.map((l) => `${l.card_id} ${l.name}`) }, null, 2));
  console.log(JSON.stringify(report, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
