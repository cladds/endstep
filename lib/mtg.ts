// Magic: The Gathering helpers: mana symbols, deck grouping by card type, mana curve, colours.
// Pure functions, shared by the deck, card and archetype pages and tested in lib/mtg.test.ts.

export const COLOR_ORDER = ["W", "U", "B", "R", "G"] as const;
export type Color = (typeof COLOR_ORDER)[number];
export const COLOR_NAME: Record<Color, string> = { W: "White", U: "Blue", B: "Black", R: "Red", G: "Green" };

/** Formats in the order Magic players think of them, for chips and grouping. */
export const MTG_FORMAT_ORDER = ["standard", "pioneer", "modern", "legacy", "vintage", "pauper", "commander", "cedh", "draft", "sealed", "team_limited"];
export const formatRank = (f: string | null | undefined) => { const i = f ? MTG_FORMAT_ORDER.indexOf(f) : -1; return i < 0 ? 99 : i; };

// ---------- symbols ----------

export type Token = { t: "text"; v: string } | { t: "sym"; v: string };

/** "{T}: Add {G}." -> text and symbol tokens. Braces that aren't a symbol stay as text. */
export function tokenize(text: string | null | undefined): Token[] {
  if (!text) return [];
  const out: Token[] = [];
  const re = /\{([^{}\s]{1,8})\}/g;
  let last = 0;
  for (let m; (m = re.exec(text));) {
    if (m.index > last) out.push({ t: "text", v: text.slice(last, m.index) });
    out.push({ t: "sym", v: m[1].toUpperCase() });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ t: "text", v: text.slice(last) });
  return out;
}

export type Pip = {
  /** colours the pip shows, one for plain coloured mana, two for hybrid */
  colors: Color[];
  /** C colourless, G generic number or X, P Phyrexian, T tap, Q untap, S snow, E energy, O other */
  kind: "color" | "hybrid" | "generic" | "colorless" | "phyrexian" | "tap" | "untap" | "snow" | "other";
  /** what's printed inside the pip */
  label: string;
  /** accessible name */
  title: string;
};

const isColor = (s: string): s is Color => (COLOR_ORDER as readonly string[]).includes(s);

/** One symbol, without braces ("2/W", "U/P", "T", "10") -> how to draw it. */
export function pip(sym: string): Pip {
  const s = sym.toUpperCase();
  if (s === "T") return { colors: [], kind: "tap", label: "", title: "Tap" };
  if (s === "Q") return { colors: [], kind: "untap", label: "", title: "Untap" };
  if (s === "S") return { colors: [], kind: "snow", label: "S", title: "Snow mana" };
  if (s === "C") return { colors: [], kind: "colorless", label: "C", title: "Colorless mana" };
  if (s === "E") return { colors: [], kind: "other", label: "E", title: "Energy" };
  if (/^(\d+|X|Y|Z|½|∞)$/.test(s)) return { colors: [], kind: "generic", label: s, title: `${s} generic mana` };
  if (isColor(s)) return { colors: [s], kind: "color", label: s, title: `${COLOR_NAME[s]} mana` };
  const parts = s.split("/");
  if (parts.length >= 2) {
    const phyrexian = parts.includes("P");
    const cols = parts.filter(isColor);
    const other = parts.find((p) => p !== "P" && !isColor(p));
    if (phyrexian && cols.length === 1 && !other) return { colors: cols, kind: "phyrexian", label: cols[0], title: `Phyrexian ${COLOR_NAME[cols[0]]} mana` };
    if (phyrexian) return { colors: cols, kind: "hybrid", label: cols.join("/"), title: `Phyrexian ${cols.map((c) => COLOR_NAME[c]).join(" or ")} mana` };
    if (cols.length === 2) return { colors: cols, kind: "hybrid", label: s, title: `${COLOR_NAME[cols[0]]} or ${COLOR_NAME[cols[1]]} mana` };
    if (cols.length === 1 && other) return { colors: cols, kind: "hybrid", label: s, title: `${other} generic or ${COLOR_NAME[cols[0]]} mana` };
  }
  return { colors: [], kind: "other", label: s.slice(0, 3), title: s };
}

/** "WUBRG" order, no repeats. Accepts ["U","R"], "RU", "{U}{R}". */
export function sortColors(cs: Iterable<string> | string | null | undefined): string {
  if (!cs) return "";
  const set = new Set(typeof cs === "string" ? cs.toUpperCase().replace(/[^WUBRG]/g, "").split("") : [...cs].map((c) => c.toUpperCase()));
  return COLOR_ORDER.filter((c) => set.has(c)).join("");
}

