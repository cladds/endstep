"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export type NavGame = { id: string; name: string; archetype_label: string; is_active: boolean };

const SHORT: Record<string, string> = { fab: "Flesh and Blood", ptcg: "Pokémon" };
const plural = (label: string) => (label === "Hero" ? "Heroes" : "Archetypes");

// Game switcher plus the per-game nav. The current game comes from the first URL segment;
// pages outside a game (home, players, teams) default to the first active game.
export default function GameNav({ games, staff }: { games: NavGame[]; staff: boolean }) {
  const path = usePathname();
  const seg = path.split("/")[1];
  const fromPath = games.find((g) => g.id === seg);
  const current = fromPath ?? games.find((g) => g.is_active) ?? games[0];
  const g = current?.id ?? "fab";

  return (
    <>
      <details className="game-switch">
        <summary aria-label="Switch game">{SHORT[g] ?? current?.name}</summary>
        <ul>
          {games.map((x) => (
            <li key={x.id}>
              <Link href={x.id === "fab" ? "/" : `/${x.id}`} className={x.id === g ? "on" : undefined}
                onClick={(e) => (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open")}>
                {x.name}{!x.is_active && <span className="soon">Coming soon</span>}
              </Link>
            </li>
          ))}
        </ul>
      </details>
      <nav>
        <Link href={`/${g}/events`}>Events</Link>
        <Link href={`/${g}/archetypes`}>{plural(current?.archetype_label ?? "Hero")}</Link>
        <Link href={`/${g}/decks`}>Decks</Link>
        <Link href={`/${g}/meta`}>Meta</Link>
        <Link href={`/${g}/champions`}>Champions</Link>
        <Link href={`/${g}/watch`}>Watch</Link>
        <Link href="/players">Players</Link>
        <Link href="/teams">Teams</Link>
        {staff && <Link href="/moderation">Review</Link>}
        {staff && <Link href="/stats">Stats</Link>}
      </nav>
    </>
  );
}
