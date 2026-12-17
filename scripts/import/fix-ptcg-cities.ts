// One-off: recompute Pokémon event cities with cityFromName and write SQL for endstep-bot revisions.
//   node --experimental-strip-types scripts/import/fix-ptcg-cities.ts <out.sql>
import { writeFileSync } from "node:fs";
import { cityFromName } from "../../lib/import/limitless.ts";
const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp";
const rows: any[] = [];
for (let from = 0; ; from += 1000) {
  const r = await fetch(`${SUPABASE}/rest/v1/events?game_id=eq.ptcg&deleted_at=is.null&order=id`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
  const page = (await r.json()) as any[];
  rows.push(...page);
  if (page.length < 1000) break;
}
const q = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
const changes = rows.map((e) => {
  const base = e.name.replace(/\s+(19|20)\d{2}$/, "");
  const city = ["world_championship", "national", "online"].includes(e.tier) ? null : cityFromName(base);
  return { e, city };
}).filter(({ e, city }) => (e.city ?? null) !== city);
for (const { e, city } of changes.slice(0, 15)) console.log(`${e.name}: ${e.city} -> ${city}`);
console.log(`${changes.length} of ${rows.length} events change`);
const out = process.argv[2];
if (out) {
  const vals = changes.map(({ e, city }) => { const { created_at, updated_at, ...d } = e; return `('event', '${e.id}', ${q({ ...d, city })}, 'Fix city', null, 'b0000000-0000-4000-8000-000000000001')`; });
  writeFileSync(out, `begin;\nselect set_config('request.jwt.claims', '{"role":"service_role"}', true);\ninsert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n${vals.join(",\n")};\ncommit;\n`);
}
