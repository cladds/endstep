import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import UploadForm from "./UploadForm";
import { commitUpload, previewUpload } from "./actions";
import { must } from "@/lib/must";

export const dynamic = "force-dynamic";
export const metadata = { title: "Upload standings", robots: { index: false } };

type Params = Promise<{ game: string; slug: string }>;

// Full standings from a tournament software export (Bandai TCG+ CSV, or any spreadsheet with a
// column mapping), plus optional rounds. Works for every game; the deck column is matched against
// that game's archetypes (One Piece leaders by card id or "Green/Blue Luffy").
export default async function UploadPage({ params }: { params: Params }) {
  const { game, slug } = await params;
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: event }, { data: g }, { data: me }] = await Promise.all([
    must(supabase.from("events").select("id, name").eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle(), "event"),
    supabase.from("games").select("archetype_label").eq("id", game).maybeSingle(),
    supabase.from("profiles").select("role").eq("id", user.id).single(),
  ]);
  if (!event) notFound();
  const trusted = me && me.role !== "user";

  return (
    <>
      <p><Link href={`/${game}/events/${slug}`}>&larr; {event.name}</Link></p>
      <h1>Upload standings</h1>
      <p className="meta">
        Export the final standings from Bandai TCG+ (or your tournament software) as CSV and upload it here.
        You&apos;ll see a preview before anything is saved. Re-uploading the same event updates the rows instead of adding them twice.
      </p>
      {trusted ? (
        <UploadForm unit={(g?.archetype_label ?? "deck").toLowerCase()} preview={previewUpload.bind(null, event.id)} commit={commitUpload.bind(null, event.id)} />
      ) : (
        <p className="meta">
          You can upload standings once you have 10 accepted edits. Until then, add results one at a time
          with <Link href={`/edit/result/new?event=${event.id}`}>Add result</Link>, or send the file to a moderator.
        </p>
      )}
    </>
  );
}
