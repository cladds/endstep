import { deckName, leadSentence } from "@/lib/announce";

// One-line lead at the top of an event page once there's a winner:
// "Jacob Clements won Calling: San Diego 2026 with Kayo, beating 163 players."
// Takes the rows the page already loaded, so it adds no queries.
type Row = { placement: number | null; players?: { name: string } | null; archetypes?: { name: string } | null };

export default function EventLead({ event, results }: { event: { game_id: string; name: string; player_count: number | null }; results: Row[] | null }) {
  const rows = results ?? [];
  const top = rows.filter((r) => r.placement === 1 && r.players).map((r) => ({ placement: 1, place: "1st", player: r.players!.name, deck: deckName(event.game_id, r.archetypes?.name) }));
  const field = event.player_count ?? (rows.length > 8 ? rows.length : null);
  const text = leadSentence({ name: event.name, field, top });
  return text ? <p className="event-lead" style={{ fontSize: 18, fontWeight: 600, margin: "8px 0 12px" }}>{text}</p> : null;
}
