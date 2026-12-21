-- Rank change on the ratings board: each listed player's leaderboard rank 30 days before the
-- ratings were computed. Filled by scripts/compute-ratings.ts (service role), null when the player
-- wasn't listed then. components/RatingsBoard.tsx works without this column: it falls back to
-- working the old ranks out from rating_history.
alter table player_ratings add column if not exists rank_30d_ago int;
