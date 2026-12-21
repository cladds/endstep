// Round-by-round matches from fabtcg.com coverage, as endstep-bot revisions.
//
//   node --experimental-strip-types scripts/import/fabtcg-matches.ts <out-dir> [standings-dry-dir]
//
// Reads .scrape/results.jsonl (one coverage results page per line). Events and players are found
// through the standings import: results with source_key fabtcg:standing:<slug>:<name>, then by name
// among that event's results. Pass the standings importer's out dir to dry-run before it is applied.
// Needs migration 20261218171424_match_keys (matches.source_key, matches.result).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { matchHero, normalise } from "../../lib/import/core.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";

type Side = { name: string; country: string | null; hero: string; won: boolean } | null;
type Page = { url: string; meta: { slug: string; round: number; name: string; stage: string }; data: { table: number | null; a: Side; b: Side }[] | null };
type ResultRow = { id: string; event_id: string; player_id: string; archetype_id: string | null; source_key: string | null };
type Rev = { id: string; data: Record<string, unknown>; source: string };

async function api<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    // stable order, or Range paging can skip and repeat rows between pages
    const p = /[?&]order=/.test(path) ? path : path + (path.includes("?") ? "&" : "?") + "order=id";
    const r = await fetch(`${SUPABASE}/rest/v1/${p}`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const page = (await r.json()) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

/** revision snapshots from an importer's SQL file */
function revisionsIn(file: string): Record<string, any>[] {
  if (!existsSync(file)) return [];
  const sql = readFileSync(file, "utf8");
  return [...sql.matchAll(/\('\w+', '[0-9a-f-]+', '((?:[^']|'')*)'::jsonb/g)].map((m) => JSON.parse(m[1].replace(/''/g, "'")));
}

/** stable uuid from a source key, so reimports hit the same rows */
function keyId(key: string) {
  const h = createHash("md5").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function sqlFile(rows: Rev[]) {
  if (!rows.length) return "-- nothing to insert\n";
  const chunks: string[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    chunks.push(`insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n` + rows.slice(i, i + 500).map((r) =>
      `('match', '${r.id}', '${JSON.stringify(r.data).replace(/'/g, "''")}'::jsonb, 'Import: round result from official coverage', '${r.source.replace(/'/g, "''")}', '${BOT}')`).join(",\n") + ";");
  }
  return chunks.join("\n\n") + "\n";
}

async function main() {
  const [outDir, dryDir] = process.argv.slice(2);
  if (!outDir) throw new Error("usage: fabtcg-matches.ts <out-dir> [standings-dry-dir]");
  mkdirSync(outDir, { recursive: true });

  const pages: Page[] = readFileSync(".scrape/results.jsonl", "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const heroes = await api<{ id: string; name: string; slug: string }>("archetypes?select=id,name,slug&game_id=eq.fab&deleted_at=is.null");
  const players = await api<{ id: string; name: string }>("players?select=id,name&deleted_at=is.null");
  const fabEvents = new Set((await api<{ id: string }>("events?select=id&game_id=eq.fab")).map((e) => e.id));
  const results = (await api<ResultRow>("results?select=id,event_id,player_id,archetype_id,source_key&deleted_at=is.null")).filter((r) => fabEvents.has(r.event_id));

  // dry run: add what the standings import would create
  if (dryDir) {
    for (const p of revisionsIn(`${dryDir}/02-players.sql`)) players.push({ id: p.id, name: p.name });
    const byId = new Map(results.map((r, i) => [r.id, i]));
    for (const r of revisionsIn(`${dryDir}/03-results.sql`)) {
      const row = { id: r.id, event_id: r.event_id, player_id: r.player_id, archetype_id: r.archetype_id ?? null, source_key: r.source_key ?? null };
      const i = byId.get(r.id);
      if (i == null) { byId.set(r.id, results.length); results.push(row); } else results[i] = row;
    }
  }

  const nameOf = new Map(players.map((p) => [p.id, p.name]));
  const byKey = new Map<string, ResultRow>();
  const eventOfSlug = new Map<string, string>();
  const byEvent = new Map<string, Map<string, ResultRow>>();
  for (const r of results) {
    if (r.source_key?.startsWith("fabtcg:standing:")) {
      byKey.set(r.source_key, r);
      eventOfSlug.set(r.source_key.split(":")[2], r.event_id);
    }
    const n = nameOf.get(r.player_id);
    if (!n) continue;
    if (!byEvent.has(r.event_id)) byEvent.set(r.event_id, new Map());
    byEvent.get(r.event_id)!.set(normalise(n), r);
  }

  const report = { pages: pages.length, matches: 0, byes: 0, draws: 0, top_cut: 0, unmapped_events: [] as string[],
    unmapped_players: 0, unmapped_examples: [] as string[], skipped_matches: 0, unmatched_heroes: {} as Record<string, number> };
  const revs: Rev[] = [];
  const seen = new Set<string>();

  for (const page of pages) {
    const { slug, round, stage } = page.meta;
    const eventId = eventOfSlug.get(slug);
    if (!eventId) { if (!report.unmapped_events.includes(slug)) report.unmapped_events.push(slug); continue; }
    const field = byEvent.get(eventId);
    const find = (s: Side) => {
      if (!s?.name) return null;
      const r = byKey.get(`fabtcg:standing:${slug}:${normalise(s.name)}`) ?? field?.get(normalise(s.name)) ?? null;
      if (!r) { report.unmapped_players++; if (report.unmapped_examples.length < 15) report.unmapped_examples.push(`${s.name} (${slug})`); }
      return r;
    };
    const hero = (s: Side, r: ResultRow | null) => {
      if (!s?.hero || s.hero === "N/A") return r?.archetype_id ?? null;
      const h = matchHero(s.hero, heroes);
      if (!h) report.unmatched_heroes[s.hero] = (report.unmatched_heroes[s.hero] ?? 0) + 1;
      return h?.id ?? r?.archetype_id ?? null;
    };

    (page.data ?? []).forEach((raw, i) => {
      // a bye shows as an opponent called "Player 1" / "Player 2" with hero "N/A"
      const isBye = (x: Side) => !x || (/^player [12]$/i.test(x.name.trim()) && (!x.hero || x.hero === "N/A"));
      if (isBye(raw.a) && isBye(raw.b)) return; // empty table
      const m = isBye(raw.a) ? { ...raw, a: raw.b, b: null } : isBye(raw.b) ? { ...raw, b: null } : raw;
      if (!m.a) return;
      const key = `fabtcg:match:${slug}:${round}:${i + 1}`;
      if (seen.has(key)) return;
      seen.add(key);
      const ra = find(m.a), rb = m.b ? find(m.b) : null;
      if (!ra || (m.b && !rb)) { report.skipped_matches++; return; }
      const result = !m.b ? "bye" : m.a!.won ? "a" : m.b.won ? "b" : "draw";
      const id = keyId(key);
      revs.push({ id, source: page.url, data: {
        id, event_id: eventId, stage: stage === "top_cut" ? "top_cut" : "swiss", round, table_no: m.table ?? null,
        player_a: ra.player_id, player_b: rb?.player_id ?? null, archetype_a: hero(m.a, ra), archetype_b: m.b ? hero(m.b, rb) : null,
        winner: result === "a" ? ra.player_id : result === "b" ? rb!.player_id : null, result, score: null, source_key: key, deleted_at: null,
      } });
      report.matches++;
      if (result === "bye") report.byes++;
      if (result === "draw") report.draws++;
      if (stage === "top_cut") report.top_cut++;
    });
  }

  writeFileSync(`${outDir}/04-matches.sql`, sqlFile(revs));
  writeFileSync(`${outDir}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, unmapped_events: report.unmapped_events.length, unmatched_heroes: Object.keys(report.unmatched_heroes).length }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
