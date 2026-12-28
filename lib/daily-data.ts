// Endstep Daily data, built on the server and cached a day (unstable_cache), so the database sees a handful
// of reads per day however many people play: cards in 5 pages, sets, top_cards, and major top 8s in 3 pages.
// Guesses are checked against these cached lists. The browser only gets the names for autocomplete.
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { region } from "@/lib/country";
import { cardHref } from "@/lib/cards";
import { countryName } from "@/lib/country";
import { candidates, pickPrompts, type Prompt, type Top } from "@/lib/deepcut";
import { parseTypeLine, pickDaily, pickUnlimited, type CardFacts, type ChampFacts, type Mode } from "@/lib/daily";

const DAY_S = 86400;

// A warm function instance keeps the parsed lists in memory for an hour, so most guesses skip even the
// cache read: a guess is a Map lookup and a few comparisons. No database reads per request.
function memo<A extends unknown[], T>(fn: (...a: A) => Promise<T>, ms = 3600e3): (...a: A) => Promise<T> {
  const hit = new Map<string, { at: number; v: Promise<T> }>();
  return (...a: A) => {
    const k = JSON.stringify(a), h = hit.get(k);
    if (h && Date.now() - h.at < ms) return h.v;
    const v = fn(...a);
    hit.set(k, { at: Date.now(), v });
    v.catch(() => hit.delete(k));
    return v;
  };
}
// The repo is public, so the answer order hangs on this secret. The fallback only stops casual guessing:
// anyone with the code could work out every answer, so set DAILY_SALT in Netlify before launch.
export const salt = () => process.env.DAILY_SALT || "endstep-daily-weak-fallback";

type Printing = { set_id?: string; rarity?: string; image_url?: string | null; artists?: string[]; foiling?: string; art_variations?: string[] };
type CardRow = { id: string; name: string; pitch: number | null; cost: string | null; power: string | null; defense: string | null; type_text: string | null; keywords: string[] | null; printings: Printing[] };
export type ArtInfo = { image: string; artist: string };
export type CardData = { cards: CardFacts[]; pool: string[]; art: Record<string, ArtInfo>; setNames: Record<string, string> };

const PITCH = ["", "red", "yellow", "blue"];
export const cardLabel = (c: { name: string; pitch: number | null }) => (c.pitch ? `${c.name} (${PITCH[c.pitch]})` : c.name);

async function loadCards(): Promise<CardData> {
  const db = supabasePublic();
  const { data: sets, error: setErr } = await db.from("sets").select("id, name, released_on").eq("game_id", "fab").order("released_on").order("id");
  if (setErr) throw new Error(`daily sets: ${setErr.message}`);
  const setIdx = new Map((sets ?? []).map((s, i) => [s.id as string, i]));
  // one page at a time: the printings column is large and the database is small
  const rows: CardRow[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("cards").select("id, name, pitch, cost, power, defense, type_text, keywords, printings")
      .eq("game_id", "fab").order("id").range(from, from + 999);
    if (error) throw new Error(`daily cards: ${error.message}`);
    rows.push(...((data ?? []) as CardRow[]));
    if (!data || data.length < 1000) break;
  }
  const { data: top, error: topErr } = await db.rpc("top_cards", { g: "fab", n: 200 });
  if (topErr) throw new Error(`daily top_cards: ${topErr.message}`);
  const used = new Set(((top ?? []) as { card_id: string }[]).map((t) => t.card_id));

  const cards: CardFacts[] = [], pool: string[] = [], art: Record<string, ArtInfo> = {};
  for (const r of rows) {
    const t = parseTypeLine(r.type_text);
    if (/\bToken\b/.test(t.type)) continue;
    const ps = (r.printings ?? []).filter((p) => p.set_id && setIdx.has(p.set_id))
      .sort((a, b) => setIdx.get(a.set_id!)! - setIdx.get(b.set_id!)!);
    const first = ps[0] ?? r.printings?.[0];
    cards.push({
      id: r.id, name: r.name, pitch: r.pitch, cost: r.cost, power: r.power, defense: r.defense, ...t,
      set: first?.set_id ?? "?", setIdx: first?.set_id ? setIdx.get(first.set_id) ?? 999 : 999, rarity: first?.rarity ?? "",
      ...(r.keywords?.includes("Go again") ? { ga: true } : {}),
    });
    if (!used.has(r.id)) continue;
    // the art of the first plain printing with a scan, so the crop shows the card's best-known art
    const shot = ps.find((p) => p.image_url && p.foiling === "S" && !p.art_variations?.length) ?? ps.find((p) => p.image_url);
    if (!shot?.image_url) continue;
    pool.push(r.id);
    art[r.id] = { image: shot.image_url, artist: (shot.artists ?? []).join(", ") };
  }
  // booster sets only, for Deep Cut's "first printed in" prompts (hero decks and promos make poor prompts)
  const setNames = Object.fromEntries((sets ?? []).filter((x) => !/deck|pack|promo|round the table|classic battles/i.test(x.name)).map((x) => [x.id, x.name]));
  return { cards, pool, art, setNames };
}
const cardCache = unstable_cache(loadCards, ["daily-cards-v2"], { revalidate: DAY_S });
export const cardData = memo(async () => {
  const d = await cardCache();
  return { ...d, byId: new Map(d.cards.map((c) => [c.id, c])), names: new Set(d.cards.map((c) => c.name)) };
});

