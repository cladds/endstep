-- After the game_id backfill: index for per-game reads of live results.
create index if not exists results_game_live on public.results (game_id, placement) where deleted_at is null;
