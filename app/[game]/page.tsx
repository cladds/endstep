import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = await supabaseServer();
  const { data } = await supabase.from("games").select("name").eq("id", game).maybeSingle();
  return data ? { title: `${data.name} results and decklists`, description: `${data.name} tournament results, decklists, player records and meta on Endstep.` } : {};
}

// Game landing. Flesh and Blood lives on the homepage; inactive games get a holding page.
export default async function GameHome({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = await supabaseServer();
  const { data: g } = await supabase.from("games").select("id, name, is_active").eq("id", game).maybeSingle();
  if (!g) notFound();
  if (g.id === "fab") redirect("/");
  if (g.is_active) redirect(`/${g.id}/events`);

  return (
    <section style={{ maxWidth: 720 }}>
      <p className="kicker">Coming soon</p>
      <h1>{g.name}</h1>
      <p>We are building {g.name} into Endstep: tournament results, full standings, decklists with buy links, player records across every game they play, and a meta built from real event matches.</p>
      <p className="meta">Want to help? Results can be added by anyone signed in, and corrections are always welcome.</p>
      <p><Link href="/" className="btn">See Flesh and Blood</Link></p>
    </section>
  );
}