// ---------- champions ----------

export const MAJOR_TIERS: Record<string, number> = { world_championship: 5, pro_tour: 4, nationals: 3, calling: 2, battle_hardened: 1 };
export type Champ = ChampFacts & { slug: string; heroSlug: string; event: string; eventSlug: string };
export type ChampData = { champs: Champ[]; pool: string[]; tops: Top[]; players: Record<string, string>; heroName: Record<string, string> };

type ResRow = {
  placement: number;
  players: { id: string; slug: string; name: string; country: string | null } | null;
  archetypes: { slug: string; name: string; attributes: { class?: string[] } | null } | null;
  events: { slug: string; name: string; tier: string; start_date: string | null; tiers: { label: string } | null };
};
async function loadChamps(): Promise<ChampData> {
  const db = supabasePublic();
  // events first (a few hundred), then their top 8s by event id, which the results index covers
  const { data: evs, error: evErr } = await db.from("events").select("id, slug, name, tier, start_date, tiers(label)")
    .eq("game_id", "fab").is("deleted_at", null).in("tier", Object.keys(MAJOR_TIERS)).order("id").limit(5000);
  if (evErr) throw new Error(`daily champion events: ${evErr.message}`);
  const evById = new Map(((evs ?? []) as unknown as (ResRow["events"] & { id: string })[]).map((e) => [e.id, e]));
  const ids = [...evById.keys()];
  const rows: ResRow[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const { data, error } = await db.from("results")
      .select("event_id, placement, players(id, slug, name, country), archetypes(slug, name, attributes)")
      .in("event_id", ids.slice(i, i + 100)).is("deleted_at", null).lte("placement", 8).limit(1000);
    if (error) throw new Error(`daily champions: ${error.message}`);
    for (const r of (data ?? []) as unknown as (Omit<ResRow, "events"> & { event_id: string })[]) rows.push({ ...r, events: evById.get(r.event_id)! });
  }
  const per = new Map<string, { p: NonNullable<ResRow["players"]>; top8s: number; wins: ResRow[] }>();
  const tops: Top[] = [], players: Record<string, string> = {}, heroName: Record<string, string> = {};
  for (const r of rows) {
    // side events ("Calling X (Blitz)") don't count, as on the champions page; nor do Road to Nationals
    // events that were imported with the nationals tier
    if (!r.players || /\(|road to nationals|skirmish|proquest/i.test(r.events.name)) continue;
    const e = per.get(r.players.id) ?? { p: r.players, top8s: 0, wins: [] };
    e.top8s++;
    if (r.events.start_date) {
      tops.push({ p: r.players.slug, h: r.archetypes?.slug ?? null, t: r.events.tier, y: Number(r.events.start_date.slice(0, 4)), pl: r.placement, c: r.players.country?.toUpperCase() ?? null });
      players[r.players.slug] = r.players.name;
      if (r.archetypes) heroName[r.archetypes.slug] = r.archetypes.name;
    }
    if (r.placement === 1 && r.archetypes && r.events.start_date) e.wins.push(r);
    per.set(r.players.id, e);
  }
  const champs: Champ[] = [], pool: string[] = [];
  for (const { p, top8s, wins } of per.values()) {
    if (!wins.length) continue;
    // a player's biggest win (highest tier, then latest) is the one the tiles describe
    const best = [...wins].sort((a, b) => MAJOR_TIERS[b.events.tier] - MAJOR_TIERS[a.events.tier] || (b.events.start_date ?? "").localeCompare(a.events.start_date ?? ""))[0];
    champs.push({
      id: p.slug, slug: p.slug, name: p.name, country: p.country?.toUpperCase() ?? null, region: p.country ? region(p.country) : "",
      hero: best.archetypes!.name, heroSlug: best.archetypes!.slug, heroClass: best.archetypes!.attributes?.class ?? [],
      year: Number(best.events.start_date!.slice(0, 4)), tier: best.events.tier, tierLabel: best.events.tiers?.label ?? best.events.tier,
      event: best.events.name, eventSlug: best.events.slug, top8s, wins: wins.length,
    });
    // daily answers: winners of a Calling or bigger; Battle Hardened winners can still be guessed
    if (MAJOR_TIERS[best.events.tier] >= 2) pool.push(p.slug);
  }
  champs.sort((a, b) => a.name.localeCompare(b.name));
  return { champs, pool, tops, players, heroName };
}
const champCache = unstable_cache(loadChamps, ["daily-champions-v4"], { revalidate: DAY_S });
export const champData = memo(async () => {
  const d = await champCache();
  return { ...d, byId: new Map(d.champs.map((c) => [c.id, c])) };
});

// ---------- answers ----------

// Pinned per puzzle once worked out, so a pool refresh during the day can't move today's answer.
// The lists load first, outside the pin: Next skips the cache for an unstable_cache called inside another,
// so loading them inside would read the whole card table again for every new puzzle.
export const dailyAnswerId = memo(async (mode: Mode, n: number): Promise<string | null> => {
  const pool = mode === "champion" ? (await champData()).pool : (await cardData()).pool;
  return unstable_cache(async () => pickDaily(pool, salt(), mode, n), ["daily-answer-v3", mode, String(n)], { revalidate: false })();
});

export async function answerId(mode: Mode, n: number, token?: string): Promise<string | null> {
  if (token && mode === "card") return pickUnlimited((await cardData()).pool, salt(), token);
  return dailyAnswerId(mode, n);
}

/** What the reveal shows. Only sent once the game is over. */
export function cardReveal(c: CardFacts, art?: ArtInfo) {
  return { name: cardLabel(c), href: cardHref("fab", c), image: art?.image ?? null, artist: art?.artist ?? null };
}
export function champReveal(c: Champ) {
  return { name: c.name, href: `/players/${c.slug}`, country: c.country, event: c.event, eventHref: `/fab/events/${c.eventSlug}`, hero: c.hero, heroHref: `/fab/archetypes/${c.heroSlug}`, year: c.year };
}

// ---------- Deep Cut ----------

/** Decklists running each card, from the monthly usage summary: about 15 small pages a day. */
async function loadUsage(): Promise<Record<string, number>> {
  const db = supabasePublic();
  const out: Record<string, number> = {};
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db.from("card_usage_monthly").select("card_id, decks")
      .eq("game_id", "fab").order("card_id").order("month").order("format").order("archetype_id").range(from, from + 999);
    if (error) throw new Error(`daily usage: ${error.message}`);
    for (const r of (data ?? []) as { card_id: string; decks: number }[]) out[r.card_id] = (out[r.card_id] ?? 0) + r.decks;
    if (!data || data.length < 1000) break;
  }
  return out;
}
const usageData = memo(unstable_cache(loadUsage, ["daily-usage-v1"], { revalidate: DAY_S }));