const GUILD: Record<string, string> = {
  WU: "Azorius", UB: "Dimir", BR: "Rakdos", RG: "Gruul", WG: "Selesnya", WB: "Orzhov", UR: "Izzet", BG: "Golgari", WR: "Boros", UG: "Simic",
  WUB: "Esper", UBR: "Grixis", BRG: "Jund", WRG: "Naya", WUG: "Bant", WBG: "Abzan", WUR: "Jeskai", UBG: "Sultai", WBR: "Mardu", URG: "Temur",
  WUBRG: "Five-colour",
};
const MONO: Record<string, string> = { W: "Mono-white", U: "Mono-blue", B: "Mono-black", R: "Mono-red", G: "Mono-green" };
/** "UR" -> "Izzet", "" -> "Colourless" */
export function colorName(colors: string): string {
  const c = sortColors(colors);
  return c ? MONO[c] ?? GUILD[c] ?? `${c.length}-colour` : "Colourless";
}

// ---------- deck grouping ----------

export const TYPE_GROUPS = ["Creatures", "Planeswalkers", "Battles", "Instants", "Sorceries", "Artifacts", "Enchantments", "Lands", "Other"] as const;
export type TypeGroup = (typeof TYPE_GROUPS)[number];

/**
 * Which group a card goes in, from its type line. Uses the front face ("Sorcery // Land" is a
 * sorcery). Lands win over everything (Dryad Arbor, artifact lands), then creatures (artifact and
 * enchantment creatures), then the rest in the order decklists print them.
 */
export function typeGroup(typeLine: string | null | undefined): TypeGroup {
  const t = (typeLine ?? "").split(" // ")[0].split(" — ")[0].toLowerCase();
  if (!t) return "Other";
  const has = (w: string) => new RegExp(`\\b${w}\\b`).test(t);
  if (has("land")) return "Lands";
  if (has("creature")) return "Creatures";
  if (has("planeswalker")) return "Planeswalkers";
  if (has("battle")) return "Battles";
  if (has("instant")) return "Instants";
  if (has("sorcery")) return "Sorceries";
  if (has("artifact")) return "Artifacts";
  if (has("enchantment")) return "Enchantments";
  return "Other";
}

export type DeckLine = { qty: number; name: string; card_id?: string | null };
export type DeckSection = { section: string; cards: DeckLine[] };
/** what the grouping needs from a cards row */
export type CardInfo = { type_text?: string | null; cost?: string | null; attributes?: { cmc?: number | null; colors?: string[] | null; color_identity?: string[] | null; produced_mana?: string[] | null } | null };

export type Zone = "command" | "main" | "side";
/** Sections as the importers write them: Main, Sideboard, Commander, Companion. */
export function zoneOf(section: string): Zone {
  const s = section.toLowerCase();
  if (/command|commander|partner|background/.test(s)) return "command";
  if (/side|companion/.test(s)) return "side";
  return "main";
}

export type Grouped<L> = { zone: Zone; group: TypeGroup | null; lines: L[]; count: number };

/**
 * Mainboard split by card type, sideboard and command zone kept whole. Lines inside a group sort by
 * mana value then name; groups follow TYPE_GROUPS. A card with no data goes in Other.
 */
export function groupDeck<L extends DeckLine>(sections: { section: string; cards: L[] }[], card: (l: L) => CardInfo | null | undefined): Grouped<L>[] {
  const by = (z: Zone) => sections.filter((s) => zoneOf(s.section) === z).flatMap((s) => s.cards);
  const count = (ls: L[]) => ls.reduce((n, l) => n + l.qty, 0);
  const mv = (l: L) => card(l)?.attributes?.cmc ?? 0;
  const sort = (ls: L[]) => [...ls].sort((a, b) => mv(a) - mv(b) || a.name.localeCompare(b.name));
  const out: Grouped<L>[] = [];
  const cmd = by("command");
  if (cmd.length) out.push({ zone: "command", group: null, lines: cmd, count: count(cmd) });
  const main = by("main");
  const groups = new Map<TypeGroup, L[]>();
  for (const l of main) { const g = typeGroup(card(l)?.type_text); groups.set(g, [...(groups.get(g) ?? []), l]); }
  for (const g of TYPE_GROUPS) { const ls = groups.get(g); if (ls?.length) out.push({ zone: "main", group: g, lines: g === "Lands" ? ls : sort(ls), count: count(ls) }); }
  const side = by("side");
  if (side.length) out.push({ zone: "side", group: null, lines: sort(side), count: count(side) });
  return out;
}

