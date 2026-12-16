import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import { cardImage } from "@/lib/cards";

export const dynamic = "force-dynamic";
export const metadata = { title: "Heroes", description: "Every Flesh and Blood hero with competitive results, top 8s and decklists." };

export default async function Archetypes({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("archetypes")
    .select("slug, name, attributes, cards(printings)")
    .eq("game_id", game)
    .is("deleted_at", null)
    .order("name");

  return (
    <>
      <h1>Heroes</h1>
      <p><Link href="/edit/archetype/new">Add hero</Link></p>
      <div className="hero-gallery">
        {data?.map((a: any) => (
          <Link key={a.slug} href={`/${game}/archetypes/${a.slug}`} className="hero-card">
            {cardImage(a.cards?.printings) && <img src={cardImage(a.cards.printings)!} alt="" loading="lazy" />}
            <span>{a.name}</span>
            <span className="meta">{[...(a.attributes?.talent ?? []), ...(a.attributes?.class ?? [])].join(" ")}{a.attributes?.is_young ? " · Young" : ""}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
