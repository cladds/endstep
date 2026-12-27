// Text helpers for the generated story copy (career openers, season Top 20 cases).
// Pure, relative imports only, so the tests run under plain node.

/** A run of text, optionally a link. Pages render these; tests join the text. */
export type Part = { text: string; href?: string };
export type Sentence = Part[];

export const t = (text: string): Part => ({ text });
export const a = (text: string, href: string): Part => ({ text, href });
export const plain = (s: Sentence[] | Sentence): string =>
  (Array.isArray(s[0]) ? (s as Sentence[]).map((x) => x.map((p) => p.text).join("")).join(" ") : (s as Sentence).map((p) => p.text).join(""));

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
/** "four" up to ten, digits after. */
export const num = (n: number) => (n >= 0 && n <= 10 ? WORDS[n] : String(n));
/** "1 top 8", "4 top 8s"; words up to ten unless digits is set. */
export const count = (n: number, one: string, many = `${one}s`, digits = false) => `${digits ? n : num(n)} ${n === 1 ? one : many}`;

/** First letter up: for words that start a sentence. */
export const upper = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** "Arakni, Marionette" -> "Arakni". Prose names a hero the way players say it. */
export const shortHero = (name: string) => name.split(",")[0].trim();

/**
 * Event names as people say them: "Calling: Lyon 2024" -> "Calling Lyon 2024",
 * "National Championship 2026 - United Kingdom" -> "National Championship 2026, United Kingdom".
 */
export const eventName = (name: string) => name.replace(/:\s+/g, " ").replace(/\s+-\s+/g, ", ").replace(/\s+/g, " ").trim();

const PARTICLES = new Set(["van", "von", "de", "der", "den", "da", "di", "du", "dos", "das", "del", "della", "le", "la", "ter", "ten"]);
/** Surname for second mentions: the last word with any "van", "de" before it, or the whole name when it is one word. */
export function surname(name: string): string {
  const w = name.trim().split(/\s+/);
  if (w.length < 2) return name.trim();
  let i = w.length - 1;
  while (i > 1 && PARTICLES.has(w[i - 1].toLowerCase())) i--;
  return w.slice(i).join(" ");
}

/** "the " before championship names ("won the France National Championship 2025"), nothing before "Calling Lyon 2024". */
export const the = (name: string) =>
  /championship/i.test(name) && !/^(the |calling|pro tour|battle hardened|sunday showdown|world tour)/i.test(name.trim()) ? "the " : "";

/** "a 64%", "an 80%" */
export const aPct = (pct: number) => `${pct === 8 || pct === 11 || pct === 18 || (pct >= 80 && pct < 90) ? "an" : "a"} ${pct}%`;

/** Stable small hash, so a player's wording is the same on every render but differs between players. */
export function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export const pick = <T,>(seed: string, xs: T[]): T => xs[hash(seed) % xs.length];

/** A finish in words: "won", "reached the final", "made the top 4", "made the top 8", "made the top 16". */
export function finishVerb(p: number): string {
  if (p === 1) return "won";
  if (p === 2) return "reached the final of";
  if (p <= 4) return "made the top 4 at";
  if (p <= 8) return "made the top 8 at";
  if (p <= 16) return "made the top 16 at";
  return "made the top 32 at";
}

/** A finish as a noun: "the win", "runner-up", "top 4", "top 8". */
export function finishNoun(p: number): string {
  if (p === 1) return "win";
  if (p === 2) return "runner-up";
  if (p <= 4) return "top 4";
  if (p <= 8) return "top 8";
  if (p <= 16) return "top 16";
  return "top 32";
}

const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
/** "2026-03-14" -> "March 2026" */
export const monthYear = (d: string) => `${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
/** "2026-03-14" -> "March" */
export const month = (d: string) => MON[Number(d.slice(5, 7)) - 1];

export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

/** "Kano and Arakni", "Kano, Arakni and Levia" */
export function andList(xs: string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** Side events ("Calling: Lyon 2024 (Draft)") and Road to Nationals qualifiers are not majors in their own right. */
export const isMainEvent = (name: string) => !/\(/.test(name) && !/road to nationals/i.test(name);
