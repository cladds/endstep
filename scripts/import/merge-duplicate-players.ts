// Merge duplicate players: same normalised name + same country, results in only one game, never at the
// same event. Everything is re-pointed to the player with the most results; the rest are soft deleted
// and their slugs kept in alternate_ids. Cross-game namesakes are left alone (could be two people).
//
//   node --experimental-strip-types scripts/import/merge-duplicate-players.ts <out-dir>
import { writeFileSync, mkdirSync } from "node:fs";
import { normalise } from "../../lib/import/core.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
async function api<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    // stable order, or Range paging can skip and repeat rows between pages
    const p = /[?&]order=/.test(path) ? path : path + (path.includes("?") ? "&" : "?") + "order=id";
    const r = await fetch(`${SUPABASE}/rest/v1/${p}`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const page = (await r.json()) as T[]; out.push(...page);
    if (page.length < 1000) return out;
  }
}
const strip = ({ created_at: _c, updated_at: _u, ...row }: Record<string, any>) => row;
type Rev = { kind: string; id: string; data: Record<string, any>; summary: string };
const sql = (rows: Rev[]) => {
  if (!rows.length) return "-- nothing\n";
  const chunks: string[] = [];
  for (let i = 0; i < rows.length; i += 500) chunks.push(`insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n` +
    rows.slice(i, i + 500).map((r) => `('${r.kind}', '${r.id}', '${JSON.stringify(r.data).replace(/'/g, "''")}'::jsonb, '${r.summary.replace(/'/g, "''")}', null, '${BOT}')`).join(",\n") + ";");
  return `begin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\n${chunks.join("\n")}\ncommit;\n`;
};

const out = process.argv[2];
if (!out) throw new Error("usage: merge-duplicate-players.ts <out-dir>");
mkdirSync(out, { recursive: true });

const players = await api<Record<string, any>>("players?select=*&deleted_at=is.null");
const groups = new Map<string, Record<string, any>[]>();
for (const p of players) { const k = `${normalise(p.name)}|${p.country ?? ""}`; groups.set(k, [...(groups.get(k) ?? []), p]); }
const dupGroups = [...groups.values()].filter((g) => g.length > 1);
const ids = dupGroups.flat().map((p) => p.id);

const results: Record<string, any>[] = [];
for (let i = 0; i < ids.length; i += 100) results.push(...await api<Record<string, any>>(`results?select=*,events(game_id)&deleted_at=is.null&player_id=in.(${ids.slice(i, i + 100).join(",")})`));
const byPlayer = new Map<string, Record<string, any>[]>();
for (const r of results) byPlayer.set(r.player_id, [...(byPlayer.get(r.player_id) ?? []), r]);

const revs: { players: Rev[]; results: Rev[]; matches: Rev[]; other: Rev[] } = { players: [], results: [], matches: [], other: [] };
const report = { groups: dupGroups.length, merged_players: 0, kept: 0, skipped_shared_event: 0, skipped_cross_game: 0, skipped_claimed: 0, examples: [] as string[] };
const remap = new Map<string, string>(); // dup id -> keeper id

for (const g of dupGroups) {
  // split by the single game each player has results in; multi-game or no-result players stay put
  const byGame = new Map<string, Record<string, any>[]>();
  for (const p of g) {
    const games = new Set((byPlayer.get(p.id) ?? []).map((r) => r.events?.game_id));
    if (games.size !== 1) continue;
    const game = [...games][0];
    byGame.set(game, [...(byGame.get(game) ?? []), p]);
  }
  if (byGame.size > 1) report.skipped_cross_game++;
  for (const [, ps] of byGame) {
    if (ps.length < 2) continue;
    ps.sort((a, b) => (byPlayer.get(b.id)?.length ?? 0) - (byPlayer.get(a.id)?.length ?? 0) || String(a.slug).length - String(b.slug).length);
    const keeper = ps[0];
    const seen = new Set((byPlayer.get(keeper.id) ?? []).map((r) => r.event_id));
    const merged: Record<string, any>[] = [];
    for (const d of ps.slice(1)) {
      if (d.claimed_by) { report.skipped_claimed++; continue; }
      const evs = (byPlayer.get(d.id) ?? []).map((r) => r.event_id);
      if (evs.some((e) => seen.has(e))) { report.skipped_shared_event++; continue; }
      evs.forEach((e) => seen.add(e));
      merged.push(d); remap.set(d.id, keeper.id);
    }
    if (!merged.length) continue;
    report.kept++; report.merged_players += merged.length;
    if (report.examples.length < 15) report.examples.push(`${keeper.slug} <- ${merged.map((m) => m.slug).join(", ")}`);
    const k = strip(keeper);
    revs.players.push({ kind: "player", id: keeper.id, summary: `Merge duplicates: ${merged.map((m) => m.slug).join(", ")}`,
      data: { ...k, alternate_ids: [...new Set([...(k.alternate_ids ?? []), ...merged.map((m) => `endstep:slug:${m.slug}`)])], gem_id: k.gem_id ?? merged.find((m) => m.gem_id)?.gem_id ?? null } });
    for (const m of merged) {
      revs.players.push({ kind: "player", id: m.id, summary: `Merged into ${keeper.slug}`, data: { ...strip(m), deleted_at: new Date().toISOString() } });
      for (const r of byPlayer.get(m.id) ?? []) { const { events: _e, ...row } = strip(r); revs.results.push({ kind: "result", id: r.id, summary: `Merge duplicate player into ${keeper.slug}`, data: { ...row, player_id: keeper.id } }); }
    }
  }
}

// matches, team memberships and links that point at merged players
const dupIds = [...remap.keys()];
const fix = (v: string | null) => (v && remap.get(v)) ?? v;
for (let i = 0; i < dupIds.length; i += 50) {
  const list = dupIds.slice(i, i + 50).join(",");
  for (const m of await api<Record<string, any>>(`matches?select=*&or=(player_a.in.(${list}),player_b.in.(${list}))`))
    revs.matches.push({ kind: "match", id: m.id, summary: "Merge duplicate player", data: { ...strip(m), player_a: fix(m.player_a), player_b: fix(m.player_b), winner: fix(m.winner) } });
  for (const t of await api<Record<string, any>>(`team_members?select=*&player_id=in.(${list})`))
    revs.other.push({ kind: "team_member", id: t.id, summary: "Merge duplicate player", data: { ...strip(t), player_id: fix(t.player_id) } });
}
writeFileSync(`${out}/01-results.sql`, sql(revs.results));
writeFileSync(`${out}/02-matches.sql`, sql(revs.matches));
writeFileSync(`${out}/03-other.sql`, sql(revs.other));
writeFileSync(`${out}/04-players.sql`, sql(revs.players));
console.log(JSON.stringify({ ...report, results: revs.results.length, matches: revs.matches.length, team_members: revs.other.length }, null, 2));
