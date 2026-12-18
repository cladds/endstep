import { gameConfig } from "@/lib/games";

// Achievement badges worked out from a player's results. Nothing is granted by hand.
export type Badge = { id: string; label: string; count?: number; tone: "gold" | "silver" | "plain" };

type R = { placement: number | null; events: { tier: string; game_id: string; start_date: string | null; tiers?: { label: string } | null } };

export function badgesFor(results: R[], winnings: number): Badge[] {
  const out: Badge[] = [];
  const byGame = new Map<string, R[]>();
  for (const r of results) byGame.set(r.events.game_id, [...(byGame.get(r.events.game_id) ?? []), r]);

  for (const [game, rs] of byGame) {
    const cfg = gameConfig(game);
    for (const c of cfg.champions) {
      const n = rs.filter((r) => r.placement === 1 && r.events.tier === c.tier).length;
      if (n) out.push({ id: `${game}-${c.tier}-win`, label: c.label.replace(/s$/, "").replace(/Champions$/, "Champion"), count: n, tone: "gold" });
    }
    const topTiers = new Set(cfg.top.tiers);
    const majorTops = rs.filter((r) => r.placement != null && r.placement > 1 && r.placement <= 8 && topTiers.has(r.events.tier)).length;
    if (majorTops) out.push({ id: `${game}-major-top8`, label: `${cfg.name} major top 8`, count: majorTops, tone: "silver" });
    if (rs.some((r) => r.events.tier === "world_championship")) out.push({ id: `${game}-worlds`, label: `${cfg.name} Worlds competitor`, tone: "plain" });
  }

  const tops = results.filter((r) => r.placement != null && r.placement <= 8).length;
  if (tops && !out.some((b) => b.tone !== "plain")) out.push({ id: "first-top8", label: "Top 8 finisher", count: tops, tone: "plain" });

  for (const [amount, label] of [[100000, "$100k+ career winnings"], [50000, "$50k+ career winnings"], [10000, "$10k+ career winnings"]] as const) {
    if (winnings >= amount) { out.push({ id: `winnings-${amount}`, label, tone: "silver" }); break; }
  }

  const perYear = new Map<string, number>();
  for (const r of results) {
    const y = r.events.start_date?.slice(0, 4);
    if (y) perYear.set(y, (perYear.get(y) ?? 0) + 1);
  }
  const busy = [...perYear.values()].filter((n) => n >= 10).length;
  if (busy) out.push({ id: "grinder", label: "10+ events in a season", count: busy, tone: "plain" });

  const order = { gold: 0, silver: 1, plain: 2 };
  return out.sort((a, b) => order[a.tone] - order[b.tone]);
}
