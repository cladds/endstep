// Magic: The Gathering cards and sets from Scryfall bulk data into public.cards / public.sets.
//
//   node --experimental-strip-types scripts/import/scryfall-cards.ts [--refresh] [--sql <out.sql>]
//
// Downloads the oracle_cards bulk file and the set list once to .scrape/mtg/scryfall/ (reused until
// --refresh), maps them, and prints counts and the size of the upsert. Never touches the database:
// --sql writes an upsert file to apply by hand (service role), the same shape as the
// sync-mtg-cards function writes. Scryfall: User-Agent + Accept headers, requests >= 100ms apart.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { SCRYFALL_API, SCRYFALL_HEADERS, mtgCardRow, mtgSetRow, oracleBulkUrl, parseBulk, skipReason, sleep, type Skip } from "../../lib/import/scryfall.ts";

const DIR = ".scrape/mtg/scryfall";
const q = (v: unknown) => (v == null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const j = (v: unknown) => `'${JSON.stringify(v ?? null).replace(/'/g, "''")}'::jsonb`;
const arr = (v: string[]) => `ARRAY[${v.map(q).join(", ")}]::text[]`;

async function download(url: string, file: string) {
  const r = await fetch(url, { headers: SCRYFALL_HEADERS });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}

async function main() {
  const args = process.argv.slice(2);
  const refresh = args.includes("--refresh");
  const sqlOut = args.includes("--sql") ? args[args.indexOf("--sql") + 1] : null;
  mkdirSync(DIR, { recursive: true });

  const bulkFile = `${DIR}/oracle-cards.jsonl.gz`, setsFile = `${DIR}/sets.json`;
  if (refresh || !existsSync(bulkFile)) {
    const meta = await oracleBulkUrl();
    await sleep(150);
    console.log(`downloading ${meta.url} (${meta.size ?? "?"} bytes, updated ${meta.updated_at})`);
    // older bulk files were plain .json; gzip either way so the cache has one name
    await download(meta.url, bulkFile + ".tmp");
    const raw = readFileSync(bulkFile + ".tmp");
    writeFileSync(bulkFile, meta.url.endsWith(".gz") ? raw : (await import("node:zlib")).gzipSync(raw));
    await sleep(150);
  }
  if (refresh || !existsSync(setsFile)) await download(`${SCRYFALL_API}/sets`, setsFile);

  const cards = parseBulk(gunzipSync(readFileSync(bulkFile)).toString("utf8"));
  const skipped: Record<Skip, number> = { layout: 0, memorabilia: 0, digital_only: 0, no_oracle_id: 0 };
  const rows: ReturnType<typeof mtgCardRow>[] = [];
  const seen = new Set<string>();
  let dupes = 0;
  for (const c of cards) {
    const why = skipReason(c);
    if (why) { skipped[why]++; continue; }
    const row = mtgCardRow(c);
    if (seen.has(row.id)) { dupes++; continue; }
    seen.add(row.id);
    rows.push(row);
  }
  const sets = ((JSON.parse(readFileSync(setsFile, "utf8")).data ?? []) as any[]).map(mtgSetRow).filter((s): s is NonNullable<ReturnType<typeof mtgSetRow>> => !!s);

  // size of what the sync function would send: PostgREST JSON bodies in 500-row chunks
  const cardBytes = rows.reduce((n, r) => n + Buffer.byteLength(JSON.stringify(r)), 0);
  const setBytes = sets.reduce((n, r) => n + Buffer.byteLength(JSON.stringify(r)), 0);
  const noImage = rows.filter((r) => !r.printings[0].image_url).length;
  const names = new Map<string, number>();
  for (const r of rows) names.set(r.name.toLowerCase(), (names.get(r.name.toLowerCase()) ?? 0) + 1);
  const sameName = [...names].filter(([, n]) => n > 1);

  console.log(JSON.stringify({
    bulk_cards: cards.length, mapped: rows.length, skipped, duplicate_oracle_ids: dupes, without_image: noImage,
    names_shared_by_several_oracle_ids: sameName.length, examples_shared: sameName.slice(0, 5).map(([n]) => n),
    sets: sets.length,
    upsert: { card_rows: rows.length, card_json_mb: +(cardBytes / 1e6).toFixed(1), avg_row_bytes: Math.round(cardBytes / rows.length),
      requests_at_500: Math.ceil(rows.length / 500), set_rows: sets.length, set_json_kb: Math.round(setBytes / 1e3) },
    legal: Object.fromEntries(["standard", "pioneer", "modern", "legacy", "vintage", "pauper", "commander"].map((f) =>
      [f, rows.filter((r) => ["legal", "restricted"].includes((r.legality as Record<string, string>)[f])).length])),
  }, null, 2));
  console.log("sample:", JSON.stringify(rows.find((r) => r.name === "Lightning Bolt") ?? rows[0], null, 2));

  if (sqlOut) {
    const lines = rows.map((r) => `('mtg', ${q(r.id)}, ${q(r.name)}, ${q(r.cost)}, ${q(r.power)}, ${q(r.defense)}, ${q(r.health)}, ${q(r.type_text)}, ${arr(r.types)}, ${arr(r.keywords)}, ${q(r.functional_text)}, ${j(r.printings)}, ${j(r.legality)}, ${j(r.attributes)})`);
    const chunks: string[] = [];
    for (let i = 0; i < lines.length; i += 1000) {
      chunks.push(`insert into cards (game_id, id, name, cost, power, defense, health, type_text, types, keywords, functional_text, printings, legality, attributes) values\n${lines.slice(i, i + 1000).join(",\n")}\non conflict (game_id, id) do update set name = excluded.name, cost = excluded.cost, power = excluded.power, defense = excluded.defense, health = excluded.health, type_text = excluded.type_text, types = excluded.types, keywords = excluded.keywords, functional_text = excluded.functional_text, printings = excluded.printings, legality = excluded.legality, attributes = excluded.attributes, synced_at = now();`);
    }
    const setSql = `insert into sets (game_id, id, name, series, released_on, card_count, symbol_url, url, attributes) values\n${sets.map((s) => `('mtg', ${q(s.id)}, ${q(s.name)}, ${q(s.series)}, ${q(s.released_on)}, ${s.card_count ?? "null"}, ${q(s.symbol_url)}, ${q(s.url)}, ${j(s.attributes)})`).join(",\n")}\non conflict (game_id, id) do update set name = excluded.name, series = excluded.series, released_on = excluded.released_on, card_count = excluded.card_count, symbol_url = excluded.symbol_url, url = excluded.url, attributes = excluded.attributes, synced_at = now();`;
    writeFileSync(sqlOut, `begin;\n${chunks.join("\n")}\n${setSql}\ncommit;\n`);
    console.log(`wrote ${rows.length} cards and ${sets.length} sets to ${sqlOut}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
