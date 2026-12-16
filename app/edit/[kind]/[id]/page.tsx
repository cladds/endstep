import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { EDITABLE, TABLE, type EntityKind } from "@/lib/types";
import { submitRevision } from "./actions";

export const dynamic = "force-dynamic";

type Params = Promise<{ kind: string; id: string }>;
type Search = Promise<{ saved?: string; event?: string }>;

export default async function Edit({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { kind, id } = await params;
  const { saved, event } = await searchParams;
  const fields = EDITABLE[kind as EntityKind];
  if (!fields) notFound();

  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  let row: Record<string, any> = { game_id: "fab" };
  if (event) row.event_id = event;
  if (id !== "new") {
    const { data } = await supabase.from(TABLE[kind as EntityKind]).select("*").eq("id", id).maybeSingle();
    if (data) row = data;
  }

  const { data: history } = id === "new" ? { data: [] } : await supabase
    .from("revisions")
    .select("id, summary, status, created_at, profiles!revisions_author_id_fkey(username)")
    .eq("entity_id", id)
    .order("created_at", { ascending: false })
    .limit(20);

  const action = submitRevision.bind(null, kind as EntityKind, id);

  return (
    <div className="grid">
      <form action={action} className="panel">
        <h1>{id === "new" ? `New ${kind}` : `Edit ${kind}`}</h1>
        {saved && <p className="tag">Saved. Trusted editors go live straight away, others wait for review.</p>}
        {fields.map((f) => (
          <div key={f}>
            <label htmlFor={f}>{f.replace(/_/g, " ")}</label>
            {f === "body_md" ? (
              <textarea id={f} name={f} rows={12} defaultValue={row[f] ?? ""} />
            ) : (
              <input id={f} name={f} defaultValue={row[f] ?? ""} />
            )}
          </div>
        ))}
        <label htmlFor="source_url">Source URL (required for results)</label>
        <input id="source_url" name="source_url" type="url" />
        <label htmlFor="summary">Edit summary</label>
        <input id="summary" name="summary" />
        {id !== "new" && (
          <label><input type="checkbox" name="delete" style={{ width: "auto" }} /> Delete this page</label>
        )}
        <p><button type="submit">Save</button></p>
      </form>
      <aside className="panel">
        <h3>History</h3>
        <ul>
          {history?.map((h: any) => (
            <li key={h.id}>
              <span className="tag">{h.status}</span> {h.summary ?? "(no summary)"}{" "}
              <span className="meta">by {h.profiles?.username} {new Date(h.created_at).toLocaleDateString("en-GB")}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
