-- "Did you know" facts, worked out offline by the refresh-facts job (netlify/functions/refresh-facts.mts,
-- run with scripts/sync/run.ts) and read by pages with one indexed select (lib/facts-cache.ts).
-- Working them out on request read whole games and took 15-40s.
--
-- Facts are derived data, not wiki content: like the other summary tables they are rebuilt from
-- results and matches by the service role and never go through revisions. Editing the underlying
-- results (through revisions) is how a fact gets corrected.
--
-- scope: game | player | hero | event. subject_id: the game id for game facts, else the player,
-- archetype or event id (as text). key: stable within its subject, used in share image URLs.

create table if not exists public.facts (
  scope text not null check (scope in ('game', 'player', 'hero', 'event')),
  subject_id text not null,
  game_id text not null,
  key text not null,
  kind text not null,
  category text not null,
  weight real not null default 1,
  text text not null,
  href text not null,
  computed_at timestamptz not null default now(),
  primary key (scope, subject_id, key)
);

-- the primary key already serves (scope, subject_id) lookups; this one is explicit and narrower
create index if not exists facts_scope_subject on public.facts (scope, subject_id);
create index if not exists facts_game_category on public.facts (game_id, category);

alter table public.facts enable row level security;
-- public read; no insert, update or delete policies, so only the service role (which bypasses RLS) writes
create policy "public read" on public.facts for select using (true);
grant select on public.facts to anon, authenticated;
revoke insert, update, delete, truncate on public.facts from anon, authenticated;
