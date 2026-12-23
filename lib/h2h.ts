import type { SupabaseClient } from "@supabase/supabase-js";

// Head-to-head from round-by-round matches. Byes are left out.
export const MATCH_SELECT =
  "id, stage, round, player_a, player_b, winner, result, archetype_a, archetype_b, " +
  "pa:players!matches_player_a_fkey(slug, name, country), pb:players!matches_player_b_fkey(slug, name, country), " +
  "ha:archetypes!matches_archetype_a_fkey(slug, name), hb:archetypes!matches_archetype_b_fkey(slug, name), " +
  "events!inner(slug, name, game_id, start_date)";

export type Match = {
  id: string; stage: string; round: number | null; player_a: string; player_b: string | null; winner: string | null; result: string | null;
  pa: { slug: string; name: string; country: string | null } | null; pb: { slug: string; name: string; country: string | null } | null;
  ha: { slug: string; name: string } | null; hb: { slug: string; name: string } | null;
  events: { slug: string; name: string; game_id: string; start_date: string | null };
};

/** The match from one player's side. */
export function side(m: Match, me: string) {
  const mine = m.player_a === me;
  return {
    opp: mine ? m.pb : m.pa, oppId: mine ? m.player_b : m.player_a,
    hero: mine ? m.ha : m.hb, oppHero: mine ? m.hb : m.ha,
    outcome: m.winner === me ? "W" : m.winner ? "L" : "D",
  } as const;
}

export async function matchesFor(supabase: SupabaseClient, playerId: string, vs?: string): Promise<Match[]> {
  let q = supabase.from("matches").select(MATCH_SELECT).is("deleted_at", null).not("player_b", "is", null);
  q = vs
    ? q.or(`and(player_a.eq.${playerId},player_b.eq.${vs}),and(player_a.eq.${vs},player_b.eq.${playerId})`)
    : q.or(`player_a.eq.${playerId},player_b.eq.${playerId}`);
  // throw rather than return [], so a failed read never gets cached as "no matches"
  const { data, error } = await q.limit(3000);
  if (error) throw new Error(`matches: ${error.message}`);
  return ((data ?? []) as unknown as Match[]).sort((a, b) =>
    (b.events.start_date ?? "").localeCompare(a.events.start_date ?? "") || (b.round ?? 0) - (a.round ?? 0));
}

export type Rival = { id: string; slug: string; name: string; w: number; l: number; d: number; last: string };

/** Opponents met more than once, most meetings first. */
export function rivals(matches: Match[], me: string): Rival[] {
  const by = new Map<string, Rival>();
  for (const m of matches) {
    const s = side(m, me);
    if (!s.oppId || !s.opp) continue;
    const r = by.get(s.oppId) ?? { id: s.oppId, slug: s.opp.slug, name: s.opp.name, w: 0, l: 0, d: 0, last: m.events.start_date ?? "" };
    if (s.outcome === "W") r.w++; else if (s.outcome === "L") r.l++; else r.d++;
    by.set(s.oppId, r);
  }
  return [...by.values()].filter((r) => r.w + r.l + r.d > 1)
    .sort((a, b) => b.w + b.l + b.d - (a.w + a.l + a.d) || b.last.localeCompare(a.last));
}

export const record = (ms: { outcome: string }[]) => {
  const w = ms.filter((x) => x.outcome === "W").length, l = ms.filter((x) => x.outcome === "L").length, d = ms.length - w - l;
  return { w, l, d, text: `${w}-${l}${d ? `-${d}` : ""}`, pct: w + l ? Math.round((100 * w) / (w + l)) : null };
};
