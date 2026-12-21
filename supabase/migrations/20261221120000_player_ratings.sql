-- Endstep rating: Glicko-2 over round-by-round paper matches, one rating period per event.
-- Computed by scripts/compute-ratings.ts and loaded by the service role.
--
-- Not wiki content, so no revisions: every row is derived from matches, which already go
-- through revisions. Nothing here is edited by hand; a rerun rebuilds it from scratch.
-- Public read like everything else, no insert/update/delete policies, so only the
-- service role (which bypasses RLS) can write.

create table if not exists player_ratings (
  game_id text not null references games,
  player_id uuid not null references players on delete cascade,
  rating numeric(7,2) not null,
  rd numeric(6,2) not null,
  volatility numeric(8,6) not null,
  matches int not null default 0,
  last_event_id uuid references events on delete set null,
  last_played date,
  peak_rating numeric(7,2),          -- best rating while listed (enough matches, RD low enough)
  peak_on date,
  updated_at timestamptz not null default now(),
  primary key (game_id, player_id)
);

create index if not exists player_ratings_board on player_ratings (game_id, rating desc) where matches >= 15 and rd <= 110;

create table if not exists rating_history (
  game_id text not null references games,
  player_id uuid not null references players on delete cascade,
  event_id uuid not null references events on delete cascade,
  rating numeric(7,2) not null,
  rd numeric(6,2) not null,
  played_on date,
  primary key (game_id, player_id, event_id)
);

create index if not exists rating_history_player on rating_history (player_id, played_on);

alter table player_ratings enable row level security;
alter table rating_history enable row level security;
create policy "public read" on player_ratings for select using (true);
create policy "public read" on rating_history for select using (true);
