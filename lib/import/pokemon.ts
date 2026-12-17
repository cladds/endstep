// Pokémon TCG card and set rows from the open pokemon-tcg-data repo (MIT). Pure functions.
export const PKM_RAW = "https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master";
const LEGAL: Record<string, string> = { Legal: "legal", Banned: "banned" };

export function pokemonCardRow(c: any, set: any) {
  const legality = Object.fromEntries(Object.entries(c.legalities ?? {}).map(([f, s]) => [f, LEGAL[s as string] ?? "not_legal"]));
  const printing = {
    id: c.id, set_id: set?.ptcgoCode ?? set?.id, set_name: set?.name, number: c.number, rarity: c.rarity ?? null,
    image_url: c.images?.large ?? c.images?.small ?? null, tcgplayer_url: c.tcgplayer?.url ?? null, released: set?.releaseDate ?? null,
  };
  const text = [
    ...(c.abilities ?? []).map((a: any) => `${a.type}: ${a.name}. ${a.text}`),
    ...(c.attacks ?? []).map((a: any) => `${(a.cost ?? []).join(" ")} · ${a.name}${a.damage ? ` ${a.damage}` : ""}${a.text ? `. ${a.text}` : ""}`),
    ...(c.rules ?? []),
  ].join("\n");
  return {
    game_id: "ptcg", id: c.id, name: c.name, health: c.hp ?? null, type_text: [c.supertype, ...(c.subtypes ?? [])].join(" - "),
    types: [c.supertype, ...(c.subtypes ?? []), ...(c.types ?? [])].filter(Boolean), functional_text: text || null,
    printings: [printing], legality,
    attributes: { types: c.types ?? [], evolves_from: c.evolvesFrom ?? null, regulation_mark: c.regulationMark ?? null, retreat: c.convertedRetreatCost ?? null,
      weaknesses: c.weaknesses ?? [], set_code: printing.set_id, number: c.number },
    synced_at: new Date().toISOString(),
  };
}

export function pokemonSetRow(s: any, total: number) {
  return {
    game_id: "ptcg", id: s.ptcgoCode ?? s.id, name: s.name, series: s.series ?? null, released_on: s.releaseDate?.replace(/\//g, "-") ?? null,
    card_count: total, logo_url: s.images?.logo ?? null, symbol_url: s.images?.symbol ?? null, url: null,
    attributes: { api_id: s.id, printed_total: s.printedTotal, legalities: s.legalities }, synced_at: new Date().toISOString(),
  };
}
