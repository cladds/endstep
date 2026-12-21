"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUser, isStaffRole } from "@/components/useUser";

export type NavGame = { id: string; name: string; archetype_label: string; is_active: boolean };

const SHORT: Record<string, string> = { fab: "Flesh and Blood", ptcg: "Pokémon", mtg: "Magic" };
const plural = (label: string) => (label === "Hero" ? "Heroes" : label === "Leader" ? "Leaders" : label === "Deck" ? "Archetypes" : `${label}s`);

// Game switcher plus the per-game nav. The current game comes from the first URL segment;
// pages outside a game (home, players, teams) default to the first active game.
export default function GameNav({ games }: { games: NavGame[] }) {
  const path = usePathname();
  const staff = isStaffRole(useUser().role);
  const seg = path.split("/")[1];
  const fromPath = games.find((g) => g.id === seg);
  const current = fromPath ?? games.find((g) => g.is_active) ?? games[0];
  const g = current?.id ?? "fab";
  // main row stays to six items so it fits on one line; the rest live under More
  const links: [string, string][] = [
    [`/${g}/events`, "Events"], [`/${g}/meta`, "Meta"], [`/${g}/decks`, "Decks"], [`/${g}/cards`, "Cards"],
    [`/${g}/archetypes`, plural(current?.archetype_label ?? "Hero")], ["/players", "Players"], [`/${g}/watch`, "Watch"],
  ];
  const more: [string, string][] = [
    [`/${g}/matchups`, "Matchups"], [`/${g}/champions`, "Champions"], [`/${g}/records`, "Records"], [`/${g}/ratings`, "Ratings"], [`/news/${g}`, "News"], ["/teams", "Teams"],
    ...(staff ? ([["/moderation", "Review queue"], ["/stats", "Site stats"]] as [string, string][]) : []),
  ];

  return (
    <>
      <details className="game-switch">
        <summary aria-label="Switch game">{SHORT[g] ?? current?.name}</summary>
        <ul>
          {/* games not launched yet stay off the list (hidden preview by URL) unless you're on one */}
          {games.filter((x) => x.is_active || x.id === g).map((x) => (
            <li key={x.id}>
              <Link href={`/${x.id}`} className={x.id === g ? "on" : undefined}
                onClick={(e) => (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open")}>
                {x.name}{!x.is_active && <span className="soon">Preview</span>}
              </Link>
            </li>
          ))}
        </ul>
      </details>
      <nav className="main-nav">
        {links.map(([href, label]) => (
          <Link key={href} href={href} className={path === href || path.startsWith(href + "/") ? "on" : undefined}>{label}</Link>
        ))}
        <details className="nav-more">
          <summary>More</summary>
          <ul onClick={(e) => (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open")}>
            {more.map(([href, label]) => <li key={href}><Link href={href}>{label}</Link></li>)}
          </ul>
        </details>
      </nav>
    </>
  );
}
