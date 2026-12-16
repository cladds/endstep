// Pokémon TCG cards from the open pokemon-tcg-data repo (MIT, same data as pokemontcg.io) into
// public.cards, as SQL.
//
//   node --experimental-strip-types scripts/sync/pokemon-cards.ts <out.sql> [--sets N]
//
// One card row per printing id (e.g. "sv1-25"); decklists match on set code + number, then name.
import { writeFileSync } from "node:fs";

const RAW = "https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const q = (v: unknown) => (v == null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const j = (v: unknown) => `'${JSON.stringify(v ?? null).replace(/'/g, "''")}'::jsonb`;
const arr = (v: string[]) => `ARRAY[${v.map(q).join(", ")}]::text[]`;
const LEGAL: Record<string, string> = { Legal: "legal", Banned: "banned" };

async function main() {
  const out = process.argv[2];
  const maxSets = Number(process.argv[process.argv.indexOf("--sets") + 1]) || 10000;
  if (!out) throw new Error("usage: pokemon-cards.ts <out.sql> [--sets N]");
  const headers = { "user-agent": "endstep-wiki/1.0 (+https://endstep.wiki)" };
  const sets = ((await (await fetch(`${RAW}/sets/en.json`, { headers })).json()) as any[])
    .sort((a, b) => String(b.releaseDate).localeCompare(String(a.releaseDate))).slice(0, maxSets);

  const rows: string[] = [];
  for (const set of sets) {
    const r = await fetch(`${RAW}/cards/en/${set.id}.json`, { headers });
    if (!r.ok) { console.log(`skip ${set.id}: ${r.status}`); continue; }
    const data = (await r.json()) as any[];
    for (const c of data) {
      c.set = set;
      const legality = Object.fromEntries(Object.entries(c.legalities ?? {}).map(([f, s]) => [f, LEGAL[s as string] ?? "not_legal"]));
      const printing = {
        id: c.id, set_id: c.set?.ptcgoCode ?? c.set?.id, set_name: c.set?.name, number: c.number, rarity: c.rarity ?? null,
        image_url: c.images?.large ?? c.images?.small ?? null, tcgplayer_url: c.tcgplayer?.url ?? null, released: c.set?.releaseDate ?? null,
      };
      const text = [
        ...(c.abilities ?? []).map((a: any) => `${a.type}: ${a.name}. ${a.text}`),
        ...(c.attacks ?? []).map((a: any) => `${(a.cost ?? []).join("")} ${a.name}${a.damage ? ` ${a.damage}` : ""}${a.text ? `. ${a.text}` : ""}`),
        ...(c.rules ?? []),
      ].join("\n");
      rows.push(`('ptcg', ${q(c.id)}, ${q(c.name)}, ${q(c.hp ?? null)}, ${q([c.supertype, ...(c.subtypes ?? [])].join(" - "))}, ${arr([c.supertype, ...(c.subtypes ?? []), ...(c.types ?? [])].filter(Boolean))}, ${q(text || null)}, ${j([printing])}, ${j(legality)}, ${j({ types: c.types ?? [], evolves_from: c.evolvesFrom ?? null, regulation_mark: c.regulationMark ?? null, retreat: c.convertedRetreatCost ?? null, weaknesses: c.weaknesses ?? [], set_code: printing.set_id, number: c.number })})`);
    }
    await sleep(300);
  }
  const chunks: string[] = [];
  for (let i = 0; i < rows.length; i += 1000) {
    chunks.push(`insert into cards (game_id, id, name, health, type_text, types, functional_text, printings, legality, attributes) values\n${rows.slice(i, i + 1000).join(",\n")}\non conflict (game_id, id) do update set name = excluded.name, health = excluded.health, type_text = excluded.type_text, types = excluded.types, functional_text = excluded.functional_text, printings = excluded.printings, legality = excluded.legality, attributes = excluded.attributes, synced_at = now();`);
  }
  writeFileSync(out, `begin;\n${chunks.join("\n")}\ncommit;\n`);
  console.log(`wrote ${rows.length} cards to ${out}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
