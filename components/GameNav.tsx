"use client";
import Link from "@/components/Link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useUser, isStaffRole } from "@/components/useUser";
import { gameConfig } from "@/lib/games";

export type NavGame = { id: string; name: string; archetype_label: string; is_active: boolean };

const SHORT: Record<string, string> = { fab: "Flesh and Blood", ptcg: "Pokémon", mtg: "Magic" };
const plural = (label: string) => (label === "Hero" ? "Heroes" : label === "Leader" ? "Leaders" : label === "Deck" ? "Archetypes" : `${label}s`);

// Game switcher plus the per-game nav. The current game comes from the URL. Pages that cover
// every game (home, calendar, news, search) say "All games" and link to each game; pages that
// belong to no one game (players, teams) keep the game you were last browsing.
const ALL = new Set(["", "events", "news", "search", "about"]);
const LAST = "endstep-last-game";
export default function GameNav({ games }: { games: NavGame[] }) {
  const path = usePathname();
  const staff = isStaffRole(useUser().role);
  const [seg, sub] = path.split("/").slice(1);
  // /news/fab is Flesh and Blood news; /news alone is every game
  const fromPath = games.find((g) => g.id === seg) ?? (seg === "news" ? games.find((g) => g.id === sub) : undefined);
  const all = !fromPath && ALL.has(seg ?? "");
  const [last, setLast] = useState<string | null>(null);
  useEffect(() => {
    try {
      if (fromPath?.is_active) localStorage.setItem(LAST, fromPath.id);
      else setLast(localStorage.getItem(LAST));
    } catch {}
  }, [fromPath]);
  const current = fromPath ?? games.find((g) => g.id === last && g.is_active) ?? games.find((g) => g.is_active) ?? games[0];
  const g = current?.id ?? "fab";
  // main row: the six things people come for; everything else is grouped under More
  const links: [string, string][] = [
    [`/${g}/events`, "Events"], [`/${g}/meta`, "Meta"], [`/${g}/decks`, "Decks"],
    [`/${g}/archetypes`, plural(current?.archetype_label ?? "Hero")], [`/${g}/players`, "Players"],
    // ratings and matchups need round-by-round matches (FaB has them; Pokémon doesn't yet)
    ...(gameConfig(g).matches ? ([[`/${g}/ratings`, "Ratings"]] as [string, string][]) : []),
  ];
  const groups: [string, [string, string][]][] = [
    ["Stats", [...(gameConfig(g).matches ? ([[`/${g}/matchups`, "Matchups"]] as [string, string][]) : []), [`/${g}/records`, "Records"], [`/${g}/champions`, "Champions"], ...(g === "fab" ? ([[`/${g}/2026`, "2026 season"], [`/${g}/2026/top-20`, "Top 20 of 2026"]] as [string, string][]) : []), [`/${g}/facts`, "Facts"]]],
    ["Browse", [[`/${g}/cards`, "Cards"], [`/${g}/sets`, "Sets"], ["/teams", "Teams"], ["/events", "Calendar"]]],
    ["Follow", [[`/${g}/watch`, "Watch"], [`/news/${g}`, "News"]]],
    ...(gameConfig(g).daily ? ([["Play", [[`/${g}/daily`, "Daily"]]]] as [string, [string, string][]][]) : []),
    ...(staff ? ([["Staff", [["/moderation", "Review queue"], ["/stats", "Site stats"]]]] as [string, [string, string][]][]) : []),
  ];

  const live = games.filter((x) => x.is_active);
  if (all) return (
    <>
      <details className="game-switch">
        <summary aria-label="Switch game">All games</summary>
        <ul>
          {live.map((x) => (
            <li key={x.id}>
              <Link href={`/${x.id}`} onClick={(e) => (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open")}>{x.name}</Link>
            </li>
          ))}
        </ul>
      </details>
      <nav className="main-nav">
        {live.map((x) => <Link key={x.id} href={`/${x.id}`}>{SHORT[x.id] ?? x.name}</Link>)}
        <Link href="/events" className={seg === "events" ? "on" : undefined}>Calendar</Link>
        <Link href="/news" className={seg === "news" ? "on" : undefined}>News</Link>
        <Link href="/teams">Teams</Link>
      </nav>
    </>
  );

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
          <div className="nav-more-panel" onClick={(e) => (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open")}>
            {groups.map(([title, items]) => (
              <div key={title} className="nav-group">
                <span className="nav-group-title">{title}</span>
                <ul>{items.map(([href, label]) => <li key={href}><Link href={href} className={path === href ? "on" : undefined}>{label}</Link></li>)}</ul>
              </div>
            ))}
          </div>
        </details>
      </nav>
    </>
  );
}
