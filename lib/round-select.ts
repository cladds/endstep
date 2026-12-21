// Columns for one round of pairings. Lives outside EventRounds ("use client") so the server page gets the string itself.
export const ROUND_SELECT =
  "id, round, table_no, player_a, player_b, winner, result, " +
  "pa:players!matches_player_a_fkey(slug, name), pb:players!matches_player_b_fkey(slug, name), " +
  "ha:archetypes!matches_archetype_a_fkey(slug, name), hb:archetypes!matches_archetype_b_fkey(slug, name)";
