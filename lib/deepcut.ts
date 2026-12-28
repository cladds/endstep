// Endstep Deep Cut: 7 prompts a day, 25 seconds each, rarer right answers score more. Rarity comes from
// our own results and decklist data (a hero's share of Calling wins, a card's decklist count, a player's
// major top 8s), so nothing is written or counted per answer. Pure, no "@/" imports: lib/deepcut.test.ts.
import { hash, shuffle } from "./daily.ts";

export type Kind = "hero" | "player" | "card" | "country";
export const PROMPTS = 7, SECONDS = 25, MAX_SCORE = 100;

/** One major top 8 finish: player slug, hero slug, tier, year, placement, player's country. */
export type Top = { p: string; h: string | null; t: string; y: number; pl: number; c: string | null };
export type DeepCard = { id: string; name: string; pitch: number | null; power: string | null; cost: string | null; classes: string[]; talents: string[]; type: string; subtypes: string[]; set: string; ga?: boolean };
export type DeepData = {
  tops: Top[];
  cards: DeepCard[];
  usage: Record<string, number>;   // decklists running each card id
  sets: Record<string, string>;    // code -> name
  region: Record<string, string>;  // country code -> region
  heroName: Record<string, string>;
};
/** fact: shown under an answer; {w} its weight, {total} all weights, {pct} its share. */
export type Prompt = { id: string; cat: Kind; text: string; answers: Record<string, number>; fact: string };

const TIER: Record<string, string> = { world_championship: "World Championship", pro_tour: "Pro Tour", nationals: "National Championship", calling: "Calling", battle_hardened: "Battle Hardened" };
const AN = (w: string) => (/^[AEIOU]/i.test(w) ? "an" : "a");
const add = (m: Record<string, number>, k: string | null | undefined, w = 1) => { if (k) m[k] = (m[k] ?? 0) + w; };

