// Endstep Discord bot: slash commands over HTTP interactions, served as a Supabase Edge Function.
// Reads public data with the anon key and writes nothing. Setup: see the discord-bot-setup notes.
//
// One file on purpose. The app's tsconfig type-checks everything outside scripts/, and Deno needs
// ".ts" on relative imports, which that tsconfig rejects. The tests and scripts/discord/* import this file.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const SITE = "https://endstep.wiki";
export const COLOURS = { red: 0xe5262e, black: 0x111214, champion: 0xffd23f };

// ---------- games ----------
// Tier sets mirror lib/games.ts ("major"). Kept here so the function bundles on its own.
type Game = { name: string; unit: string; units: string; major: string[] };
export const GAMES: Record<string, Game> = {
  fab: { name: "Flesh and Blood", unit: "hero", units: "heroes", major: ["world_championship", "pro_tour", "nationals", "calling", "battle_hardened", "showdown"] },
  ptcg: { name: "Pokémon TCG", unit: "deck", units: "decks", major: ["world_championship", "international", "national", "regional", "special_event"] },
  mtg: { name: "Magic: The Gathering", unit: "archetype", units: "archetypes", major: ["world_championship", "pro_tour", "spotlight", "regional_championship"] },
  ygo: { name: "Yu-Gi-Oh! TCG", unit: "deck", units: "decks", major: ["world_championship", "wcq", "ycs", "regional", "ots"] },
  op: { name: "One Piece Card Game", unit: "leader", units: "leaders", major: ["world_championship", "national", "regional", "treasure_cup"] },
};
const gameOf = (id: string | undefined) => (id && GAMES[id] ? id : "fab");

export const PERIODS: Record<string, { label: string; days: number }> = {
  "30": { label: "last 30 days", days: 30 }, "90": { label: "last 90 days", days: 90 },
  "180": { label: "last 6 months", days: 180 }, "365": { label: "last year", days: 365 }, all: { label: "all time", days: 0 },
};

// listed on the ratings board: lib/ratings-bar.ts
const RATING_MIN_MATCHES = 25, RATING_MAX_RD = 100;

// ---------- command definitions (scripts/discord/register-commands.ts sends these) ----------
const STRING = 3;
const gameOption = {
  type: STRING, name: "game", description: "Which game. Flesh and Blood if left out", required: false,
  choices: Object.entries(GAMES).map(([value, g]) => ({ name: g.name, value })),
};
const lookup = (name: string, description: string) => ({ type: STRING, name, description, required: true, autocomplete: true });

export const COMMANDS = [
  { name: "player", description: "A player's wins, top 8s, winnings and last results", options: [lookup("name", "Player name"), gameOption] },
  { name: "event", description: "Winner and top 8 of an event", options: [lookup("name", "Event name"), gameOption] },
  { name: "hero", description: "Share, win rate and matchups for a hero or deck", options: [lookup("name", "Hero or deck"), gameOption] },
  { name: "h2h", description: "Head to head record between two players", options: [lookup("a", "First player"), lookup("b", "Second player"), gameOption] },
  {
    name: "meta", description: "Top 8 heroes or decks by share of top 8s at major events",
    options: [
      gameOption,
      { type: STRING, name: "format", description: "Format. The most played one if left out", required: false, autocomplete: true },
      { type: STRING, name: "period", description: "How far back. 90 days if left out", required: false, choices: Object.entries(PERIODS).map(([value, p]) => ({ name: p.label[0].toUpperCase() + p.label.slice(1), value })) },
    ],
  },
  { name: "next", description: "Upcoming major events", options: [gameOption] },
];

// ---------- formatting ----------
export type Embed = {
  title?: string; url?: string; description?: string; color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  image?: { url: string }; footer?: { text: string };
};
export type Reply = { content?: string; embeds?: Embed[]; flags?: number; allowed_mentions: { parse: never[] } };

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ymd = (d: string | null | undefined) => {
  const m = d ? /^(\d{4})-(\d{2})-(\d{2})/.exec(d) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};
