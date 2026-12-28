import { cache } from "react";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import GameHub from "@/components/GameHub";
import { supabasePublic } from "@/lib/supabase/public";
import { gameStats, safe } from "@/lib/summary";
import { must } from "@/lib/must";

export const revalidate = 3600; // 1 hour
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

// metadata and page share one lookup per render
const loadGame = cache(async (game: string) =>
  (await must(supabasePublic().from("games").select("id, name, is_active, archetype_label").eq("id", game).maybeSingle(), "game")).data);

export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const data = await loadGame(game);
  if (!data) return {};
  if (game === "fab") return {
    title: { absolute: "Flesh and Blood tournament results, decklists, meta and player earnings | Endstep" },
    description: "Flesh and Blood Callings, Battle Hardened, Pro Tours, Nationals and World Championships: winners, top 8 decklists, hero meta, player earnings and coverage.",
    alternates: { canonical: "/fab" },
  };
  return { title: `${data.name} tournament results, decklists and meta`, description: `${data.name} tournament standings, decklists, deck meta and player records, each linked to its source.`, alternates: { canonical: `/${game}` } };
}

// Game landing: the hub for games with events, a holding page for the rest.
export default async function GameHome({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const g = await loadGame(game);
  if (!g) notFound();
  // precomputed (game_stats); null if that read failed, then the hub shows without numbers
  const stats = await safe(() => gameStats(supabasePublic(), g.id), null, "game stats");
  if (!stats || stats.events) return <GameHub game={g.id} name={g.name} label={g.archetype_label ?? "Deck"} summary={stats} />;

  return (
    <section style={{ maxWidth: 720 }}>
      <p className="kicker">Coming soon</p>
      <h1>{g.name}</h1>
      <p>Not on Endstep yet.</p>
      <p><Link href="/" className="btn">All games</Link></p>
    </section>
  );
}