/** Every prompt the data supports. Only ones with 8+ right answers and a spread of rarities are kept. */
export function candidates(d: DeepData): Prompt[] {
  const out: Prompt[] = [];
  const push = (p: Prompt) => {
    const ws = Object.values(p.answers);
    if (ws.length >= 8 && ws.filter((w) => w > 0).length >= 3 && new Set(ws).size >= 2) out.push(p);
  };
  // player popularity: all major top 8s; country popularity likewise
  const playerTops: Record<string, number> = {}, countryTops: Record<string, number> = {};
  for (const r of d.tops) { add(playerTops, r.p); add(countryTops, r.c); }
  const years = [...new Set(d.tops.map((r) => r.y))].sort();
  const wins = d.tops.filter((r) => r.pl === 1);

  // heroes
  for (const t of Object.keys(TIER)) {
    const a: Record<string, number> = {};
    for (const r of wins) if (r.t === t) add(a, r.h);
    push({ id: `hero-won-${t}`, cat: "hero", text: `Name a hero that won ${AN(TIER[t])} ${TIER[t]}`, answers: a, fact: `{w} of {total} ${TIER[t]} wins` });
    for (const y of years) {
      const b: Record<string, number> = {};
      for (const r of d.tops) if (r.t === t && r.y === y) add(b, r.h);
      push({ id: `hero-top8-${t}-${y}`, cat: "hero", text: `Name a hero with a top 8 at ${AN(String(y))} ${y} ${TIER[t]}`, answers: b, fact: `{w} of {total} top 8 spots` });
    }
  }
  for (const y of years) {
    const a: Record<string, number> = {};
    for (const r of wins) if (r.y === y) add(a, r.h);
    push({ id: `hero-won-${y}`, cat: "hero", text: `Name a hero that won a major in ${y}`, answers: a, fact: `{w} of {total} major wins that year` });
  }

  // players: rarity is how often they make major top 8s
  const players = (keep: (r: Top) => boolean) => {
    const a: Record<string, number> = {};
    for (const r of d.tops) if (keep(r)) a[r.p] = playerTops[r.p];
    return a;
  };
  const pf = "{w} major top 8s";
  for (const t of ["world_championship", "pro_tour"]) push({ id: `player-top8-${t}`, cat: "player", text: `Name a player who made a ${TIER[t]} top 8`, answers: players((r) => r.t === t), fact: pf });
  for (const t of ["calling", "nationals", "battle_hardened"]) push({ id: `player-won-${t}`, cat: "player", text: `Name a player who won ${AN(TIER[t])} ${TIER[t]}`, answers: players((r) => r.t === t && r.pl === 1), fact: pf });
  for (const y of years) for (const reg of ["Europe", "Americas", "Asia-Pacific"]) {
    push({ id: `player-nat-${y}-${reg}`, cat: "player", text: `Name a ${y} national champion from ${reg === "Americas" ? "the Americas" : reg}`,
      answers: players((r) => r.t === "nationals" && r.pl === 1 && r.y === y && d.region[r.c ?? ""] === reg), fact: pf });
  }
  for (const h of Object.keys(d.heroName)) push({ id: `player-hero-${h}`, cat: "player", text: `Name a player who won a major with ${d.heroName[h]}`, answers: players((r) => r.pl === 1 && r.h === h), fact: pf });

  // countries: rarity is the country's major top 8s
  const countries = (keep: (r: Top) => boolean) => {
    const a: Record<string, number> = {};
    for (const r of d.tops) if (r.c && keep(r)) a[r.c] = countryTops[r.c];
    return a;
  };
  const cf = "{w} major top 8s";
  for (const y of years) push({ id: `country-nat-${y}`, cat: "country", text: `Name a country with a ${y} national champion`, answers: countries((r) => r.t === "nationals" && r.pl === 1 && r.y === y), fact: cf });
  push({ id: "country-won-calling", cat: "country", text: "Name a country that has produced a Calling winner", answers: countries((r) => r.t === "calling" && r.pl === 1), fact: cf });
  push({ id: "country-top8-pt", cat: "country", text: "Name a country with a Pro Tour or Worlds top 8 player", answers: countries((r) => r.t === "pro_tour" || r.t === "world_championship"), fact: cf });
  push({ id: "country-won-bh", cat: "country", text: "Name a country with a Battle Hardened winner", answers: countries((r) => r.t === "battle_hardened" && r.pl === 1), fact: cf });

  // cards, by name (any pitch counts); rarity is how many decklists run it
  const cards = (keep: (c: DeepCard) => boolean) => {
    const a: Record<string, number> = {};
    for (const c of d.cards) if (keep(c)) a[c.name] = (a[c.name] ?? 0) + (d.usage[c.id] ?? 0);
    return a;
  };
  const kf = "In {w} decklists";
  const attack = (c: DeepCard) => c.type === "Action" && c.subtypes.includes("Attack");
  for (const p of [3, 4, 5, 6, 7]) push({ id: `card-ga-${p}`, cat: "card", text: `Name a card with ${p} power and go again`, answers: cards((c) => c.power === String(p) && !!c.ga), fact: kf });
  for (const p of [4, 5, 6, 7]) push({ id: `card-generic-${p}`, cat: "card", text: `Name a generic attack with ${p} power`, answers: cards((c) => attack(c) && c.classes.includes("Generic") && c.power === String(p)), fact: kf });
  const classes = [...new Set(d.cards.flatMap((c) => c.classes))].filter((k) => k !== "Generic");
  for (const k of classes) {
    for (const ty of ["Defense Reaction", "Attack Reaction", "Instant"]) push({ id: `card-${k}-${ty}`, cat: "card", text: `Name ${AN(k)} ${k} ${ty.toLowerCase()}`, answers: cards((c) => c.classes.includes(k) && c.type === ty), fact: kf });
    for (const cost of ["0", "1", "2", "3"]) push({ id: `card-${k}-cost-${cost}`, cat: "card", text: `Name ${AN(k)} ${k} attack action that costs ${cost}`, answers: cards((c) => c.classes.includes(k) && attack(c) && c.cost === cost), fact: kf });
  }
  for (const t of [...new Set(d.cards.flatMap((c) => c.talents))]) push({ id: `card-talent-${t}`, cat: "card", text: `Name ${AN(t)} ${t} card`, answers: cards((c) => c.talents.includes(t)), fact: kf });
  for (const s of Object.keys(d.sets)) push({ id: `card-set-${s}`, cat: "card", text: `Name a card first printed in ${d.sets[s]}`, answers: cards((c) => c.set === s), fact: kf });
  return out;
}

