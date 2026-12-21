-- Format changes: bans, unbans, suspensions, set releases and rotations, drawn as markers on the meta
-- trend chart. A wiki table like the rest: public read, written only through revisions and
-- apply_revision. fabtcg.com refuses server fetches, so bans are staff-entered (/edit/format_change/new);
-- FaB set releases are seeded from the sets table in the next migration.

create table if not exists public.format_changes (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references games,
  format text,                          -- null: every format (a set release)
  kind text not null check (kind in ('ban', 'unban', 'suspend', 'release', 'rotation')),
  title text not null,
  announced_on date,
  effective_on date not null,
  url text,                             -- the announcement
  cards text[] not null default '{}',   -- card ids (cards.id) named in the change
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (game_id, format) references formats (game_id, id)
);
create index if not exists format_changes_game_day on public.format_changes (game_id, effective_on) where deleted_at is null;

alter table public.format_changes enable row level security;
create policy "public read" on public.format_changes for select using (true);
grant select on public.format_changes to anon, authenticated;
-- no write policies: writes only via apply_revision or service role

-- ---------- revisions can target format_changes ----------
-- New enum values can't be used in the transaction that adds them; apply_revision only compares
-- against it at run time, so creating the function here is fine. The seed is its own migration.
alter type entity_kind add value if not exists 'format_change';

-- Same as 20261222100000_mtg, plus 'format_change'.
create or replace function apply_revision(r revisions) returns void
language plpgsql security definer set search_path = public as $$
declare
  tbl text := case r.entity_kind::text
    when 'player' then 'players'
    when 'archetype' then 'archetypes'
    when 'archetype_card' then 'archetype_cards'
    when 'event' then 'events'
    when 'result' then 'results'
    when 'match' then 'matches'
    when 'team' then 'teams'
    when 'team_member' then 'team_members'
    when 'article' then 'articles'
    when 'link' then 'links'
    when 'format_change' then 'format_changes'
  end;
  cols text;
  sets text;
begin
  if tbl is null then
    raise exception 'apply_revision: no table for entity_kind %', r.entity_kind;
  end if;

  select
    string_agg(quote_ident(column_name), ', '),
    string_agg(format('%1$I = excluded.%1$I', column_name), ', ')
  into cols, sets
  from information_schema.columns
  where table_schema = 'public'
    and table_name = tbl
    and column_name not in ('created_at', 'updated_at')
    and r.data ? column_name;

  execute format(
    'insert into %I (%s) select %s from jsonb_populate_record(null::%I, $1)
     on conflict (id) do update set %s, updated_at = now()',
    tbl, cols, cols, tbl, sets
  ) using r.data;
end $$;
