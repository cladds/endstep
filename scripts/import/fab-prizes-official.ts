// Prize payouts from official fabtcg.com organised-play pages (read through the browser into
// .scrape/fab-prizes.json), applied to events as endstep-bot revisions with the page as source.
//   node --experimental-strip-types scripts/import/fab-prizes-official.ts [out.sql]
import { readFileSync, writeFileSync } from "node:fs";
const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp";
type Pay = { from: number; to: number; usd: number };
const pages: any[] = JSON.parse(readFileSync(".scrape/fab-prizes.json", "utf8"));

// [page path, table picker, our event slug, optional renamed event]
const total = (p: Pay[]) => p.reduce((a, x) => a + x.usd * (x.to - x.from + 1), 0);
const byFirst = (usd: number, nth = 0) => (ts: any[]) => ts.filter((t) => t.pay[0]?.usd === usd)[nth];
const MAP: [string, (ts: any[]) => any, string, string?][] = [
  ["2026/world-championship-paris/", byFirst(100000), "world-championship-paris-2026"],
  ["2026/world-championship-paris/", byFirst(25000), "calling-paris-2026"],
  ["2026/calling-shenzhen/", byFirst(5000), "calling-shenzhen-2026-2"],
  ["2026/calling-mexico-city/", byFirst(5000), "calling-mexico-city-2026-2"],
  ["2026/calling-kansas-city/", byFirst(5000), "calling-kansas-city-2026-2"],
  ["2026/calling-hamburg/", byFirst(5000), "calling-hamburg-2026-2"],
  ["2025/calling-hamburg/", byFirst(5000), "https-fabtcg-com-organised-play-2025-calling-hamburg", "Calling: Hamburg 2025"],
  ["2025/calling-taipei/", byFirst(2400), "calling-taipei-2025"],
  ["2025/calling-prague/", byFirst(5000), "calling-prague-2025"],
  ["2023/calling-auckland/", byFirst(2400, 0), "calling-auckland-2023"],
  ["2023/calling-auckland/", byFirst(2400, 1), "calling-auckland-2023-2"],
  ["2025/pro-tour-yokohama/", byFirst(50000), "pro-tour-yokohama-2025"],
];

const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
const vals: string[] = [];
for (const [path, pick, slug, rename] of MAP) {
  const page = pages.find((p) => p.url?.endsWith(path));
  const t = page && pick(page.out);
  if (!t) { console.log(`no table: ${path} -> ${slug}`); continue; }
  const r = await fetch(`${SUPABASE}/rest/v1/events?game_id=eq.fab&slug=eq.${slug}`, { headers: { apikey: ANON } });
  const [e] = (await r.json()) as any[];
  if (!e) { console.log(`no event: ${slug}`); continue; }
  const pay: Pay[] = t.pay.map(({ from, to, usd }: Pay) => ({ from, to, usd }));
  const { created_at, updated_at, ...row } = e;
  const data = { ...row, prize_payouts: pay, prize_pool: total(pay), ...(rename ? { name: rename } : {}) };
  console.log(`${slug}: $${total(pay).toLocaleString()} (1st $${pay[0].usd.toLocaleString()}, paid to ${pay.at(-1)!.to}th)${rename ? ` + rename to "${rename}"` : ""}`);
  vals.push(`('event', '${e.id}', ${q(data)}, 'Prize payouts from the official event page', '${page.url}', 'b0000000-0000-4000-8000-000000000001')`);
}
const out = process.argv[2];
if (out) writeFileSync(out, `begin;\nselect set_config('request.jwt.claims', '{"role":"service_role"}', true);\ninsert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n${vals.join(",\n")};\ncommit;\n`);
console.log(`${vals.length} events`);
