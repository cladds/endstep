// Endstep Daily: pure logic shared by the server (answers, tile feedback) and the browser (share text,
// stats, the art crop). No "@/" imports, so lib/daily.test.ts runs under node.

export type Mode = "card" | "art" | "champion";
export const MODES: Record<Mode, { label: string; max: number; cols: string[] }> = {
  card: { label: "Card", max: 8, cols: ["Class", "Talent", "Type", "Subtypes", "Pitch", "Cost", "Power", "Defense", "Set", "Rarity"] },
  art: { label: "Art", max: 6, cols: [] },
  champion: { label: "Champion", max: 8, cols: ["Country", "Hero", "Year", "Event", "Top 8s", "Wins"] },
};
export const isMode = (m: string): m is Mode => m === "card" || m === "art" || m === "champion";

/** hit: exact. near: shares a class, talent, subtype or region. d: the answer is higher (up) or lower (down). */
export type TileState = "hit" | "near" | "miss";
export type Tile = { v: string; s: TileState; d?: "up" | "down"; flag?: string };

// ---------- days ----------

/** Puzzle #1 is the launch day. Puzzles turn over at 00:00 UTC. */
export const LAUNCH = "2026-12-23";
const DAY = 864e5;
export const utcDay = (now: number) => new Date(now).toISOString().slice(0, 10);
export const puzzleNumber = (now: number) => Math.floor((now - Date.parse(`${LAUNCH}T00:00:00Z`)) / DAY) + 1;
export const msToNext = (now: number) => DAY - (now % DAY);
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
}

// ---------- seeding ----------

