// Endstep Wrapped: one player's season in numbers. Shared by the page and the share image.
import type { SupabaseClient } from "@supabase/supabase-js";
import { prizeFor } from "@/lib/prize";
import { matchesFor, record, side, type Match } from "@/lib/h2h";
import { gameConfig } from "@/lib/games";
import { must } from "@/lib/must";

export const FIRST_YEAR = 2019;
export const thisYear = () => new Date().getFullYear();
export const validYear = (y: string) => /^\d{4}$/.test(y) && Number(y) >= FIRST_YEAR && Number(y) <= thisYear();

type Opp = { slug: string; name: string; w: number; l: number; d: number };

// Stage names counted back from the final.
const STAGES = ["final", "semifinal", "quarterfinal", "top 16", "top 32", "top 64"];
const lastStage = (p: number) => (p <= 2 ? 0 : p <= 4 ? 1 : p <= 8 ? 2 : p <= 16 ? 3 : p <= 32 ? 4 : 5);

export async function wrappedFor(supabase: SupabaseClient, slug: string, year: number) {
  const { data: p } = await must(supabase.from("players").select("id, slug, name, country").eq("slug", slug).is("deleted_at", null).maybeSingle(), "player");
  if (!p) return null;

  const from = `${year}-01-01`, to = `${year}-12-31`;
  const { data: rows } = await must(supabase
    .from("results")
    .select("id, placement, placement_label, prize_usd, archetypes(id, slug, name, game_id, cards(printings)), events!inner(id, slug, name, start_date, tier, game_id, city, country, deleted_at, prize_payouts, player_count, tiers(label))")
    .eq("player_id", p.id)
    .is("deleted_at", null)
    .is("events.deleted_at", null)
    .gte("events.start_date", from)
    .lte("events.start_date", to), "wrapped results");
  const results: any[] = (rows ?? []).sort((a: any, b: any) => (a.events.start_date ?? "").localeCompare(b.events.start_date ?? ""));

  const wins = results.filter((r) => r.placement === 1);
  const tops = results.filter((r) => r.placement != null && r.placement <= 8);
  const winnings = results.reduce((s, r) => s + prizeFor(r.prize_usd, r.placement, r.events.prize_payouts), 0);
  // best place, bigger field breaks ties
  const best = results.filter((r) => r.placement != null)
    .sort((a, b) => a.placement - b.placement || (b.events.player_count ?? 0) - (a.events.player_count ?? 0))[0] ?? null;

  const heroMap = new Map<string, { hero: any; n: number }>();
  for (const r of results) {
    if (!r.archetypes) continue;
    const h = heroMap.get(r.archetypes.id) ?? { hero: r.archetypes, n: 0 };
    h.n++;
    heroMap.set(r.archetypes.id, h);
  }
  const main = [...heroMap.values()].sort((a, b) => b.n - a.n)[0] ?? null;
  const games = [...new Set(results.map((r) => r.events.game_id as string))];
  const unit = games.length === 1 ? gameConfig(games[0]).unit : "deck";

  const countries = [...new Set(results.map((r) => r.events.country as string | null).filter((c): c is string => !!c))];

  // matches that year
  const matches = (await matchesFor(supabase, p.id)).filter((m) => m.events.start_date?.startsWith(String(year)));
  const sides = matches.map((m) => ({ m, ...side(m, p.id) }));
  const rec = record(sides);

  const opps = new Map<string, Opp>();
  for (const s of sides) {
    if (!s.oppId || !s.opp) continue;
    const o = opps.get(s.oppId) ?? { slug: s.opp.slug, name: s.opp.name, w: 0, l: 0, d: 0 };
    if (s.outcome === "W") o.w++; else if (s.outcome === "L") o.l++; else o.d++;
    opps.set(s.oppId, o);
  }
  const n = (o: Opp) => o.w + o.l + o.d;
  const oppList = [...opps.values()];
  const mostFaced = oppList.filter((o) => n(o) > 1).sort((a, b) => n(b) - n(a) || b.w - a.w)[0] ?? null;
  // worst record against, at least 2 meetings and more losses than wins
  const nemesis = oppList.filter((o) => n(o) >= 2 && o.l > o.w)
    .sort((a, b) => (b.l - b.w) - (a.l - a.w) || b.l - a.l)[0] ?? null;

  // biggest win: the deepest top cut match won
  const placeAt = new Map(results.map((r) => [r.events.slug as string, r.placement as number | null]));
  const fieldAt = new Map(results.map((r) => [r.events.slug as string, (r.events.player_count ?? 0) as number]));
  let biggest: { m: Match; opp: { slug: string; name: string } | null; stage: string; depth: number; field: number } | null = null;
  const byEvent = new Map<string, typeof sides>();
  for (const s of sides) if (s.m.stage === "top_cut") byEvent.set(s.m.events.slug, [...(byEvent.get(s.m.events.slug) ?? []), s]);
  for (const [ev, ms] of byEvent) {
    const place = placeAt.get(ev);
    const sorted = [...ms].sort((a, b) => (b.m.round ?? 0) - (a.m.round ?? 0)); // last match first
    sorted.forEach((s, j) => {
      if (s.outcome !== "W") return;
      const depth = place != null ? lastStage(place) + j : 9;
      const field = fieldAt.get(ev) ?? 0; // same stage: the bigger event wins
      if (!biggest || depth < biggest.depth || (depth === biggest.depth && field > biggest.field)) biggest = { m: s.m, opp: s.opp, stage: STAGES[depth] ?? "top cut", depth, field };
    });
  }

  return {
    player: p as { id: string; slug: string; name: string; country: string | null },
    year,
    results,
    events: results.length,
    wins: wins.length,
    tops: tops.length,
    winnings,
    best,
    main: main ? { name: main.hero.name as string, slug: main.hero.slug as string, game: main.hero.game_id as string, printings: main.hero.cards?.printings, n: main.n } : null,
    unit,
    countries,
    record: rec,
    matchCount: matches.length,
    mostFaced,
    nemesis,
    biggest: biggest as { m: Match; opp: { slug: string; name: string } | null; stage: string; depth: number; field: number } | null,
  };
}

export type Wrapped = NonNullable<Awaited<ReturnType<typeof wrappedFor>>>;

/** Players with the most top 8s in a year. */
export async function topOfYear(supabase: SupabaseClient, year: number, n = 10) {
  const rows: any[] = [];
  for (let page = 0; page < 10; page++) {
    const { data } = await must(supabase
      .from("results")
      .select("placement, players!inner(slug, name, country, deleted_at), events!inner(start_date, deleted_at)")
      .is("deleted_at", null).is("events.deleted_at", null).is("players.deleted_at", null)
      .lte("placement", 8)
      .gte("events.start_date", `${year}-01-01`).lte("events.start_date", `${year}-12-31`)
      .range(page * 1000, page * 1000 + 999), "wrapped field");
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < 1000) break;
  }
  const by = new Map<string, { slug: string; name: string; country: string | null; tops: number; wins: number }>();
  for (const r of rows) {
    const p = r.players;
    const e = by.get(p.slug) ?? { slug: p.slug, name: p.name, country: p.country, tops: 0, wins: 0 };
    e.tops++;
    if (r.placement === 1) e.wins++;
    by.set(p.slug, e);
  }
  return [...by.values()].sort((a, b) => b.tops - a.tops || b.wins - a.wins || a.name.localeCompare(b.name)).slice(0, n);
}
