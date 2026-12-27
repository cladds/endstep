// One season (calendar year) of a game's majors: the event roll, champions by tier, winning heroes,
// most top 8s and biggest fields. Pure, relative imports only, so lib/season.test.ts runs under plain node.
import { isMainEvent } from "./story.ts";

export type SeasonEvent = {
  id: string; slug: string; name: string; start_date: string; tier: string;
  city: string | null; country: string | null; player_count: number | null; format: string | null;
};
export type SeasonPlayer = { id: string; slug: string; name: string; country: string | null };
export type SeasonHero = { slug: string; name: string };
export type SeasonResult = { event_id: string; placement: number; player: SeasonPlayer | null; hero: SeasonHero | null };

const TIER_SHORT: Record<string, string> = {
  world_championship: "Worlds", pro_tour: "Pro Tour", nationals: "Nationals", national: "Nationals", calling: "Calling",
  battle_hardened: "Battle Hardened", showdown: "Showdown", international: "Internationals", regional: "Regionals",
  special_event: "Special Event", spotlight: "Spotlight Series", regional_championship: "Regional Championship", wcq: "WCQ", ycs: "YCS", ots: "OTS",
};
/** Short tier name for tables and the points list: "Worlds", "Nationals", "Battle Hardened". */
export const tierShort = (tier: string) => TIER_SHORT[tier] ?? tier.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

export type Tally<T> = { key: string; item: T; wins: number; tops: number };

export function summarizeSeason(events: SeasonEvent[], results: SeasonResult[], opts: { tiers: string[]; today: string }) {
  const main = events.filter((e) => isMainEvent(e.name) && opts.tiers.includes(e.tier))
    .sort((a, b) => a.start_date.localeCompare(b.start_date) || opts.tiers.indexOf(a.tier) - opts.tiers.indexOf(b.tier) || a.name.localeCompare(b.name));
  const ids = new Set(main.map((e) => e.id));
  const rs = results.filter((r) => ids.has(r.event_id));
  const winnerOf = new Map<string, SeasonResult>();
  for (const r of rs) if (r.placement === 1 && !winnerOf.has(r.event_id)) winnerOf.set(r.event_id, r);

  const played = main.filter((e) => e.start_date <= opts.today);
  const upcoming = main.filter((e) => e.start_date > opts.today);
  const roll = played.map((e) => ({ event: e, winner: winnerOf.get(e.id) ?? null }));

  const players = new Map<string, Tally<SeasonPlayer>>(), heroes = new Map<string, Tally<SeasonHero>>(), countries = new Map<string, Tally<string>>();
  const bump = <T,>(m: Map<string, Tally<T>>, key: string, item: T, win: boolean) => {
    const x = m.get(key) ?? { key, item, wins: 0, tops: 0 };
    x.tops++; if (win) x.wins++;
    m.set(key, x);
  };
  for (const r of rs) {
    if (r.placement > 8) continue;
    const win = r.placement === 1;
    if (r.player) bump(players, r.player.id, r.player, win);
    if (r.hero) bump(heroes, r.hero.slug, r.hero, win);
    if (r.player?.country && win) bump(countries, r.player.country, r.player.country, true);
  }
  const order = <T,>(m: Map<string, Tally<T>>, by: "wins" | "tops") => [...m.values()]
    .sort((a, b) => (by === "wins" ? b.wins - a.wins || b.tops - a.tops : b.tops - a.tops || b.wins - a.wins) || a.key.localeCompare(b.key));

  return {
    roll, upcoming,
    winners: roll.filter((x) => x.winner),
    byTier: (tier: string) => roll.filter((x) => x.event.tier === tier && x.winner),
    heroWins: order(heroes, "wins").filter((h) => h.wins > 0),
    heroTops: order(heroes, "tops"),
    mostTops: order(players, "tops"),
    countryWins: order(countries, "wins"),
    biggest: played.filter((e) => e.player_count).sort((a, b) => b.player_count! - a.player_count! || a.start_date.localeCompare(b.start_date)),
    attendance: played.reduce((s, e) => s + (e.player_count ?? 0), 0),
  };
}

/** Years with at least one major main event on or before today, newest first. */
export function seasonYearsFrom(rows: { name: string; start_date: string | null }[], today: string): number[] {
  const ys = new Set<number>();
  for (const r of rows) if (r.start_date && r.start_date <= today && isMainEvent(r.name)) ys.add(Number(r.start_date.slice(0, 4)));
  return [...ys].sort((a, b) => b - a);
}
