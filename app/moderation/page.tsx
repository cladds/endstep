import { revalidatePath } from "next/cache";
import { notFound } from "next/navigation";
import { isStaff } from "@/lib/staff";
import { supabaseServer } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata = { title: "Review queue", robots: { index: false } };

async function review(id: number, status: "approved" | "rejected") {
  "use server";
  if (!(await isStaff())) throw new Error("Only moderators can review edits.");
  const supabase = await supabaseServer();
  const { error } = await supabase.from("revisions").update({ status }).eq("id", id);
  if (error) throw new Error(error.message);
  revalidatePath("/moderation");
}

export default async function Moderation() {
  if (!(await isStaff())) notFound();
  const supabase = await supabaseServer();
  const { data: pending } = await supabase
    .from("revisions")
    .select("id, entity_kind, entity_id, data, summary, source_url, created_at, profiles!revisions_author_id_fkey(username)")
    .eq("status", "pending")
    .order("created_at")
    .limit(50);

  return (
    <>
      <h1>Review queue</h1>
      <p className="meta">Edits from editors with fewer than 10 accepted edits wait here until a moderator approves or rejects them.</p>
      {pending?.map((r: any) => (
        <section className="panel" key={r.id}>
          <p>
            <span className="tag">{r.entity_kind}</span> {r.summary ?? "(no summary)"}{" "}
            <span className="meta">by {r.profiles?.username}</span>
          </p>
          {r.source_url && <p className="meta">Source: <a href={r.source_url} target="_blank" rel="noopener nofollow">{r.source_url}</a></p>}
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{JSON.stringify(r.data, null, 2)}</pre>
          <form style={{ display: "flex", gap: 8 }}>
            <button formAction={review.bind(null, r.id, "approved")}>Approve</button>
            <button className="secondary" formAction={review.bind(null, r.id, "rejected")}>Reject</button>
          </form>
        </section>
      ))}
      {!pending?.length && <p className="meta">Nothing waiting.</p>}
    </>
  );
}
