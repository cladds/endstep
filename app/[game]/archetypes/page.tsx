import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Archetypes({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase
    .from("archetypes")
    .select("slug, name, status")
    .eq("game_id", game)
    .is("deleted_at", null)
    .order("name");

  return (
    <>
      <h1>Heroes</h1>
      <p><Link href="/edit/archetype/new">Add hero</Link></p>
      <ul>
        {data?.map((a) => (
          <li key={a.slug}>
            <Link href={`/${game}/archetypes/${a.slug}`}>{a.name}</Link> {a.status && <span className="tag">{a.status}</span>}
          </li>
        ))}
      </ul>
    </>
  );
}
