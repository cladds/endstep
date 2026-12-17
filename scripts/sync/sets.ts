// One-off (and manual refresh) SQL for the sets table: FaB from the-fab-cube, Pokémon from
// pokemon-tcg-data. The nightly sync-cards function keeps FaB sets current after this.
//
//   node --experimental-strip-types scripts/sync/sets.ts <out.sql>
import { writeFileSync } from "node:fs";

const q = (v: unknown) => (v == null || v === "" ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const FAB = "https://raw.githubusercontent.com/the-fab-cube/flesh-and-blood-cards/develop/json/english";
const PKM = "https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/sets/en.json";

async function main() {
  const out = process.argv[2];
  if (!out) throw new Error("usage: sets.ts <out.sql>");
  const rows: string[] = [];
  const fabCards: any[] = await (await fetch(`${FAB}/card.json`)).json();
  const perSet = new Map<string, number>();
  for (const c of fabCards) for (const s of new Set<string>((c.printings ?? []).map((p: any) => p.set_id))) perSet.set(s, (perSet.get(s) ?? 0) + 1);
  for (const s of (await (await fetch(`${FAB}/set.json`)).json()) as any[]) {
    const p = s.printings?.[0] ?? {};
    rows.push(`('fab', ${q(s.id)}, ${q(s.name)}, null, ${q(p.initial_release_date?.slice(0, 10))}, ${perSet.get(s.id) ?? "null"}, ${q(p.set_logo)}, null, ${q(p.card_gallery ?? p.product_page)}, ${q(JSON.stringify({ out_of_print: !!p.out_of_print, card_database: p.card_database ?? null }))}::jsonb)`);
  }
  // Pokémon: keyed by ptcgo code to match card printings' set_id; sets without one keep their API id
  // sub-sets (Trainer Gallery, Shiny Vault, Classic Collection) share the parent's code: fold them into it
  const pkm = new Map<string, any>();
  for (const s of (await (await fetch(PKM)).json()) as any[]) {
    const code = s.ptcgoCode ?? s.id;
    const prev = pkm.get(code);
    if (!prev) pkm.set(code, { ...s });
    else if (/gallery|vault|classic collection/i.test(s.name)) prev.total = (prev.total ?? 0) + (s.total ?? 0);
    else pkm.set(code, { ...s, total: (s.total ?? 0) + (prev.total ?? 0) });
  }
  for (const s of pkm.values()) {
    rows.push(`('ptcg', ${q(s.ptcgoCode ?? s.id)}, ${q(s.name)}, ${q(s.series)}, ${q(s.releaseDate?.replace(/\//g, "-"))}, ${s.total ?? "null"}, ${q(s.images?.logo)}, ${q(s.images?.symbol)}, null, ${q(JSON.stringify({ api_id: s.id, printed_total: s.printedTotal, legalities: s.legalities }))}::jsonb)`);
  }
  writeFileSync(out, `begin;\ninsert into sets (game_id, id, name, series, released_on, card_count, logo_url, symbol_url, url, attributes) values\n${rows.join(",\n")}\non conflict (game_id, id) do update set name = excluded.name, series = excluded.series, released_on = excluded.released_on, card_count = excluded.card_count, logo_url = excluded.logo_url, symbol_url = excluded.symbol_url, url = excluded.url, attributes = excluded.attributes, synced_at = now();\ncommit;\n`);
  console.log(`${rows.length} sets -> ${out}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
