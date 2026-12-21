import Link from "next/link";
import { notFound } from "next/navigation";
import GameHub from "@/components/GameHub";
import { supabasePublic } from "@/lib/supabase/public";

export const revalidate = 600;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = supabasePublic();
  const { data } = await supabase.from("games").select("name").eq("id", game).maybeSingle();
  if (!data) return {};
  if (game === "fab") return {
    title: { absolute: "Flesh and Blood tournament results, decklists, meta and player earnings | Endstep" },
    description: "Every Flesh and Blood Calling, Battle Hardened, Pro Tour, Nationals and World Championship: winners, top 8 decklists, hero meta, player earnings and coverage.",
    alternates: { canonical: "/fab" },
  };
  return { title: `${data.name} tournament results, decklists and meta`, description: `${data.name} tournament standings, decklists, deck meta and player records, each linked to its source.`, alternates: { canonical: `/${game}` } };
}

// Game landing: the hub for games with events, a holding page for the rest.
export default async function GameHome({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = supabasePublic();
  const { data: g } = await supabase.from("games").select("id, name, is_active, archetype_label").eq("id", game).maybeSingle();
  if (!g) notFound();
  const { count } = await supabase.from("events").select("*", { count: "exact", head: true }).eq("game_id", g.id).is("deleted_at", null);
  if (count) return <GameHub game={g.id} name={g.name} label={g.archetype_label ?? "Deck"} />;

  return (
    <section style={{ maxWidth: 720 }}>
      <p className="kicker">Coming soon</p>
      <h1>{g.name}</h1>
      <p>Not on Endstep yet.</p>
      <p><Link href="/" className="btn">All games</Link></p>
    </section>
  );
}