/** Mana value of a card for the curve: the front face of a modal or split card. */
export function manaValue(c: CardInfo | null | undefined): number | null {
  if (!c) return null;
  if (typeof c.attributes?.cmc === "number") {
    // split and MDFC rows carry the combined or front cmc; for "A // B" costs count the front face
    if (c.cost && c.cost.includes(" // ")) return costValue(c.cost.split(" // ")[0]);
    return c.attributes.cmc;
  }
  return c.cost ? costValue(c.cost) : null;
}

/** "{2}{U}{U}" -> 4, "{X}{R}" -> 1, "{2/W}" -> 2, "{U/P}" -> 1 */
export function costValue(cost: string): number {
  let n = 0;
  for (const t of tokenize(cost)) {
    if (t.t !== "sym") continue;
    const s = t.v;
    if (/^\d+$/.test(s)) n += Number(s);
    else if (s === "½") n += 0.5;
    else if (/^[XYZ]$/.test(s)) n += 0;
    else if (/^\d+\//.test(s)) n += Number(s.split("/")[0]);
    else n += 1;
  }
  return n;
}

export type CurveBar = { label: string; n: number };
/** Non-land main deck cards by mana value: 0 to 6, then 7+. Empty buckets stay so the chart reads evenly. */
export function manaCurve<L extends DeckLine>(sections: { section: string; cards: L[] }[], card: (l: L) => CardInfo | null | undefined): CurveBar[] {
  const counts = new Array(8).fill(0);
  let any = false;
  for (const s of sections) {
    if (zoneOf(s.section) !== "main") continue;
    for (const l of s.cards) {
      const c = card(l);
      if (!c || typeGroup(c.type_text) === "Lands") continue;
      const v = manaValue(c);
      if (v == null) continue;
      counts[Math.min(7, Math.floor(v))] += l.qty;
      any = true;
    }
  }
  if (!any) return [];
  return counts.map((n, i) => ({ label: i === 7 ? "7+" : String(i), n }));
}

/** Any face is a land ("Sorcery // Land" modal cards count: decks play them as lands). */
const isLandish = (c: CardInfo) => /\bland\b/i.test(c.type_text ?? "");

/**
 * Deck colours: colours of the main deck spells (command zone: colour identity), lands and modal
 * land cards left out, kept only where the deck can make that mana. That drops free spells cast
 * off-colour (Solitude in a Grixis list) and colours only on a modal land's spell side.
 * Without produced-mana data it falls back to the spells' colours.
 */
export function deckColors<L extends DeckLine>(sections: { section: string; cards: L[] }[], card: (l: L) => CardInfo | null | undefined): string {
  const spells = new Set<string>(), made = new Set<string>();
  let knowsMana = false;
  for (const s of sections) {
    const z = zoneOf(s.section);
    if (z === "side") continue;
    for (const l of s.cards) {
      const c = card(l);
      if (!c) continue;
      if (c.attributes?.produced_mana) { knowsMana = true; for (const x of c.attributes.produced_mana) made.add(x); }
      if (z === "command") { for (const x of c.attributes?.color_identity ?? []) { spells.add(x); made.add(x); } continue; }
      if (isLandish(c)) continue;
      for (const x of c.attributes?.colors ?? []) spells.add(x);
    }
  }
  return sortColors([...spells].filter((x) => !knowsMana || made.has(x)));
}

/** The colour set most of an archetype's decks share (ties go to fewer colours). */
export function commonColors(decks: string[]): string {
  const n = new Map<string, number>();
  for (const d of decks) n.set(d, (n.get(d) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0]?.[0] ?? "";
}

/** Scryfall rarity words -> label */
export const MTG_RARITY: Record<string, string> = { common: "Common", uncommon: "Uncommon", rare: "Rare", mythic: "Mythic rare", special: "Special", bonus: "Bonus" };

/** CSS classes for a pip: "ms ms-color ms-u", "ms ms-hybrid", "ms ms-generic" */
export function pipClass(p: Pip): string {
  return ["ms", `ms-${p.kind}`, ...(p.kind === "color" || p.kind === "phyrexian" ? [`ms-${p.colors[0].toLowerCase()}`] : [])].join(" ");
}
