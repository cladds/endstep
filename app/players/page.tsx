import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export default async function Players({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams;
  const supabase = await supabaseServer();
  let query = supabase.from("players").select("slug, name, country").is("deleted_at", null).order("name").limit(200);
  if (q) query = query.ilike("name", `%${q}%`);
  const { data } = await query;

  return (
    <>
      <h1>Players</h1>
      <form><input name="q" defaultValue={q} placeholder="Search players" /></form>
      <p><Link href="/edit/player/new">Add player</Link></p>
      <ul>
        {data?.map((p) => (
          <li key={p.slug}><Link href={`/players/${p.slug}`}>{p.name}</Link> <span className="meta">{p.country}</span></li>
        ))}
      </ul>
    </>
  );
}