// The day's prompts with every right answer and its weight, worked out once and pinned per puzzle.
// The lists load outside the pin, as for dailyAnswerId.
export const deepCutDay = memo(async (n: number): Promise<Prompt[]> => {
  const [{ cards, setNames }, { tops, heroName }, usage] = await Promise.all([cardData(), champData(), usageData()]);
  return unstable_cache(async () => {
    const regions: Record<string, string> = {};
    for (const t of tops) if (t.c) regions[t.c] = region(t.c);
    return pickPrompts(candidates({ tops, cards, usage, sets: setNames, region: regions, heroName }), salt(), n);
  }, ["daily-deepcut-v3", String(n)], { revalidate: false })();
});

export type Entity = { id: string; label: string; href: string | null };
/** Autocomplete lists per kind. Ids: hero and player slugs, country codes, card names. */
export const deepCutLists = memo(async () => {
  const [{ cards }, { players, heroName, tops }] = await Promise.all([cardData(), champData()]);
  const byLabel = (a: [string, string], b: [string, string]) => a[1].localeCompare(b[1]);
  const codes = [...new Set(tops.map((t) => t.c).filter(Boolean))] as string[];
  return {
    hero: Object.entries(heroName).sort(byLabel),
    player: Object.entries(players).sort(byLabel),
    country: codes.map((c): [string, string] => [c, countryName(c)]).sort(byLabel),
    card: [...new Set(cards.map((c) => c.name))].sort(),
  };
});
/** Name and wiki link for an answer id. */
export async function entity(kind: Prompt["cat"], id: string): Promise<Entity> {
  if (kind === "hero") return { id, label: (await champData()).heroName[id] ?? id, href: `/fab/archetypes/${id}` };
  if (kind === "player") return { id, label: (await champData()).players[id] ?? id, href: `/players/${id}` };
  if (kind === "country") return { id, label: countryName(id), href: null };
  const c = (await cardData()).cards.find((x) => x.name === id);
  return { id, label: id, href: c ? cardHref("fab", c) : null };
}
