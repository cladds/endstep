-- Indexes for the read paths that were timing out. Small, and they scale with game count.

-- Winners and top 8s looked up from events (latest champion, champions, series, event pages):
-- one index probe per event instead of a hash join over every result.
create index if not exists results_event_placement on public.results (event_id, placement) where deleted_at is null;
-- results_event_id_player_id_key (event_id, player_id) and the index above both lead with event_id
drop index if exists public.results_event_id_idx;

-- hero/deck pages read the live results of one archetype
create index if not exists results_archetype_live on public.results (archetype_id) where deleted_at is null;
drop index if exists public.results_archetype_id_idx;

-- "other editions" on event pages: source_key like 'stem:%' (the unique index can't serve LIKE)
create index if not exists events_source_key_prefix on public.events (source_key text_pattern_ops) where deleted_at is null;

-- two identical indexes on matches (event_id); keep matches_event_id_idx
drop index if exists public.matches_event_idx;

-- Already in place, so not repeated here: events_upcoming (game_id, start_date) where deleted_at is null,
-- and cards_name_idx (gin trigram on cards.name) for the card page name lookup.
