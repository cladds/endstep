// One Piece leaders as archetypes. A leader is keyed by its card id (e.g. "OP12-061"), never by name:
// several Luffys share a name in different colours. The colours sit in archetypes.attributes so the
// name renders the way players say it, e.g. "Green/Blue Luffy".
//
// Shared by the card sync (creates one archetype per leader card), the TCG+ CSV upload and the
// Limitless importer. Limitless Play's OP deck ids are leader card ids ({ id: "OP18-021", name: "Franky" }),
// so the importer can look leaders up with leaderArchetypeId(deck.id) and create missing ones with leaderArchetype().
// Pure functions, no I/O.
import { createHash } from "node:crypto";
// Local copies of helpers from core.ts and op-cards.ts: lib/ files can't import each other with a
// .ts suffix (Next build) or without one (node scripts), so they stay self-contained.
// lib/import/op.test.ts checks the copies match the originals.
/** lowercase, strip accents, unify apostrophes, collapse spaces */
function normalise(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ð/g, "d")
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
function slugify(s: string): string {
  return normalise(s).replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}
const COLOUR_ORDER = ["Red", "Green", "Blue", "Purple", "Black", "Yellow"];
/** "Blue Green" -> ["Green", "Blue"]: canonical order, so names read the same whatever the source wrote */
const colours = (c: string | null | undefined) =>
  [...new Set((c ?? "").split(/[\s/]+/).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1).toLowerCase()))]
    .sort((a, b) => (COLOUR_ORDER.indexOf(a) + 1 || 99) - (COLOUR_ORDER.indexOf(b) + 1 || 99));
function cleanCardName(name: string): string {
  return name
    .replace(/\s+-\s+[A-Z]+\d*-\d{3}\s*$/, "")
    .replace(/(\s*\([^()]*\))+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}
const CARD_ID = /^[A-Z]+\d*-\d{3}$/;
const isCardId = (s: string) => CARD_ID.test(s);
/** for the parity test only */
export const _copies = { normalise, slugify, colours, cleanCardName, isCardId };

/** stable uuid from a source key (same scheme as scripts/import/limitless-online.ts and fabtcg-matches.ts) */
export function keyId(key: string) {
  const h = createHash("md5").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export const leaderKey = (cardId: string) => `op:leader:${cardId.toUpperCase()}`;
/** The archetype id for a leader card: the same from every importer, whichever runs first. */
export const leaderArchetypeId = (cardId: string) => keyId(leaderKey(cardId));

// First names players use for leaders with a family name ("Trafalgar Law" -> "Law").
const FAMILY = new Set([
  "trafalgar", "donquixote", "charlotte", "roronoa", "nico", "boa", "rob", "gecko", "kouzuki", "kozuki", "nefeltari",
  "jewelry", "dracule", "vinsmoke", "silvers", "belo", "basil", "bartholomew",
]);
// Names where the rule above gets it wrong, or players use another name.
const SHORT: Record<string, string> = {
  "charlotte linlin": "Big Mom",
  "edward.newgate": "Whitebeard",
  "marshall.d.teach": "Blackbeard",
  "bartholomew kuma": "Kuma",
  "capone\"gang\"bege": "Bege",
  "x.drake": "Drake",
};

/** One name: "Monkey.D.Luffy" -> "Luffy", "Eustass\"Captain\"Kid" -> "Kid", "Trafalgar Law" -> "Law", "Ms. All Sunday" stays. */
function shortOne(name: string): string {
  const n = name.trim();
  const override = SHORT[n.toLowerCase()];
  if (override) return override;
  if (/"[^"]+"/.test(n)) return n.split('"').at(-1)!.trim() || n;
  const dotted = n.split(/\.(?=\S)/);                   // dots not followed by a space: "Tony Tony.Chopper"
  if (dotted.length > 1) return dotted.at(-1)!.trim();
  const words = n.split(" ");
  if (words.length === 2 && FAMILY.has(words[0].toLowerCase())) return words[1];
  return n;
}

/** "Roronoa Zoro & Sanji" -> "Zoro & Sanji"; "Monkey.D.Luffy (001) (Parallel)" -> "Luffy" */
export function leaderShortName(cardName: string): string {
  return cleanCardName(cardName).split(/\s*&\s*/).map(shortOne).join(" & ");
}

/** "Green/Blue Luffy". Pass colours through colours() for the canonical order. */
export function leaderDisplayName(cardName: string, cols: string[]): string {
  const short = leaderShortName(cardName);
  return cols.length ? `${cols.join("/")} ${short}` : short;
}

export type LeaderCard = { id: string; name: string; attributes?: { colors?: string[] } | null; types?: string[]; type_text?: string | null };

/** Archetype row (revision data) for a leader card from public.cards. */
export function leaderArchetype(card: LeaderCard) {
  const cardId = card.id.toUpperCase();
  const cols = card.attributes?.colors ?? colours((card.types ?? []).slice(1).join(" "));
  const name = leaderDisplayName(card.name, cols);
  const id = leaderArchetypeId(cardId);
  return {
    id, game_id: "op", slug: `${slugify(name)}-${cardId.toLowerCase()}`, name, card_id: cardId,
    attributes: { leader_id: cardId, colors: cols, card_name: cleanCardName(card.name), short_name: leaderShortName(card.name), source_key: leaderKey(cardId) },
    deleted_at: null,
  };
}

export type LeaderArchetype = { id: string; name: string; slug?: string; card_id?: string | null; attributes?: Record<string, any> | null };

/**
 * Find a leader archetype from what a source wrote: a card id anywhere in the text ("OP12-061",
 * "Luffy (OP12-061)"), the display name ("Green/Blue Luffy", colours in any order), the slug,
 * or a bare leader name when only one leader has it ("Franky"). Ambiguous names return null.
 */
export function matchLeader<T extends LeaderArchetype>(text: string, leaders: T[]): T | null {
  const t = text.trim();
  if (!t) return null;
  const id = t.toUpperCase().match(/\b([A-Z]+\d*-\d{3})\b/)?.[1];
  if (id && isCardId(id)) {
    const byId = leaders.find((l) => (l.card_id ?? l.attributes?.leader_id)?.toUpperCase() === id);
    if (byId) return byId;
  }
  const n = normalise(t);
  const exact = leaders.filter((l) => normalise(l.name) === n || l.slug === slugify(t));
  if (exact.length === 1) return exact[0];

  // colours in any order + short or card name: "Blue/Green Luffy", "Green Blue Monkey.D.Luffy"
  const words = n.split(/[\s/]+/);
  const COLS = ["red", "green", "blue", "purple", "black", "yellow"];
  const cols = words.filter((w) => COLS.includes(w)).sort();
  const rest = words.filter((w) => !COLS.includes(w)).join(" ");
  const fits = leaders.filter((l) => {
    const a = l.attributes ?? {};
    const lc = ((a.colors as string[]) ?? []).map((c) => c.toLowerCase()).sort();
    const names = [a.short_name, a.card_name].filter(Boolean).map((x: string) => normalise(x));
    return names.includes(rest) && (!cols.length || lc.join() === cols.join());
  });
  return fits.length === 1 ? fits[0] : null;
}
