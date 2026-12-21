// Heroes the card dataset doesn't have yet, plus the standings results and matches that named them.
//
//   node --experimental-strip-types scripts/import/fab-hero-backfill.ts <out-dir> [--matches]
// Writes 01-archetypes.sql (new heroes) and 02-results.sql / 03-matches.sql (fill archetype_id where null).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { normalise, slugify } from "../../lib/import/core.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
// name -> young? (FaB: a bare first name is the young hero, a full title is the adult)
const NEW: Record<string, { young: boolean; cls: string[] }> = {
  "Viserai, the Forsaken": { young: false, cls: ["Runeblade"] },
  "Viserai, Between Worlds": { young: false, cls: ["Runeblade"] },
  "Malice": { young: true, cls: [] },
  "Malice, Domina of the Dead": { young: false, cls: [] },
};
const uuid = (s: string) => { const h = createHash("md5").update(s).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };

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
const sql = (rows: { kind: string; id: string; data: unknown; summary: string; source: string | null }[]) => {
  if (!rows.length) return "-- nothing\n";
  const chunks: string[] = [];
  for (let i = 0; i < rows.length; i += 500) chunks.push(`insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n` +
    rows.slice(i, i + 500).map((r) => `('${r.kind}', '${r.id}', '${JSON.stringify(r.data).replace(/'/g, "''")}'::jsonb, '${r.summary.replace(/'/g, "''")}', ${r.source ? `'${r.source}'` : "null"}, '${BOT}')`).join(",\n") + ";");
  return `begin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\n${chunks.join("\n")}\ncommit;\n`;
};

const [out, flag] = process.argv.slice(2);
if (!out) throw new Error("usage: fab-hero-backfill.ts <out-dir> [--matches]");
mkdirSync(out, { recursive: true });

const existing = await api<{ id: string; name: string }>("archetypes?select=id,name&game_id=eq.fab");
const heroId = new Map(existing.map((a) => [normalise(a.name), a.id]));
const arch: any[] = [];
for (const [name, m] of Object.entries(NEW)) {
  if (heroId.has(normalise(name))) continue;
  const id = uuid(`fab:archetype:${name}`);
  heroId.set(normalise(name), id);
  arch.push({ kind: "archetype", id, summary: "Import: hero from official coverage (card data not out yet)", source: "https://fabtcg.com/",
    data: { id, game_id: "fab", slug: slugify(name), name, card_id: null, body_md: "", attributes: { class: m.cls, talent: [], subtypes: [], is_young: m.young }, deleted_at: null } });
}
writeFileSync(`${out}/01-archetypes.sql`, sql(arch));

// hero text per (coverage slug, normalised player name), from the scraped standings
const heroAt = new Map<string, string>();
for (const l of readFileSync(".scrape/standings.jsonl", "utf8").split("\n").filter(Boolean)) {
  const j = JSON.parse(l);
  for (const r of j.data ?? []) if (r.name && r.hero && NEW[r.hero]) heroAt.set(`${j.meta.slug}:${normalise(r.name)}`, r.hero);
}
const results = await api<Record<string, any>>("results?select=*&archetype_id=is.null&source_key=like.fabtcg:standing:*");
const res: any[] = [];
const playerHero = new Map<string, string>(); // `${event_id}:${player_id}` -> archetype id
for (const r of results) {
  const [, , slug, ...rest] = String(r.source_key).split(":");
  const hero = heroAt.get(`${slug}:${rest.join(":")}`);
  if (!hero) continue;
  const { created_at: _c, updated_at: _u, ...row } = r;
  const id = heroId.get(normalise(hero))!;
  res.push({ kind: "result", id: r.id, summary: "Import: hero from event standings", source: `https://fabtcg.com/coverage/${slug}/`, data: { ...row, archetype_id: id } });
  playerHero.set(`${r.event_id}:${r.player_id}`, id);
}
writeFileSync(`${out}/02-results.sql`, sql(res));

let mt: any[] = [];
if (flag === "--matches") {
  // results that carry one of these heroes (filled in by an earlier run or just now)
  const newIds = Object.keys(NEW).map((n) => heroId.get(normalise(n))!).filter(Boolean);
  for (const r of await api<Record<string, any>>(`results?select=event_id,player_id,archetype_id&archetype_id=in.(${newIds.join(",")})`))
    playerHero.set(`${r.event_id}:${r.player_id}`, r.archetype_id);
  const events = [...new Set([...playerHero.keys()].map((k) => k.split(":")[0]))];
  for (const ev of events) {
    const ms = await api<Record<string, any>>(`matches?select=*&event_id=eq.${ev}&or=(archetype_a.is.null,archetype_b.is.null)`);
    for (const m of ms) {
      const a = m.archetype_a ?? playerHero.get(`${ev}:${m.player_a}`) ?? null;
      const b = m.archetype_b ?? (m.player_b ? playerHero.get(`${ev}:${m.player_b}`) : null) ?? null;
      if (a === m.archetype_a && b === m.archetype_b) continue;
      const { created_at: _c, updated_at: _u, ...row } = m;
      mt.push({ kind: "match", id: m.id, summary: "Import: hero from event standings", source: null, data: { ...row, archetype_a: a, archetype_b: b } });
    }
  }
  writeFileSync(`${out}/03-matches.sql`, sql(mt));
}
console.log(JSON.stringify({ new_heroes: arch.map((a) => a.data.name), results: res.length, matches: mt.length }));