/** 32-bit string hash (FNV-1a with a final mix). */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function shuffle<T>(items: readonly T[], seed: number): T[] {
  const out = [...items], r = mulberry32(seed);
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

/**
 * Today's answer: the pool (sorted, so row order from the database doesn't matter) is shuffled with a
 * seed from the salt and the cycle, and puzzle n takes slot n. No repeats until the pool runs out.
 * Without the salt the order can't be worked out from the public code.
 */
export function pickDaily(pool: readonly string[], salt: string, mode: string, n: number): string | null {
  if (!pool.length) return null;
  const sorted = [...new Set(pool)].sort();
  const cycle = Math.floor((n - 1) / sorted.length);
  return shuffle(sorted, hash(`${salt}|${mode}|${cycle}`))[(n - 1) % sorted.length];
}
/** Practice answer from a random token the browser made up. */
export function pickUnlimited(pool: readonly string[], salt: string, token: string): string | null {
  if (!pool.length) return null;
  const sorted = [...new Set(pool)].sort();
  return sorted[hash(`${salt}|unlimited|${token}`) % sorted.length];
}

// ---------- Flesh and Blood type lines ----------

const TALENTS = new Set("Light Shadow Elemental Lightning Ice Earth Draconic Royal Mystic Revered Reviled Chaos".split(" "));
const CLASSES = new Set(("Generic Warrior Guardian Mechanologist Runeblade Assassin Brute Ninja Illusionist Ranger Wizard Pirate " +
  "Necromancer Thief Adjudicator Merchant Bard Shapeshifter").split(" "));

export type TypeLine = { classes: string[]; talents: string[]; type: string; subtypes: string[] };
/** "Lightning Ranger / Wizard Action - Arrow Attack" -> talents, classes, type, subtypes. */
export function parseTypeLine(text: string | null | undefined): TypeLine {
  const [head = "", tail = ""] = (text ?? "").split(/\s+[-–]\s+/, 2);
  const classes: string[] = [], talents: string[] = [], rest: string[] = [];
  for (const w of head.replace(/[\/,]/g, " ").split(/\s+/).filter(Boolean)) {
    if (TALENTS.has(w)) talents.push(w); else if (CLASSES.has(w)) classes.push(w); else rest.push(w);
  }
  return { classes: classes.length ? classes : ["Generic"], talents, type: rest.join(" ") || "Card", subtypes: tail.split(/[\s,\/]+/).filter(Boolean) };
}

export const RARITY: Record<string, string> = { C: "Common", R: "Rare", S: "Super Rare", M: "Majestic", L: "Legendary", F: "Fabled", T: "Token", P: "Promo", V: "Marvel", B: "Basic" };

// ---------- tiles ----------

/** Numbers get arrows; anything else (X, *, blank) is a plain match or miss. */
export function numTile(guess: string | number | null | undefined, answer: string | number | null | undefined, show = guess): Tile {
  const v = show == null || show === "" ? "-" : String(show);
  const g = guess == null || guess === "" ? NaN : Number(guess), a = answer == null || answer === "" ? NaN : Number(answer);
  if (String(guess ?? "") === String(answer ?? "")) return { v, s: "hit" };
  if (Number.isFinite(g) && Number.isFinite(a)) return { v, s: g === a ? "hit" : "miss", d: g === a ? undefined : a > g ? "up" : "down" };
  return { v, s: "miss" };
}
/** Sets: equal is a hit, any overlap is near. Two empty sets match. */
export function setTile(guess: string[], answer: string[], empty = "None", sep = " / "): Tile {
  const v = guess.length ? guess.join(sep) : empty;
  const g = new Set(guess), a = new Set(answer);
  if (g.size === a.size && [...g].every((x) => a.has(x))) return { v, s: "hit" };
  return { v, s: [...g].some((x) => a.has(x)) ? "near" : "miss" };
}
export const eqTile = (guess: string, answer: string): Tile => ({ v: guess || "-", s: guess === answer ? "hit" : "miss" });

export type CardFacts = {
  id: string; name: string; pitch: number | null; cost: string | null; power: string | null; defense: string | null;
  classes: string[]; talents: string[]; type: string; subtypes: string[];
  set: string; setIdx: number; rarity: string;
  /** has go again (Deep Cut prompts) */
  ga?: boolean;
};
const PITCH = ["", "Red", "Yellow", "Blue"];
export function compareCards(g: CardFacts, a: CardFacts): Tile[] {
  return [
    setTile(g.classes, a.classes, "Generic"),
    setTile(g.talents, a.talents, "None"),
    eqTile(g.type, a.type),
    setTile(g.subtypes, a.subtypes, "None", " "),
    numTile(g.pitch, a.pitch, g.pitch ? `${g.pitch} ${PITCH[g.pitch]}` : null),
    numTile(g.cost, a.cost),
    numTile(g.power, a.power),
    numTile(g.defense, a.defense),
    { ...numTile(g.setIdx, a.setIdx, g.set), s: g.set === a.set ? "hit" : "miss" },
    eqTile(RARITY[g.rarity] ?? g.rarity, RARITY[a.rarity] ?? a.rarity),
  ];
}

export type ChampFacts = {
  id: string; name: string; country: string | null; region: string;
  hero: string; heroClass: string[]; year: number; tier: string; tierLabel: string;
  top8s: number; wins: number;
};
export function compareChamps(g: ChampFacts, a: ChampFacts): Tile[] {
  const country: Tile = { v: g.country ?? "-", flag: g.country ?? undefined,
    s: g.country && g.country === a.country ? "hit" : g.region && g.region === a.region ? "near" : "miss" };
  const hero: Tile = { v: g.hero, s: g.hero === a.hero ? "hit" : g.heroClass.some((c) => a.heroClass.includes(c)) ? "near" : "miss" };
  return [country, hero, numTile(g.year, a.year), eqTile(g.tierLabel, a.tierLabel), numTile(g.top8s, a.top8s), numTile(g.wins, a.wins)];
}

// ---------- art crop ----------

/** Where the art sits on a Flesh and Blood card scan, as fractions of the card. */
export const ART_BOX = { x: 0.1, y: 0.13, w: 0.8, h: 0.46 };
export const ART_ZOOM = [4, 3, 2.2, 1.6, 1.25, 1];
/**
 * CSS background for a frame the shape of the art box: step 0 is the tightest crop, the last step the
 * whole art box. The focus point comes from the puzzle number, so everyone sees the same crop.
 */
export function artCrop(n: number, step: number): { size: string; pos: string } {
  const z = ART_ZOOM[Math.min(Math.max(step, 0), ART_ZOOM.length - 1)];
  const w = ART_BOX.w / z, h = ART_BOX.h / z;
  const fx = 0.25 + (hash(`art-x|${n}`) % 1000) / 2000, fy = 0.25 + (hash(`art-y|${n}`) % 1000) / 2000;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  const x = clamp(ART_BOX.x + fx * ART_BOX.w - w / 2, ART_BOX.x, ART_BOX.x + ART_BOX.w - w);
  const y = clamp(ART_BOX.y + fy * ART_BOX.h - h / 2, ART_BOX.y, ART_BOX.y + ART_BOX.h - h);
  const pct = (v: number) => `${+(v * 100).toFixed(3)}%`;
  return { size: `${pct(1 / w)} ${pct(1 / h)}`, pos: `${pct(x / (1 - w))} ${pct(y / (1 - h))}` };
}

// ---------- share and stats ----------

const EMOJI: Record<TileState, string> = { hit: "🟩", near: "🟨", miss: "⬛" };
/** Spoiler-free result: title line, one row of squares per guess, the link. */
export function shareText(o: { n: number; mode: Mode; rows: TileState[][]; won: boolean; url: string }): string {
  const score = `${o.won ? o.rows.length : "X"}/${MODES[o.mode].max}`;
  const grid = o.mode === "art" ? o.rows.map((r) => EMOJI[r[0] ?? "miss"]).join("") : o.rows.map((r) => r.map((s) => EMOJI[s]).join("")).join("\n");
  return `Endstep Daily #${o.n} ${MODES[o.mode].label} ${score}\n${grid}\n${o.url}`;
}

export type Stats = { played: number; won: number; streak: number; best: number; last: number; hist: number[] };
export const emptyStats = (max: number): Stats => ({ played: 0, won: 0, streak: 0, best: 0, last: 0, hist: Array(max).fill(0) });
/** Adds a finished puzzle. A win the day after the last finished puzzle extends the streak. Replays don't count twice. */
export function addResult(s: Stats, n: number, won: boolean, guesses: number): Stats {
  if (n <= s.last) return s;
  const hist = [...s.hist];
  if (won && guesses >= 1 && guesses <= hist.length) hist[guesses - 1]++;
  const streak = won ? (s.last === n - 1 && s.streak > 0 ? s.streak + 1 : 1) : 0;
  return { played: s.played + 1, won: s.won + (won ? 1 : 0), streak, best: Math.max(s.best, streak), last: n, hist };
}
/** Streak shown on load: broken if a day was missed since the last finished puzzle. */
export const liveStreak = (s: Stats, today: number) => (s.last >= today - 1 ? s.streak : 0);

// ---------- saved games ----------

const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const str = (v: unknown): v is string => typeof v === "string";
const STATES = new Set(["hit", "near", "miss"]);

/** A saved game read back from the browser is safe to draw: right shape, and a finished game has its answer. */
export function validSave(v: unknown, mode: Mode): boolean {
  if (!obj(v) || !num(v.n) || typeof v.done !== "boolean" || typeof v.won !== "boolean" || !Array.isArray(v.rows)) return false;
  if (v.rows.length > MODES[mode].max) return false;
  if (!v.rows.every((r) => obj(r) && str(r.id) && str(r.label) && Array.isArray(r.tiles) && r.tiles.every((t) => obj(t) && str(t.v) && STATES.has(t.s as string)))) return false;
  if (!v.done) return v.rows.length < MODES[mode].max;
  const a = v.answer;
  if (!obj(a) || !str(a.name) || !str(a.href)) return false;
  return mode !== "champion" || (str(a.eventHref) && str(a.heroHref));
}
export function validStats(v: unknown, max: number): v is Stats {
  return obj(v) && [v.played, v.won, v.streak, v.best, v.last].every(num) && Array.isArray(v.hist) && v.hist.length === max && v.hist.every(num);
}

/** Lowercase, no accents or punctuation: what autocomplete matches on. */
export const fold = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
