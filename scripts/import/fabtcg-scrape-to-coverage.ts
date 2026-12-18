// Turns the scrape server's output (.scrape/coverage|standings|results.jsonl) into the
// coverage.json that fabtcg-coverage.ts reads. Prizes are left empty: fab-prizes-official.ts owns those.
//
//   node --experimental-strip-types scripts/import/fabtcg-scrape-to-coverage.ts <out.json>
import { readFileSync, writeFileSync } from "node:fs";

const lines = (f: string) => readFileSync(`.scrape/${f}.jsonl`, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const out = process.argv[2];
if (!out) throw new Error("usage: fabtcg-scrape-to-coverage.ts <out.json>");

type P = { name: string; country: string | null; hero: string; won: boolean } | null;
const side = (p: P) => (p ? [p.name, p.country, p.hero, p.won] : null);

const events = new Map<string, string[]>();
const coverage: Record<string, any> = {};
for (const c of lines("coverage")) {
  const { slug, title, lastStand, event } = c.data;
  if (!event) continue;
  events.set(event, [...(events.get(event) ?? []), slug]);
  coverage[slug] = { title, lastStand, standings: [], playoffs: [] };
}
for (const s of lines("standings")) {
  const cov = coverage[s.meta.slug];
  // the page repeats some ranked players in a "Dropped" list at the bottom: keep the first (ranked) row
  const seen = new Set<string>();
  if (cov) cov.standings = (s.data ?? []).filter((r: any) => !seen.has(r.name) && seen.add(r.name))
    .map((r: any) => [String(r.rank ?? ""), r.country, r.name, r.hero, r.wins, r.raw]);
}
for (const r of lines("results")) {
  const cov = coverage[r.meta.slug];
  if (!cov || r.meta.stage !== "top_cut") continue;
  const matches = (r.data ?? []).map((m: any) => [side(m.a), side(m.b)]);
  cov.playoffs.push({ round: r.meta.name, n: r.meta.round, matches });
}
writeFileSync(out, JSON.stringify({ events: [...events].map(([op, slugs]) => ({ op, title: "", prizes: [], coverage: slugs })), coverage }));
console.log(`${events.size} event pages, ${Object.keys(coverage).length} coverage slugs`);
