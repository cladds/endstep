export type EntityKind =
  | "player" | "archetype" | "event" | "result" | "match"
  | "team" | "team_member" | "article" | "link" | "archetype_card" | "format_change";

export const TABLE: Record<EntityKind, string> = {
  player: "players",
  archetype: "archetypes",
  event: "events",
  result: "results",
  match: "matches",
  team: "teams",
  team_member: "team_members",
  article: "articles",
  link: "links",
  archetype_card: "archetype_cards",
  format_change: "format_changes",
};

// fields the simple edit form exposes per kind
export const EDITABLE: Partial<Record<EntityKind, string[]>> = {
  player: ["slug", "name", "real_name", "alternate_ids", "country", "born_on", "status", "photo_url", "body_md"],
  team: ["slug", "name", "short_name", "country", "logo_url", "founded_on", "disbanded_on", "body_md"],
  team_member: ["team_id", "player_id", "role", "joined_on", "left_on"],
  archetype: ["game_id", "slug", "name", "body_md"],
  event: [
    "game_id", "slug", "name", "tier", "format", "season", "start_date", "end_date",
    "city", "country", "venue", "organiser", "player_count", "prize_pool", "prize_payouts", "body_md",
  ],
  article: ["slug", "title", "category", "body_md"],
  result: [
    "event_id", "player_id", "archetype_id", "placement", "placement_label",
    "wins", "losses", "draws", "decklist_url",
  ],
  link: ["entity_kind", "entity_id", "kind", "url", "label"],
  format_change: ["game_id", "format", "kind", "title", "announced_on", "effective_on", "url", "cards"],
};

export const NUMERIC = new Set(["prize_pool", "player_count", "placement", "wins", "losses", "draws"]);

export function placementLabel(p: number | null, label: string | null) {
  if (label) return label;
  if (p == null) return "-";
  const s = ["th", "st", "nd", "rd"];
  const v = p % 100;
  return p + (s[(v - 20) % 10] || s[v] || s[0]);
}
