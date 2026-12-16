import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { EDITABLE, TABLE, type EntityKind } from "@/lib/types";
import { submitRevision } from "./actions";
import SearchPicker, { type PickerSource } from "@/components/SearchPicker";

// id fields that get a search picker instead of a raw uuid box
const PICKERS: Record<string, PickerSource> = { event_id: "events", player_id: "players", archetype_id: "archetypes" };

const LABELS: Record<string, string> = {
  game_id: "Game", slug: "Page address (lowercase-with-dashes)", name: "Name", real_name: "Real name",
  country: "Country (2-letter code, e.g. GB)", body_md: "Page text (Markdown)", tier: "Tier", format: "Format",
  season: "Season (year)", start_date: "Start date (YYYY-MM-DD)", end_date: "End date (YYYY-MM-DD)",
  city: "City", venue: "Venue", organiser: "Organiser", player_count: "Number of players",
  event_id: "Event", player_id: "Player", archetype_id: "Hero", placement: "Final place (number)",
  placement_label: "Place label, if not a number (e.g. Top 8)", wins: "Wins", losses: "Losses", draws: "Draws",
  decklist_url: "Decklist link", title: "Title", category: "Category", entity_kind: "Attached to (type)",
  entity_id: "Attached to (id)", kind: "Link type", url: "Link", label: "Link text",
};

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

  // labels for picker fields that already hold an id
  const initial: Record<string, { id: string; name: string } | null> = {};
  await Promise.all(Object.entries(PICKERS).filter(([f]) => fields.includes(f) && row[f]).map(async ([f, table]) => {
    const { data } = await supabase.from(table).select("id, name").eq("id", row[f]).maybeSingle();
    initial[f] = data;
  }));

  // lookups for dropdowns
  const gameId = (row.game_id as string) ?? "fab";
  const [{ data: games }, { data: tiers }, { data: formats }] = await Promise.all([
    supabase.from("games").select("id, name").eq("is_active", true).order("name"),
    supabase.from("tiers").select("id, label").eq("game_id", gameId).order("sort"),
    supabase.from("formats").select("id, label").eq("game_id", gameId).order("label"),
  ]);
  const SELECTS: Record<string, { id: string; label: string }[]> = {
    game_id: (games ?? []).map((g) => ({ id: g.id, label: g.name })),
    tier: tiers ?? [],
    format: formats ?? [],
  };

  const action = submitRevision.bind(null, kind as EntityKind, id);

  return (
    <div className="grid">
      <form action={action} className="panel">
        <h1>{id === "new" ? `New ${kind}` : `Edit ${kind}`}</h1>
        {saved && <p className="tag">Saved. With 10 accepted edits it's live now. Otherwise a moderator will check it first.</p>}
        {fields.map((f) => (
          <div key={f}>
            <label htmlFor={f}>{LABELS[f] ?? f.replace(/_/g, " ")}</label>
            {f === "body_md" ? (
              <textarea id={f} name={f} rows={12} defaultValue={row[f] ?? ""} />
            ) : PICKERS[f] ? (
              <SearchPicker name={f} source={PICKERS[f]} gameId={gameId} initial={initial[f]} />
            ) : SELECTS[f] && (kind === "event" || f === "game_id") ? (
              <select id={f} name={f} defaultValue={row[f] ?? ""}>
                {f !== "game_id" && <option value="">-</option>}
                {SELECTS[f].map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            ) : (
              <input id={f} name={f} defaultValue={row[f] ?? ""} />
            )}
          </div>
        ))}
        <label htmlFor="source_url">Source link (required for results)</label>
        <input id="source_url" name="source_url" type="url" />
        <label htmlFor="summary">What did you change?</label>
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
