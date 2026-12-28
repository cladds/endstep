// Reads from the precomputed summaries (migration 20261223130100_precomputed_summaries), with the old
// live queries as a fallback while that migration isn't applied, so this code can ship first.
// safe() is for optional side panels only. The thing a page exists to show goes through must() (lib/must.ts):
// a failed read must never be cached as an empty page or a 404.
import { unstable_cache } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { supabasePublic } from "@/lib/supabase/public";
import { must } from "@/lib/must";

type Err = { code?: string; message?: string } | null | undefined;

/** The table, view or function isn't there (migration not applied yet). */
export const isMissing = (e: Err) => !!e && ["PGRST205", "PGRST202", "42P01", "42883"].includes(e.code ?? "");

/** Await p; on any error log it and return the fallback instead of failing the render. */
export async function safe<T>(p: PromiseLike<T> | (() => PromiseLike<T>), fallback: T, label = "query"): Promise<T> {
  try {
    return await (typeof p === "function" ? p() : p);
  } catch (e) {
    console.error(`[summary] ${label} failed:`, e instanceof Error ? e.message : e);
    return fallback;
  }
}

const fail = (label: string, e: Err): never => { throw new Error(`${label}: ${e?.code ?? ""} ${e?.message ?? ""}`.trim()); };

/** The games table, cached: the layout asks for it on every render. */
export const gamesList = unstable_cache(async () => {
  const { data, error } = await supabasePublic().from("games").select("id, name, archetype_label, is_active")
    .order("is_active", { ascending: false }).order("name");
  if (error) fail("games", error);
  return (data ?? []) as { id: string; name: string; archetype_label: string; is_active: boolean }[];
}, ["games-list"], { revalidate: 3600 });

// ---------------------------------------------------------------------------------------------
export type GameStats = { events: number; results: number; decklists: number; players: number; archetypes: number; winner_tiers: string[] };

/** Hub numbers for one game. Falls back to live counts if the summary or its row is missing. */
export async function gameStats(db: SupabaseClient, game: string): Promise<GameStats> {
  const { data, error } = await db.from("game_stats").select("events, results, decklists, players, archetypes, winner_tiers").eq("game_id", game).maybeSingle();
  if (data) return data as GameStats;
  if (error && !isMissing(error)) fail("game_stats", error);
  const count = (table: string) => db.from(table).select("*", { count: "exact", head: true }).is("deleted_at", null).eq("game_id", game);
  const results = (decks = false) => {
    let q = db.from("results").select("id, events!inner(game_id)", { count: "exact", head: true }).is("deleted_at", null).eq("game_id", game);
    if (decks) q = q.not("deck", "is", null);
    return q;
  };
  const [e, r, d, a] = await Promise.all([count("events"), results(), results(true), count("archetypes")]);
  for (const x of [e, r, d, a]) if (x.error) fail("game counts", x.error);
  return { events: e.count ?? 0, results: r.count ?? 0, decklists: d.count ?? 0, players: 0, archetypes: a.count ?? 0, winner_tiers: [] };
}

/** Same, cached per game for pages that render on every request. */
export const cachedGameStats = unstable_cache((game: string) => gameStats(supabasePublic(), game), ["game-stats"], { revalidate: 1800 });

// ---------------------------------------------------------------------------------------------
export type ShareRow = { format: string; archetype_id: string | null; results: number; top8s: number; wins: number; decks: number };
export type ShareQuery = { since?: string | null; until?: string | null; format?: string | null; tiers?: string[] | null };

/**
 * Results per format and archetype for a window (since inclusive, until exclusive). The summary
 * counts every result; the fallback only fetches top 8s, so callers use top8s and wins.
 */