const SLOTS: Kind[] = ["hero", "card", "player", "country", "hero", "card", "player"];
/** Template family: "hero-top8", "player-nat", "card-Ninja", "card-set"... */
export const family = (id: string) => id.split("-").slice(0, 2).join("-");
/**
 * The day's 7 prompts, the same for everyone. Each slot draws a family first (so the many year and tier
 * variants of one template don't crowd out the rest), then a prompt within it; no family twice a day.
 */
export function pickPrompts(all: Prompt[], salt: string, n: number): Prompt[] {
  const used = new Set<string>(), out: Prompt[] = [];
  SLOTS.forEach((k, slot) => {
    const fams = new Map<string, Prompt[]>();
    for (const p of all) if (p.cat === k) fams.set(family(p.id), [...(fams.get(family(p.id)) ?? []), p]);
    const order = shuffle([...fams.keys()].sort(), hash(`${salt}|deepcut|${n}|${slot}`));
    const f = order.find((x) => !used.has(x)) ?? order[0];
    if (!f) return;
    const list = fams.get(f)!.filter((p) => !out.includes(p)).sort((a, b) => a.id.localeCompare(b.id));
    if (!list.length) return;
    used.add(f);
    out.push(list[hash(`${salt}|deepcut|${n}|${slot}|${f}`) % list.length]);
  });
  return out;
}

/** 0 for a wrong answer; the most common right answer scores 10, an answer nobody has used 100. */
export function score(answers: Record<string, number>, id: string): number {
  if (!(id in answers)) return 0;
  const w = answers[id], max = Math.max(...Object.values(answers));
  if (w <= 0 || max <= 0) return MAX_SCORE;
  return Math.round(MAX_SCORE - 90 * Math.sqrt(w / max));
}
export function factText(p: Prompt, id: string): string {
  const w = p.answers[id] ?? 0, total = Object.values(p.answers).reduce((s, x) => s + x, 0);
  if (p.cat === "card" && w === 0) return "In no decklists we have";
  return p.fact.replace("{w}", String(w)).replace("{total}", String(total)).replace("{pct}", total ? `${Math.round((w / total) * 100)}%` : "0%");
}
/** Most common right answer, and the rarest that still has a result behind it. */
export function extremes(answers: Record<string, number>): { common: string; rare: string } {
  const e = Object.entries(answers).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  const rare = [...e].reverse().find(([, w]) => w > 0) ?? e[e.length - 1];
  return { common: e[0][0], rare: rare[0] };
}

const BLOCK = (s: number) => (s === 0 ? "⬛" : s < 40 ? "🟥" : s < 75 ? "🟨" : "🟩");
export function deepShare(n: number, scores: number[], url: string): string {
  const total = scores.reduce((s, x) => s + x, 0);
  return `Endstep Deep Cut #${n} ${total}/${PROMPTS * MAX_SCORE}\n${scores.map(BLOCK).join("")}\n${url}`;
}

export type DeepStats = { played: number; best: number; sum: number; streak: number; last: number };
export const emptyDeepStats = (): DeepStats => ({ played: 0, best: 0, sum: 0, streak: 0, last: 0 });
export function addDeep(s: DeepStats, n: number, total: number): DeepStats {
  if (n <= s.last) return s;
  const streak = s.last === n - 1 ? s.streak + 1 : 1;
  return { played: s.played + 1, best: Math.max(s.best, total), sum: s.sum + total, streak, last: n };
}

const obj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const ent = (v: unknown) => obj(v) && typeof v.id === "string" && typeof v.label === "string";
/** A saved run read back from the browser is safe to draw, and its phase fits how many prompts are answered. */
export function validRun(v: unknown): boolean {
  if (!obj(v) || !num(v.n) || !Array.isArray(v.results) || v.results.length > PROMPTS) return false;
  if (!v.results.every((r) => obj(r) && num(r.score) && ent(r.common) && (r.answer == null || ent(r.answer)) && (r.rare == null || ent(r.rare)))) return false;
  if (v.phase === "intro") return true;
  if (v.phase === "prompt") return num(v.started) && v.results.length < PROMPTS;
  return (v.phase === "reveal" || v.phase === "done") && v.results.length > 0;
}
export const validDeepStats = (v: unknown): v is DeepStats => obj(v) && [v.played, v.best, v.sum, v.streak, v.last].every(num);
