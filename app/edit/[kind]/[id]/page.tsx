import { notFound, redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { EDITABLE, TABLE, type EntityKind } from "@/lib/types";
import { submitRevision } from "./actions";
import { formatPayouts } from "@/lib/prize";
import SearchPicker, { type PickerSource } from "@/components/SearchPicker";
import { fmtDate } from "@/lib/format";
import { gameConfig, cap } from "@/lib/games";

// id fields that get a search picker instead of a raw uuid box
const PICKERS: Record<string, PickerSource> = { event_id: "events", player_id: "players", archetype_id: "archetypes", team_id: "teams" };

const DATES = new Set(["start_date", "end_date", "born_on", "founded_on", "disbanded_on", "joined_on", "left_on", "announced_on", "effective_on"]);

// fixed choices, value then label
const CHOICES: Record<string, [string, string][]> = {
  status: [["active", "Active"], ["inactive", "Inactive"], ["retired", "Retired"], ["deceased", "Deceased"]],
  role: [["player", "Player"], ["captain", "Captain"], ["coach", "Coach"], ["manager", "Manager"], ["content", "Content creator"], ["other", "Other"]],
  change: [["ban", "Ban"], ["unban", "Unban"], ["suspend", "Suspension"], ["release", "Set release"], ["rotation", "Rotation"]],
  kind: [["x", "X / Twitter"], ["twitch", "Twitch"], ["youtube", "YouTube"], ["instagram", "Instagram"], ["tiktok", "TikTok"], ["discord", "Discord"], ["website", "Website"], ["fabrary", "Fabrary"], ["talishar", "Talishar"], ["official", "Official coverage"], ["vod", "VOD"], ["fabtcgmeta", "fabtcgmeta"], ["other", "Other"]],
};

const LABELS: Record<string, string> = {
  game_id: "Game", slug: "Page address (lowercase-with-dashes)", name: "Name", real_name: "Real name",
  country: "Country (2-letter code, e.g. GB)", body_md: "Page text (Markdown)", tier: "Tier", format: "Format",
  season: "Season (year)", start_date: "Start date (YYYY-MM-DD)", end_date: "End date (YYYY-MM-DD)",
  city: "City", venue: "Venue", organiser: "Organiser", player_count: "Number of players",
  event_id: "Event", player_id: "Player", archetype_id: "Hero", placement: "Final place (number)",
  placement_label: "Place label, if not a number (e.g. Top 8)", wins: "Wins", losses: "Losses", draws: "Draws",
  decklist_url: "Decklist link", title: "Title", category: "Category", entity_kind: "Attached to (type)",
  entity_id: "Attached to (id)", kind: "Link type", url: "Link", label: "Link text",
  alternate_ids: "Other names or handles (comma separated)", born_on: "Born (YYYY-MM-DD)", status: "Status",
  photo_url: "Photo link (image URL)", short_name: "Short name or tag", logo_url: "Logo link (image URL)",
  prize_pool: "Prize pool (USD)", prize_payouts: "Payouts by place (e.g. 1:10000, 2:4000, 3-4:2500, 5-8:1250)",
  founded_on: "Founded", disbanded_on: "Disbanded", team_id: "Team", role: "Role", joined_on: "Joined", left_on: "Left",
  announced_on: "Announced", effective_on: "Takes effect",
  cards: "Cards, one per line: name or card id. A Flesh and Blood name with no pitch, e.g. Snatch, covers every pitch; Snatch (red) picks one.",
};
// format_change reuses some field names with other meanings
const CHANGE_LABELS: Record<string, string> = { kind: "Change", format: "Format (blank for every format)", url: "Announcement link", title: "Title, e.g. Banned and suspended update" };

export const dynamic = "force-dynamic";

type Params = Promise<{ kind: string; id: string }>;
type Search = Promise<Record<string, string | undefined>>;

export default async function Edit({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { kind, id } = await params;
  const sp = await searchParams;
  const { saved, event } = sp;
  const fields = EDITABLE[kind as EntityKind];
  if (!fields) notFound();

  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  let row: Record<string, any> = { game_id: "fab" };
  if (event) row.event_id = event;
  // prefill new pages from the query string, e.g. /edit/team_member/new?player_id=...
  for (const f of fields) if (sp[f] && id === "new") row[f] = sp[f];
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

  // format change cards are stored as ids; show names, with the pitch where a FaB card has one
  const PITCH = ["", " (red)", " (yellow)", " (blue)"];
  const ids: string[] = Array.isArray(row.cards) ? row.cards : [];
  const { data: named } = ids.length ? await supabase.from("cards").select("id, name, pitch").eq("game_id", gameId).in("id", ids) : { data: [] };
  const nameOf = new Map((named ?? []).map((c) => [c.id, `${c.name}${PITCH[c.pitch ?? 0] ?? ""}`]));
  const cardLines = ids.map((i) => nameOf.get(i) ?? i).join("\n");

  const action = submitRevision.bind(null, kind as EntityKind, id);

  return (
    <div className="grid">
      <form action={action} className="panel">
        <h1>{id === "new" ? `New ${kind}` : `Edit ${kind}`}</h1>
        {saved && <p className="tag">Saved. If you have 10 accepted edits it's live now. If not, a moderator checks it first.</p>}
        {fields.map((f) => (
          <div key={f}>
            <label htmlFor={f}>{f === "archetype_id" ? cap(gameConfig(gameId).unit) : (kind === "format_change" && CHANGE_LABELS[f]) || LABELS[f] || f.replace(/_/g, " ")}</label>
            {f === "body_md" ? (
              <textarea id={f} name={f} rows={12} defaultValue={row[f] ?? ""} />
            ) : f === "cards" ? (
              <textarea id={f} name={f} rows={6} defaultValue={cardLines} />
            ) : kind === "format_change" && f === "kind" ? (
              <select id={f} name={f} defaultValue={row[f] ?? "ban"}>
                {CHOICES.change.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            ) : PICKERS[f] ? (
              <SearchPicker name={f} source={PICKERS[f]} gameId={gameId} initial={initial[f]} />
            ) : SELECTS[f] && (kind === "event" || kind === "format_change" || f === "game_id") ? (
              <select id={f} name={f} defaultValue={row[f] ?? ""}>
                {f !== "game_id" && <option value="">-</option>}
                {SELECTS[f].map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
            ) : CHOICES[f] && !(kind === "link" && f !== "kind") ? (
              <select id={f} name={f} defaultValue={row[f] ?? CHOICES[f][0][0]}>
                {CHOICES[f].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            ) : DATES.has(f) ? (
              <input id={f} name={f} type="date" defaultValue={row[f] ?? ""} />
            ) : (
              <input id={f} name={f} defaultValue={f === "prize_payouts" ? formatPayouts(row[f]) : row[f] ?? ""} />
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
              <span className="meta">by {h.profiles?.username} {fmtDate(h.created_at)}</span>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
