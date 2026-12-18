-- Round-by-round matches: idempotent import keys and an explicit result per pairing.
alter table matches add column if not exists source_key text unique;
alter table matches add column if not exists result text check (result in ('a', 'b', 'draw', 'bye'));
create index if not exists matches_player_a_idx on matches (player_a);
create index if not exists matches_player_b_idx on matches (player_b);
create index if not exists matches_event_idx on matches (event_id);
