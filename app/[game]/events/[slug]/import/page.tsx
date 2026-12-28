import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import ImportForm from "./ImportForm";
import { commitImport, previewImport } from "./actions";
import { gameConfig, cap } from "@/lib/games";
import { must } from "@/lib/must";

export const dynamic = "force-dynamic";
export const metadata = { title: "Import results" };

type Params = Promise<{ game: string; slug: string }>;

export default async function ImportPage({ params }: { params: Params }) {
  const { game, slug } = await params;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: event } = await must(supabase
    .from("events").select("id, name").eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle(), "event");
  if (!event) notFound();

  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  const trusted = me && me.role !== "user";

  return (
    <>
      <p><Link href={`/${game}/events/${slug}`}>&larr; {event.name}</Link></p>
      <h1>Import results</h1>
      {trusted ? (
        <ImportForm preview={previewImport.bind(null, event.id)} commit={commitImport.bind(null, event.id)} unit={cap(gameConfig(game).unit)} />
      ) : (
        <p className="meta">
          You can paste a whole top cut once you have 10 accepted edits. Until then,
          add results one at a time with <Link href={`/edit/result/new?event=${event.id}`}>Add result</Link>.
        </p>
      )}
    </>
  );
}
