// Yu-Gi-Oh! card and set rows from the YGOPRODeck API (https://ygoprodeck.com/api-guide/). Pure functions.
//
// API terms: at most 20 requests a second, download and store everything locally, and do not
// continually hotlink images. So: one full cardinfo call plus one cardsets call per sync, and no
// image is ever rendered from their host. printings[].image_url stays null (pages show the name
// placeholder) and attributes.images keeps the source URL and the path the image will have in our
// own Storage bucket (`card-images/ygo/<image id>.jpg`) once the one-off copy has run.
export const YGO_API = "https://db.ygoprodeck.com/api/v7";
export const YGO_CARDINFO = `${YGO_API}/cardinfo.php?misc=yes`;
export const YGO_CARDSETS = `${YGO_API}/cardsets.php`;
export const YGO_DBVER = `${YGO_API}/checkDBVer.php`;
export const YGO_BUCKET = "card-images";
export const ygoImagePath = (imageId: number | string) => `ygo/${imageId}.jpg`;

const BAN: Record<string, string> = { Banned: "banned", Forbidden: "banned", Limited: "limited", "Semi-Limited": "semi_limited" };

/** "LOB-EN001" -> "LOB"; "SDK-001" -> "SDK" */
export const setPrefix = (code: string) => code.split("-")[0];

export function ygoCardRow(c: any) {
  const misc = c.misc_info?.[0] ?? {};
  const formats: string[] = misc.formats ?? [];
  const inTcg = !formats.length || formats.includes("TCG");
  const legality = {
    advanced: inTcg ? BAN[c.banlist_info?.ban_tcg] ?? "legal" : "not_legal",
    genesys: inTcg ? "legal" : "not_legal",
    ocg: formats.includes("OCG") || !formats.length ? BAN[c.banlist_info?.ban_ocg] ?? "legal" : "not_legal",
  };
  const printings = (c.card_sets ?? []).map((s: any) => ({
    id: s.set_code, set_id: setPrefix(s.set_code), set_name: s.set_name, number: s.set_code,
    rarity: s.set_rarity ?? null, rarity_code: s.set_rarity_code || null, image_url: null, released: null,
  }));
  const isMonster = /monster/i.test(c.type ?? "") || c.frameType === "token";
  return {
    game_id: "ygo", id: String(c.id), name: c.name,
    // ATK/DEF in the stat columns; level/rank/link rating in attributes
    power: isMonster && c.atk != null ? String(c.atk) : null,
    defense: isMonster && c.def != null ? String(c.def) : null,
    type_text: [c.type, c.race].filter(Boolean).join(" - ") || null,
    types: [c.frameType, c.type, c.race, c.attribute].filter(Boolean),
    keywords: c.archetype ? [c.archetype] : [],
    functional_text: c.desc ?? null,
    printings, legality,
    attributes: {
      frame: c.frameType ?? null, race: c.race ?? null, attribute: c.attribute ?? null,
      level: c.linkval == null && c.level != null ? c.level : null, link: c.linkval ?? null, link_markers: c.linkmarkers ?? null,
      scale: c.scale ?? null, archetype: c.archetype ?? null, typeline: c.typeline ?? null,
      genesys_points: misc.genesys_points ?? 0, konami_id: misc.konami_id ?? null, treated_as: misc.treated_as ?? null,
      tcg_date: misc.tcg_date ?? null, ocg_date: misc.ocg_date ?? null, formats,
      images: (c.card_images ?? []).map((i: any) => ({ id: i.id, src: i.image_url, path: ygoImagePath(i.id), copied: false })),
      ygoprodeck_url: c.ygoprodeck_url ?? null,
    },
    synced_at: new Date().toISOString(),
  };
}

/** cardsets.php rows; set codes repeat across reprints of a product, so keep the first per code */
export function ygoSetRows(sets: any[]) {
  const seen = new Map<string, any>();
  for (const s of sets) {
    const id = s.set_code;
    if (!id || seen.has(id)) continue;
    seen.set(id, {
      game_id: "ygo", id, name: s.set_name, series: null, released_on: s.tcg_date ?? null, card_count: s.num_of_cards ?? null,
      logo_url: null, symbol_url: null, url: null,
      attributes: { image_src: s.set_image ?? null }, synced_at: new Date().toISOString(),
    });
  }
  return [...seen.values()];
}