/** "13 Dec 2026" */
export function fmtDate(d: string | null | undefined): string {
  const p = ymd(d);
  return p ? `${p[2]} ${MON[p[1] - 1]} ${p[0]}` : "";
}
/** "11-13 Dec 2026", "30 Nov-2 Dec 2026" */
export function fmtRange(start: string | null | undefined, end?: string | null): string {
  const a = ymd(start), b = ymd(end);
  if (!a) return "";
  if (!b || a.join() === b.join()) return fmtDate(start);
  if (a[0] !== b[0]) return `${fmtDate(start)}-${fmtDate(end)}`;
  if (a[1] !== b[1]) return `${a[2]} ${MON[a[1] - 1]}-${fmtDate(end)}`;
  return `${a[2]}-${fmtDate(end)}`;
}
/** "1st", "2nd", or the stored label ("Top 16") */
export function place(p: number | null | undefined, label?: string | null): string {
  if (label) return label;
  if (p == null) return "-";
  const s = ["th", "st", "nd", "rd"], v = p % 100;
  return p + (s[(v - 20) % 10] || s[v] || s[0]);
}
export const money = (usd: number) => `$${Math.round(usd).toLocaleString("en-US")}`;
export const pct = (x: number, digits = 1) => `${x.toFixed(digits)}%`;
/** Country code to flag emoji. Empty for missing or odd codes. */
export function flag(cc: string | null | undefined): string {
  if (!cc || !/^[A-Za-z]{2}$/.test(cc)) return "";
  return String.fromCodePoint(...[...cc.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}
/** Escape Discord markdown in names people typed. */
export const md = (s: string) => s.replace(/([\\*_~`|\[\]])/g, "\\$1");
const link = (text: string, path: string) => `[${md(text)}](${SITE}${path})`;
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

const reply = (embed: Embed): Reply => ({ embeds: [embed], allowed_mentions: { parse: [] } });
export const say = (content: string, ephemeral = false): Reply =>
  ({ content, allowed_mentions: { parse: [] }, ...(ephemeral ? { flags: 64 } : {}) });

// ---------- view models and formatters (pure, tested) ----------
export type PlayerView = {
  slug: string; name: string; country: string | null; game: string;
  results: number; wins: number; top8s: number; winnings: number;
  rating: number | null; main: { name: string; n: number } | null;
  last: { place: string; event: string; eventPath: string; deck: string | null; date: string | null }[];
};
export function playerReply(v: PlayerView): Reply {
  const g = GAMES[v.game];
  const head = [flag(v.country), g.name].filter(Boolean).join(" ");
  if (!v.results) {
    return reply({ title: v.name, url: `${SITE}/players/${v.slug}`, color: COLOURS.red, description: `${head}\nNo ${g.name} results on record yet.` });
  }
  const fields = [
    { name: "Wins", value: String(v.wins), inline: true },
    { name: "Top 8s", value: String(v.top8s), inline: true },
    { name: "Winnings", value: v.winnings ? money(v.winnings) : "-", inline: true },
    { name: "Rating", value: v.rating != null ? String(Math.round(v.rating)) : "Not rated yet", inline: true },
    { name: `Most played ${g.unit}`, value: v.main ? `${md(v.main.name)} (${v.main.n})` : "-", inline: true },
    { name: "Events", value: String(v.results), inline: true },
  ];
  if (v.last.length) {
    fields.push({
      name: "Last results",
      value: v.last.map((r) => `${r.place === "-" ? "Played" : `${r.place} at`} ${link(r.event, r.eventPath)}${r.deck ? ` with ${md(r.deck)}` : ""}${r.date ? `, ${fmtDate(r.date)}` : ""}`).join("\n"),
      inline: false,
    });
  }
  return reply({ title: v.name, url: `${SITE}/players/${v.slug}`, color: COLOURS.red, description: head, fields });
}

export type EventView = {
  game: string; slug: string; name: string; tier: string | null; format: string | null;
  start: string | null; end: string | null; city: string | null; country: string | null; online: boolean;
  fieldSize: number | null;
  top: { place: number | null; label: string | null; player: string; deck: string | null }[];
  today: string;
};
export function eventReply(v: EventView): Reply {
  const path = `/${v.game}/events/${v.slug}`;
  const where = v.online ? "Online" : [v.city, flag(v.country)].filter(Boolean).join(" ");
  const facts = [v.tier, v.format, where, fmtRange(v.start, v.end)].filter(Boolean).join(" · ");
  const winner = v.top.find((r) => r.place === 1);
  if (!v.top.length) {
    const upcoming = v.start && v.start >= v.today;
    return reply({ title: v.name, url: SITE + path, color: COLOURS.red, description: `${facts}\n${upcoming ? "Not played yet." : "No results on record yet."}` });
  }
  const fields = [
    { name: "Winner", value: winner ? md(winner.player) : "-", inline: true },
    { name: cap(GAMES[v.game].unit), value: winner?.deck ? md(winner.deck) : "-", inline: true },
    { name: "Players", value: v.fieldSize ? String(v.fieldSize) : "-", inline: true },
    { name: "Top 8", value: v.top.map((r) => `${place(r.place, r.label)} ${md(r.player)}${r.deck ? ` · ${md(r.deck)}` : ""}`).join("\n"), inline: false },
  ];
  return reply({
    title: v.name, url: SITE + path, color: winner ? COLOURS.champion : COLOURS.red, description: facts, fields,
    image: { url: `${SITE}${path}/top8.png` },
  });
}

export type HeroView = {
  game: string; slug: string; name: string; matchupsDown?: boolean;
  share: { pct: number; top8: number; total: number; format: string } | null;
  winRate: { w: number; l: number } | null;
  best: { name: string; w: number; l: number } | null;
  worst: { name: string; w: number; l: number } | null;
  lastWin: { player: string; event: string; date: string | null; url: string } | null;
};
const wr = (m: { w: number; l: number }) => `${pct((100 * m.w) / (m.w + m.l))} over ${m.w + m.l}`;
export function heroReply(v: HeroView): Reply {
  const g = GAMES[v.game];
  const fields = [
    {
      name: "Share of top 8s",
      value: v.share ? `${pct(v.share.pct)} (${v.share.top8} of ${v.share.total}) in ${v.share.format}, major events, last 90 days` : "No major top 8s in the last 90 days",
      inline: false,
    },
    {
      name: "Win rate", inline: false,
      value: v.matchupsDown ? "Not available right now" : v.winRate && v.winRate.w + v.winRate.l ? `${wr(v.winRate)} matches, last year` : "No matches on record",
    },
  ];
  if (v.best) fields.push({ name: "Best matchup", value: `${md(v.best.name)}, ${wr(v.best)}`, inline: true });
  if (v.worst) fields.push({ name: "Worst matchup", value: `${md(v.worst.name)}, ${wr(v.worst)}`, inline: true });
  fields.push({
    name: "Latest winning list",
    value: v.lastWin ? `[${md(`${v.lastWin.player} at ${v.lastWin.event}`)}](${v.lastWin.url})${v.lastWin.date ? `, ${fmtDate(v.lastWin.date)}` : ""}` : "None on record",
    inline: false,
  });
  return reply({
    title: v.name, url: `${SITE}/${v.game}/archetypes/${v.slug}`, color: COLOURS.red, description: g.name, fields,
    footer: { text: "Paper matches only. Mirrors and draws left out." },
  });
}

export type H2hView = {
  a: { slug: string; name: string }; b: { slug: string; name: string }; game: string | null;
  w: number; l: number; d: number;
  last: { outcome: "W" | "L" | "D"; event: string; eventPath: string; round: string; heroA: string | null; heroB: string | null; date: string | null }[];
};
export function h2hReply(v: H2hView): Reply {
  const path = `/players/${v.a.slug}/vs/${v.b.slug}`;
  const title = `${v.a.name} vs ${v.b.name}`;
  const n = v.w + v.l + v.d;
  const scope = v.game ? ` in ${GAMES[v.game].name}` : "";
  if (!n) return reply({ title, url: SITE + path, color: COLOURS.red, description: `No recorded matches between them${scope}.` });
  const rec = `${v.w}-${v.l}${v.d ? `-${v.d}` : ""}`;
  const verb = v.w > v.l ? "leads" : v.w < v.l ? "trails" : "is level at";
  const description = `${md(v.a.name)} ${verb} ${rec}${scope}.`;
  const lines = v.last.map((m) => {
    const heroes = m.heroA && m.heroB ? ` · ${md(m.heroA)} vs ${md(m.heroB)}` : "";
    return `${m.outcome} · ${link(m.event, m.eventPath)}, ${m.round}${heroes}`;
  });
  return reply({
    title, url: SITE + path, color: COLOURS.red, description,
    fields: [{ name: n > v.last.length ? `Last ${v.last.length} of ${n} meetings` : n === 1 ? "Meeting" : "Meetings", value: lines.join("\n"), inline: false }],
  });
}

export type MetaView = {
  game: string; format: { id: string; label: string }; period: string;
  total: number; wins: number; rates?: boolean;
  rows: { name: string; slug: string; top8: number; wins: number; w: number; l: number }[];
};
export function metaReply(v: MetaView): Reply {
  const g = GAMES[v.game], p = PERIODS[v.period];
  const url = `${SITE}/${v.game}/meta?format=${v.format.id}&period=${v.period}&tiers=major`;
  const title = `${v.format.label} meta, ${p.label}`;
  if (!v.total) return reply({ title, url, color: COLOURS.black, description: `No major event top 8s in ${v.format.label} for the ${p.label}.` });
  const lines = v.rows.map((r, i) => {
    const n = r.w + r.l;
    const rate = n ? `, ${pct((100 * r.w) / n)} win rate (${n})` : "";
    return `${i + 1}. ${link(r.name, `/${v.game}/archetypes/${r.slug}`)} ${pct((100 * r.top8) / v.total)}${rate}`;
  });
  return reply({
    title, url, color: COLOURS.black, description: lines.join("\n"),
    footer: { text: `${g.name} · ${v.total} top 8s and ${v.wins} wins at major events. ${v.rates === false ? "Win rates not available right now." : "Win rate from paper matches, mirrors left out."}` },
  });
}

export type NextView = { game: string; events: { slug: string; name: string; start: string | null; end: string | null; city: string | null; country: string | null; online: boolean }[] };
export function nextReply(v: NextView): Reply {
  const g = GAMES[v.game];
  const url = `${SITE}/events?game=${v.game}`;
  if (!v.events.length) return reply({ title: `Next ${g.name} majors`, url, color: COLOURS.red, description: "Nothing on the calendar yet." });
  const lines = v.events.map((e) => {
    const where = e.online ? "Online" : [e.city, flag(e.country)].filter(Boolean).join(" ");
    return `${fmtRange(e.start, e.end)} · ${link(e.name, `/${v.game}/events/${e.slug}`)}${where ? ` · ${md(where)}` : ""}`;
  });
  return reply({ title: `Next ${g.name} majors`, url, color: COLOURS.red, description: lines.join("\n") });
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

// ---------- data ----------
type Db = SupabaseClient;
type Option = { name: string; type: number; value?: string | number | boolean; focused?: boolean; options?: Option[] };
export type Ctx = { db: Db; today: string };

const daysAgo = (today: string, n: number) => new Date(Date.parse(today) - n * 864e5).toISOString().slice(0, 10);
// A failed or timed-out query must not read as "no results": throw, and the user gets a retry message.
// Rows are untyped (no generated Database types), so this hands back any.
type Res<T> = { data: T | null; error: { message: string } | null };
// deno-lint-ignore no-explicit-any
function ok(r: Res<unknown>): any {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}
// For extras (win rates): a timeout drops that part of the reply instead of the whole reply.
// deno-lint-ignore no-explicit-any
const soft = (r: Res<unknown>): any => (r.error ? (console.error(r.error.message), null) : r.data);
const one = <T>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);

/** Same as public.norm(): lower case, accents off, punctuation to spaces. search_items.doc is stored this way. */
export const norm = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();

type Kind = "player" | "event" | "archetype";
const KIND_PATH: Record<Kind, RegExp> = { player: /^\/players\/([^/]+)$/, event: /^\/[^/]+\/events\/([^/]+)$/, archetype: /^\/[^/]+\/archetypes\/([^/]+)$/ };

// Autocomplete reads search_items (what public.search() reads) with a plain substring match.
// public.search() itself ran 1-3.5s and timed out on three-letter queries, too slow for Discord's 3s limit.
export async function suggest(db: Db, kind: Kind, game: string, q: string, n = 10) {
  const t = norm(q).slice(0, 60);
  let query = db.from("search_items").select("url, title, subtitle").eq("kind", kind).order("weight", { ascending: false }).limit(n);
  if (kind !== "player") query = query.eq("game_id", game);
  if (t.length >= 2) query = query.ilike("doc", `%${t}%`);
  const data = ok(await query);
  return (data ?? []).flatMap((r: { url: string; title: string; subtitle: string | null }) => {
    const slug = KIND_PATH[kind].exec(r.url)?.[1];
    if (!slug) return [];
    const extra = kind === "event" ? fmtDate(r.subtitle) : kind === "player" ? flag(r.subtitle) : "";
    return [{ name: clip(extra ? `${r.title} · ${extra}` : r.title, 100), value: decodeURIComponent(slug).slice(0, 100) }];
  });
}

/** Autocomplete sends the slug; typed text that matches no slug falls back to the best search hit. */
async function resolve(db: Db, kind: Kind, game: string, input: string): Promise<string | null> {
  const table = kind === "player" ? "players" : kind === "event" ? "events" : "archetypes";
  if (/^[a-z0-9-]+$/.test(input)) {
    let q = db.from(table).select("slug").eq("slug", input).is("deleted_at", null);
    if (kind !== "player") q = q.eq("game_id", game);
    const data = ok(await q.maybeSingle());
    if (data) return input;
  }
  const hit = (await suggest(db, kind, game, input, 1))[0];
  if (hit) return hit.value;
  // fuzzy fallback for typos; it can be slow, so a timeout here just means "not found"
  const data = soft(await db.rpc("search", { q: input, game: kind === "player" ? null : game, n: 20 }));
  const row = (data ?? []).find((r: { kind: string }) => r.kind === kind) as { url: string } | undefined;
  return row ? KIND_PATH[kind].exec(row.url)?.[1] ?? null : null;
}

// approx winnings: the result's own prize, otherwise the event's payout band (public.result_prize)
type Payout = { from: number; to: number; usd: number };
export function prize(own: number | null, placement: number | null, payouts: Payout[] | null): number {
  if (own != null) return Number(own);
  if (placement == null || !payouts) return 0;
  const b = payouts.find((x) => placement >= Number(x.from) && placement <= Number(x.to));
  return b ? Number(b.usd) : 0;
}

async function playerView(ctx: Ctx, slug: string, gameOpt: string | undefined): Promise<PlayerView | null> {
  const { db } = ctx;
  const p = ok(await db.from("players").select("id, slug, name, country").eq("slug", slug).is("deleted_at", null).maybeSingle());
  if (!p) return null;
  const data = ok(await db.from("results")
    .select("placement, placement_label, prize_usd, archetypes(name), events!inner(slug, name, start_date, game_id, prize_payouts, deleted_at)")
    .eq("player_id", p.id).is("deleted_at", null).is("events.deleted_at", null).limit(3000));
  const all = (data ?? []).map((r: any) => ({ ...r, archetypes: one(r.archetypes), events: one(r.events) })).filter((r: any) => r.events);
  // no game given: Flesh and Blood, unless they have no results there and do elsewhere
  let game = gameOf(gameOpt);
  if (!gameOpt && !all.some((r: any) => r.events.game_id === game)) {
    const by = new Map<string, number>();
    for (const r of all) by.set(r.events.game_id, (by.get(r.events.game_id) ?? 0) + 1);
    const top = [...by].sort((x, y) => y[1] - x[1])[0]?.[0];
    if (top && GAMES[top]) game = top;
  }
  const rs = all.filter((r: any) => r.events.game_id === game)
    .sort((x: any, y: any) => (y.events.start_date ?? "").localeCompare(x.events.start_date ?? ""));
  const decks = new Map<string, number>();
  for (const r of rs) if (r.archetypes) decks.set(r.archetypes.name, (decks.get(r.archetypes.name) ?? 0) + 1);
  const main = [...decks].sort((x, y) => y[1] - x[1])[0];
  const rating = ok(await db.from("player_ratings").select("rating, rd, matches").eq("game_id", game).eq("player_id", p.id).maybeSingle());
  const rated = rating && rating.matches >= RATING_MIN_MATCHES && Number(rating.rd) <= RATING_MAX_RD;
  return {
    slug: p.slug, name: p.name, country: p.country, game,
    results: rs.length,
    wins: rs.filter((r: any) => r.placement === 1).length,
    top8s: rs.filter((r: any) => r.placement != null && r.placement <= 8).length,
    winnings: rs.reduce((s: number, r: any) => s + prize(r.prize_usd, r.placement, r.events.prize_payouts), 0),
    rating: rated ? Number(rating.rating) : null,
    main: main ? { name: main[0], n: main[1] } : null,
    last: rs.slice(0, 3).map((r: any) => ({
      place: place(r.placement, r.placement_label), event: r.events.name, eventPath: `/${game}/events/${r.events.slug}`,
      deck: r.archetypes?.name ?? null, date: r.events.start_date,
    })),
  };
}

async function eventView(ctx: Ctx, game: string, slug: string): Promise<EventView | null> {
  const { db } = ctx;
  const e = ok(await db.from("events")
    .select("id, slug, name, start_date, end_date, city, country, player_count, is_online, tiers(label), formats(label)")
    .eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle());
  if (!e) return null;
  const [topRes, countRes] = await Promise.all([
    db.from("results").select("placement, placement_label, players(name), archetypes(name)")
      .eq("event_id", e.id).is("deleted_at", null).lte("placement", 8).order("placement").limit(8),
    db.from("results").select("id", { count: "exact", head: true }).eq("event_id", e.id).is("deleted_at", null),
  ]);
  const top = ok(topRes), count = (ok(countRes), countRes.count);
  return {
    game, slug: e.slug, name: e.name, tier: one<any>(e.tiers)?.label ?? null, format: one<any>(e.formats)?.label ?? null,
    start: e.start_date, end: e.end_date, city: e.city, country: e.country, online: !!e.is_online,
    // the stated field size, or the head count when more than the top 8 is on record
    fieldSize: e.player_count ?? (count && count > 8 ? count : null),
    top: (top ?? []).map((r: any) => ({ place: r.placement, label: r.placement_label, player: one<any>(r.players)?.name ?? "Unknown", deck: one<any>(r.archetypes)?.name ?? null })),
    today: ctx.today,
  };
}

type Mu = { x: string; y: string; wins: number; losses: number };

async function heroView(ctx: Ctx, game: string, slug: string): Promise<HeroView | null> {
  const { db, today } = ctx;
  const a = ok(await db.from("archetypes").select("id, slug, name").eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle());
  if (!a) return null;
  const since90 = daysAgo(today, 90), since365 = daysAgo(today, 365);

  const [top8s, muRes, winsRes, formatsRes] = await Promise.all([
    majorTop8s(ctx, game, since90),
    db.rpc("hero_matchups", { p_game: game, p_since: since365 }),
    db.from("results").select("id, decklist_url, has_deck:deck->0, players(name), events!inner(name, start_date, tier, deleted_at)")
      .eq("archetype_id", a.id).eq("placement", 1).is("deleted_at", null).is("events.deleted_at", null).limit(1000),
    db.from("formats").select("id, label").eq("game_id", game),
  ]);

  const muRows = soft(muRes), wins = ok(winsRes), formats = ok(formatsRes);
  // share: in the format where this hero made the most top 8s
  const byFormat = new Map<string, { mine: number; total: number }>();
  for (const r of top8s) {
    const f = r.format ?? "other";
    const t = byFormat.get(f) ?? { mine: 0, total: 0 };
    t.total++; if (r.archetype_id === a.id) t.mine++;
    byFormat.set(f, t);
  }
  const fmt = [...byFormat].filter(([, t]) => t.mine).sort((x, y) => y[1].mine - x[1].mine)[0];
  const label = (id: string) => (formats ?? []).find((f: any) => f.id === id)?.label ?? id;

  const matchupsDown = muRows == null;
  const mine = ((muRows ?? []) as Mu[]).filter((m) => m.x === a.id);
  const w = mine.reduce((s, m) => s + Number(m.wins), 0), l = mine.reduce((s, m) => s + Number(m.losses), 0);
  const ranked = mine.filter((m) => Number(m.wins) + Number(m.losses) >= 15)
    .map((m) => ({ y: m.y, w: Number(m.wins), l: Number(m.losses), p: Number(m.wins) / (Number(m.wins) + Number(m.losses)) }))
    .sort((x, y) => y.p - x.p);
  const ends = ranked.length >= 2 ? [ranked[0], ranked[ranked.length - 1]] : [];
  const names = ends.length ? ok(await db.from("archetypes").select("id, name").in("id", ends.map((m) => m.y))) : [];
  const nameOf = (id: string) => (names ?? []).find((n: any) => n.id === id)?.name ?? "Unknown";

  // newest winning list from a major event, else from any event
  const lists = ((wins ?? []) as any[]).map((r) => ({ ...r, events: one<any>(r.events) }))
    .filter((r) => r.events && (r.has_deck || /^https?:\/\//.test(r.decklist_url ?? "")))
    .sort((x, y) => (y.events.start_date ?? "").localeCompare(x.events.start_date ?? ""));
  const lastWin = lists.find((r) => GAMES[game].major.includes(r.events.tier)) ?? lists[0];

  return {
    game, slug: a.slug, name: a.name, matchupsDown,
    share: fmt ? { pct: (100 * fmt[1].mine) / fmt[1].total, top8: fmt[1].mine, total: fmt[1].total, format: label(fmt[0]) } : null,
    winRate: w + l ? { w, l } : null,
    best: ends.length ? { name: nameOf(ends[0].y), w: ends[0].w, l: ends[0].l } : null,
    worst: ends.length ? { name: nameOf(ends[1].y), w: ends[1].w, l: ends[1].l } : null,
    lastWin: lastWin ? {
      player: one<any>(lastWin.players)?.name ?? "Unknown", event: lastWin.events.name, date: lastWin.events.start_date,
      // the decklist page on Endstep, otherwise the official list it links to
      url: lastWin.has_deck ? `${SITE}/${game}/decks/${lastWin.id}` : lastWin.decklist_url,
    } : null,
  };
}

// Top 8 results at major events since a date. Events first, then their results in batches: one
// filtered join over every result timed out under load.
async function majorTop8s(ctx: Ctx, game: string, since: string | null, format?: string): Promise<any[]> {
  const { db, today } = ctx;
  const events = await pages((from, to) => {
    let q = db.from("events").select("id, format").eq("game_id", game).in("tier", GAMES[game].major)
      .lte("start_date", today).is("deleted_at", null);
    if (since) q = q.gte("start_date", since);
    if (format) q = q.eq("format", format);
    return q.order("id").range(from, to);
  });
  const fmt = new Map(events.map((e) => [e.id, e.format]));
  const ids = [...fmt.keys()], batches: string[][] = [];
  for (let i = 0; i < ids.length; i += 100) batches.push(ids.slice(i, i + 100));
  const rows = await Promise.all(batches.map((b) => pages((from, to) => db.from("results")
    .select("event_id, placement, archetype_id, archetypes(id, slug, name)")
    .in("event_id", b).lte("placement", 8).not("archetype_id", "is", null).is("deleted_at", null)
    .order("id").range(from, to))));
  return rows.flat().map((r) => ({ ...r, format: fmt.get(r.event_id) }));
}

async function pages(fetch: (from: number, to: number) => PromiseLike<Res<any[]>>, max = 10): Promise<any[]> {
  const out: any[] = [];
  for (let i = 0; i < max; i++) {
    const data = ok(await fetch(i * 1000, i * 1000 + 999));
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

async function h2hView(ctx: Ctx, aSlug: string, bSlug: string, gameOpt: string | undefined): Promise<H2hView | null> {
  const { db } = ctx;
  const ps = ok(await db.from("players").select("id, slug, name").in("slug", [aSlug, bSlug]).is("deleted_at", null));
  const a = (ps ?? []).find((p: any) => p.slug === aSlug), b = (ps ?? []).find((p: any) => p.slug === bSlug);
  if (!a || !b) return null;
  const data = ok(await db.from("matches")
    .select("stage, round, player_a, winner, result, ha:archetypes!matches_archetype_a_fkey(name), hb:archetypes!matches_archetype_b_fkey(name), events!inner(slug, name, game_id, start_date, deleted_at)")
    .is("deleted_at", null).is("events.deleted_at", null)
    .or(`and(player_a.eq.${a.id},player_b.eq.${b.id}),and(player_a.eq.${b.id},player_b.eq.${a.id})`)
    .limit(500));
  const all = (data ?? []).map((m: any) => ({ ...m, events: one<any>(m.events) })).filter((m: any) => m.events)
    .sort((x: any, y: any) => (y.events.start_date ?? "").localeCompare(x.events.start_date ?? "") || (y.round ?? 0) - (x.round ?? 0));
  // no game given: Flesh and Blood if they met there, otherwise every game
  let game: string | null = gameOf(gameOpt);
  if (!gameOpt && !all.some((m: any) => m.events.game_id === game)) game = null;
  const ms = game ? all.filter((m: any) => m.events.game_id === game) : all;
  const sides: H2hView["last"] = ms.map((m: any) => {
    const aIsA = m.player_a === a.id;
    const outcome: "W" | "L" | "D" = m.winner === a.id ? "W" : m.winner === b.id ? "L" : "D";
    const ha = one<any>(m.ha)?.name ?? null, hb = one<any>(m.hb)?.name ?? null;
    return {
      outcome, event: m.events.name as string, eventPath: `/${m.events.game_id}/events/${m.events.slug}`,
      round: m.stage === "top_cut" ? "top cut" : m.round != null ? `round ${m.round}` : "",
      heroA: aIsA ? ha : hb, heroB: aIsA ? hb : ha, date: m.events.start_date as string | null,
    };
  });
  return {
    a: { slug: a.slug, name: a.name }, b: { slug: b.slug, name: b.name }, game,
    w: sides.filter((s) => s.outcome === "W").length, l: sides.filter((s) => s.outcome === "L").length, d: sides.filter((s) => s.outcome === "D").length,
    last: sides.slice(0, 5),
  };
}

async function metaView(ctx: Ctx, game: string, formatOpt: string | undefined, periodOpt: string | undefined): Promise<MetaView> {
  const { db, today } = ctx;
  const period = periodOpt && PERIODS[periodOpt] ? periodOpt : "90";
  const days = PERIODS[period].days;
  const since = days ? daysAgo(today, days) : null;
  const formats = ok(await db.from("formats").select("id, label").eq("game_id", game));
  let format = (formats ?? []).find((f: any) => f.id === formatOpt || f.label.toLowerCase() === formatOpt?.toLowerCase());
  if (!format) {
    // the format with the most major events in the last year
    const evs = ok(await db.from("events").select("format").eq("game_id", game).in("tier", GAMES[game].major)
      .gte("start_date", daysAgo(today, 365)).lte("start_date", today).is("deleted_at", null).limit(2000));
    const n = new Map<string, number>();
    for (const e of evs ?? []) if (e.format && e.format !== "other") n.set(e.format, (n.get(e.format) ?? 0) + 1);
    const id = [...n].sort((x, y) => y[1] - x[1])[0]?.[0];
    format = (formats ?? []).find((f: any) => f.id === id) ?? (formats ?? [])[0] ?? { id: "other", label: "Other" };
  }
  const [rows, muRes] = await Promise.all([
    majorTop8s(ctx, game, since, format.id),
    db.rpc("hero_matchups", { p_game: game, p_format: format.id, p_since: since }),
  ]);
  const mu = soft(muRes);
  const tally = new Map<string, { name: string; slug: string; top8: number; wins: number; w: number; l: number }>();
  let wins = 0;
  for (const r of rows) {
    const h = one<any>(r.archetypes);
    if (!h) continue;
    const t = tally.get(h.id) ?? { name: h.name, slug: h.slug, top8: 0, wins: 0, w: 0, l: 0 };
    t.top8++; if (r.placement === 1) { t.wins++; wins++; }
    tally.set(h.id, t);
  }
  for (const m of (mu ?? []) as Mu[]) {
    const t = tally.get(m.x);
    if (t) { t.w += Number(m.wins); t.l += Number(m.losses); }
  }
  return {
    game, format: { id: format.id, label: format.label }, period, total: rows.length, wins, rates: mu != null,
    rows: [...tally.values()].sort((x, y) => y.top8 - x.top8 || y.wins - x.wins).slice(0, 8),
  };
}

async function nextView(ctx: Ctx, game: string): Promise<NextView> {
  const data = ok(await ctx.db.from("events").select("slug, name, start_date, end_date, city, country, is_online")
    .eq("game_id", game).in("tier", GAMES[game].major).gte("start_date", ctx.today).is("deleted_at", null)
    .order("start_date").limit(8));
  return {
    game,
    events: (data ?? []).map((e: any) => ({ slug: e.slug, name: e.name, start: e.start_date, end: e.end_date, city: e.city, country: e.country, online: !!e.is_online })),
  };
}

// ---------- commands ----------
const flat = (opts: Option[] | undefined): Record<string, string> =>
  Object.fromEntries((opts ?? []).filter((o) => o.value != null).map((o) => [o.name, String(o.value).trim()]));

const notFound = (what: string, q: string) => say(`Couldn't find ${what} called "${clip(q, 80)}". Pick one from the list as you type.`, true);

export async function runCommand(name: string, options: Option[] | undefined, ctx: Ctx): Promise<Reply> {
  const o = flat(options);
  const game = gameOf(o.game);
  switch (name) {
    case "player": {
      const slug = await resolve(ctx.db, "player", game, o.name ?? "");
      const v = slug && (await playerView(ctx, slug, o.game));
      return v ? playerReply(v) : notFound("a player", o.name ?? "");
    }
    case "event": {
      const slug = await resolve(ctx.db, "event", game, o.name ?? "");
      const v = slug && (await eventView(ctx, game, slug));
      return v ? eventReply(v) : notFound(`a ${GAMES[game].name} event`, o.name ?? "");
    }
    case "hero": {
      const slug = await resolve(ctx.db, "archetype", game, o.name ?? "");
      const v = slug && (await heroView(ctx, game, slug));
      return v ? heroReply(v) : notFound(`a ${GAMES[game].unit}`, o.name ?? "");
    }
    case "h2h": {
      const [a, b] = await Promise.all([resolve(ctx.db, "player", game, o.a ?? ""), resolve(ctx.db, "player", game, o.b ?? "")]);
      if (!a) return notFound("a player", o.a ?? "");
      if (!b) return notFound("a player", o.b ?? "");
      if (a === b) return say("Pick two different players.", true);
      const v = await h2hView(ctx, a, b, o.game);
      return v ? h2hReply(v) : say("Couldn't load those players.", true);
    }
    case "meta":
      return metaReply(await metaView(ctx, game, o.format, o.period));
    case "next":
      return nextReply(await nextView(ctx, game));
  }
  return say("I don't know that command.", true);
}

export async function autocomplete(name: string, options: Option[] | undefined, ctx: Ctx) {
  const focused = (options ?? []).find((o) => o.focused);
  if (!focused) return [];
  const game = gameOf(flat(options).game);
  const q = String(focused.value ?? "");
  if (name === "meta" && focused.name === "format") {
    const data = ok(await ctx.db.from("formats").select("id, label").eq("game_id", game));
    const t = q.toLowerCase();
    return (data ?? []).filter((f: any) => f.id !== "other" && (!t || f.label.toLowerCase().includes(t) || f.id.includes(t)))
      .slice(0, 25).map((f: any) => ({ name: f.label, value: f.id }));
  }
  const kind: Kind | null = name === "player" || name === "h2h" ? "player" : name === "event" ? "event" : name === "hero" ? "archetype" : null;
  return kind ? suggest(ctx.db, kind, game, q) : [];
}

// ---------- HTTP ----------
function hex(s: string): Uint8Array<ArrayBuffer> {
  if (!/^(?:[0-9a-fA-F]{2})+$/.test(s)) throw new Error("bad hex");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return out;
}

/** Discord signs timestamp + body with Ed25519. Anything malformed is a fail. */
export async function verifyDiscord(publicKeyHex: string, signatureHex: string | null, timestamp: string | null, body: string): Promise<boolean> {
  if (!signatureHex || !timestamp) return false;
  try {
    const key = await crypto.subtle.importKey("raw", hex(publicKeyHex), { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify({ name: "Ed25519" }, key, hex(signatureHex), new TextEncoder().encode(timestamp + body));
  } catch {
    return false;
  }
}

export type Env = { publicKey: string; supabaseUrl: string; supabaseKey: string };
type Interaction = { type: number; application_id: string; token: string; data?: { name: string; options?: Option[] } };

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const today = () => new Date().toISOString().slice(0, 10);
const QUICK_MS = 2200;

/** Handle one interaction. `later` keeps background work alive after the response (EdgeRuntime.waitUntil). */
export async function handleRequest(req: Request, env: Env, later: (p: Promise<unknown>) => void = () => {}): Promise<Response> {
  if (req.method !== "POST") return new Response("Endstep Discord bot", { status: 200 });
  const body = await req.text();
  const ok = await verifyDiscord(env.publicKey, req.headers.get("x-signature-ed25519"), req.headers.get("x-signature-timestamp"), body);
  if (!ok) return new Response("Bad signature", { status: 401 });
  const i = JSON.parse(body) as Interaction;
  if (i.type === 1) return json({ type: 1 });

  const ctx: Ctx = {
    db: createClient(env.supabaseUrl, env.supabaseKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }),
    today: today(),
  };
  if (i.type === 4) {
    // Discord drops autocomplete answers after 3s: send nothing rather than nothing in time
    const choices = await Promise.race([
      autocomplete(i.data?.name ?? "", i.data?.options, ctx).catch(() => []),
      new Promise<never[]>((r) => setTimeout(() => r([]), 2500)),
    ]);
    return json({ type: 8, data: { choices } });
  }
  if (i.type !== 2 || !i.data) return json({ type: 4, data: say("I can't do that one.", true) });

  // answer straight away when the query is quick; otherwise show "thinking" and edit the reply when done
  const work = runCommand(i.data.name, i.data.options, ctx).catch((e) => {
    console.error(i.data?.name, e);
    return say("Something went wrong fetching that. Try again in a minute.");
  });
  const quick = await Promise.race([work, new Promise<null>((r) => setTimeout(() => r(null), QUICK_MS))]);
  if (quick) return json({ type: 4, data: quick });
  later(work.then((data) =>
    fetch(`https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}/messages/@original`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(data),
    }).then((r) => { if (!r.ok) console.error("edit failed", r.status); })));
  return json({ type: 5 });
}

// Deno entry. Guarded so Node (tests, scripts) can import this file without starting a server.
type DenoLike = { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Response | Promise<Response>): unknown };
const deno = (globalThis as { Deno?: DenoLike }).Deno;
if (deno) {
  const need = (k: string) => deno.env.get(k) ?? "";
  const env: Env = {
    publicKey: need("DISCORD_PUBLIC_KEY"),
    supabaseUrl: need("SUPABASE_URL"),
    // the anon key Supabase injects; ENDSTEP_PUBLIC_KEY can override it with the sb_publishable_ key
    supabaseKey: deno.env.get("ENDSTEP_PUBLIC_KEY") || need("SUPABASE_ANON_KEY"),
  };
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  deno.serve((req) => handleRequest(req, env, (p) => (runtime ? runtime.waitUntil(p) : void p)));
}