export async function archetypeShare(db: SupabaseClient, game: string, q: ShareQuery = {}): Promise<ShareRow[]> {
  const { data, error } = await db.rpc("archetype_share", {
    p_game: game, p_since: q.since ?? null, p_until: q.until ?? null, p_format: q.format ?? null, p_tiers: q.tiers?.length ? q.tiers : null,
  });
  if (!error) return ((data ?? []) as ShareRow[]).map((r) => ({ ...r, results: Number(r.results), top8s: Number(r.top8s), wins: Number(r.wins), decks: Number(r.decks) }));
  if (!isMissing(error)) fail("archetype_share", error);

  const by = new Map<string, ShareRow>();
  for (let off = 0; ; off += 1000) {
    let x = db.from("results").select("placement, archetype_id, events!inner(game_id, format, tier, start_date, deleted_at)")
      .is("deleted_at", null).lte("placement", 8).eq("game_id", game).is("events.deleted_at", null);
    if (q.since) x = x.gte("events.start_date", q.since);
    if (q.until) x = x.lt("events.start_date", q.until);
    if (q.format) x = x.eq("events.format", q.format);
    if (q.tiers?.length) x = x.in("events.tier", q.tiers);
    const { data: rows, error: e } = await x.range(off, off + 999);
    if (e) fail("archetype_share fallback", e);
    for (const r of (rows ?? []) as any[]) {
      const format = r.events?.format ?? "";
      const k = `${format}|${r.archetype_id}`;
      const t = by.get(k) ?? { format, archetype_id: r.archetype_id, results: 0, top8s: 0, wins: 0, decks: 0 };
      t.results++; t.top8s++; if (r.placement === 1) t.wins++;
      by.set(k, t);
    }
    if (!rows || rows.length < 1000) break;
  }
  return [...by.values()];
}

export const cachedArchetypeShare = unstable_cache((game: string, q: ShareQuery) => archetypeShare(supabasePublic(), game, q),
  ["archetype-share"], { revalidate: 3600 });

/** Top 8s and wins summed over rows, optionally for one archetype. */
export function tally(rows: ShareRow[], archetypeId?: string | null) {
  let top8s = 0, wins = 0;
  for (const r of rows) if (archetypeId === undefined || r.archetype_id === archetypeId) { top8s += r.top8s; wins += r.wins; }
  return { top8s, wins };
}

// ---------------------------------------------------------------------------------------------
export type RecordBoard = "major_wins" | "major_tops" | "winnings" | "wins" | "events" | "archetypes";

/** Records boards from the player summaries, or null if they aren't there yet. */
export async function gameRecords(db: SupabaseClient, game: string, major: string[], n: number) {
  const { data, error } = await db.rpc("game_records", { p_game: game, p_major: major, p_n: n });
  if (error) { if (isMissing(error)) return null; fail("game_records", error); }
  const out = new Map<RecordBoard, { player_id: string; value: number }[]>();
  for (const r of (data ?? []) as { board: RecordBoard; player_id: string; value: number }[]) {
    const list = out.get(r.board) ?? [];
    list.push({ player_id: r.player_id, value: Number(r.value) });
    out.set(r.board, list);
  }
  for (const list of out.values()) list.sort((a, b) => b.value - a.value);
  return out;
}

// ---------------------------------------------------------------------------------------------
type Winner = { placement: number; players: any; archetypes: any; events: any };

/**
 * Latest winners at the given tiers, newest first. Reads events first (indexed by game and date) and
 * the placement 1 result of each, instead of sorting every winning result by an embedded event date.
 */
export async function latestWinners(db: SupabaseClient, games: string[], tiers: string[], opts: { until?: string; limit: number; art?: boolean }): Promise<Winner[]> {
  if (!games.length) return [];
  const arch = opts.art ? "archetypes(slug, name, cards(printings))" : "archetypes(slug, name)";
  let q = db.from("events")
    .select(`slug, name, start_date, game_id, tier, player_count, tiers(label), results!inner(placement, players(slug, name, country), ${arch})`)
    .is("deleted_at", null).in("tier", tiers)
    .eq("results.placement", 1).is("results.deleted_at", null);
  // eq for one game and a plain DESC order: the planner walks events_upcoming backwards and stops at the limit
  q = games.length === 1 ? q.eq("game_id", games[0]) : q.in("game_id", games);
  if (opts.until) q = q.lte("start_date", opts.until);
  const { data, error } = await q.order("start_date", { ascending: false }).limit(opts.limit);
  if (error) fail("latest winners", error);
  return ((data ?? []) as any[]).map(({ results, ...e }) => {
    const r = (results ?? [])[0] ?? {};
    return { placement: 1, players: r.players ?? null, archetypes: r.archetypes ?? null, events: e };
  });
}
