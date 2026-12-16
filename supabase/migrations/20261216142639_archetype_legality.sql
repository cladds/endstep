-- Format-specific legality for archetypes, any game.
-- One row per (archetype, format). Formats come from each game's `formats` table and
-- statuses from a shared lookup, so a new game only needs rows inserted, no schema change.
-- source = 'card': derived from the signature card's synced legality (FaB heroes), refreshed
--                  after every card sync so bans and Living Legend moves show up overnight.
-- source = 'manual': set by people, never overwritten by the refresh (for games where
--                  legality is not a property of one card).

create table legality_statuses (
  id text primary key,
  label text not null,
  sort smallint not null,
  is_playable boolean not null      -- can this archetype be registered in that format
);

insert into legality_statuses (id, label, sort, is_playable) values
  ('legal', 'Legal', 1, true),
  ('restricted', 'Restricted', 2, true),
  ('suspended', 'Suspended', 3, false),
  ('banned', 'Banned', 4, false),
  ('living_legend', 'Living Legend', 5, false),
  ('rotated', 'Rotated', 6, false),
  ('not_legal', 'Not legal', 7, false);

-- lets legality rows prove they belong to the same game as their archetype
alter table archetypes add constraint archetypes_id_game_key unique (id, game_id);

create table archetype_legality (
  archetype_id uuid not null,
  game_id text not null,
  format_id text not null,
  status text not null references legality_statuses,
  source text not null default 'manual' check (source in ('card', 'manual')),
  updated_at timestamptz not null default now(),
  primary key (archetype_id, format_id),
  foreign key (archetype_id, game_id) references archetypes (id, game_id) on delete cascade,
  foreign key (game_id, format_id) references formats (game_id, id)
);

create index on archetype_legality (game_id, format_id, status);

alter table archetype_legality enable row level security;
create policy "public read" on archetype_legality for select using (true);
-- no write policies: the refresh below and the service role only

-- the old single status column can't express per-format legality; nothing uses it yet
alter table archetypes drop column status;

-- Copy card legality onto archetypes with a signature card. Only known formats and
-- statuses are copied; manual rows are left alone. Returns rows inserted or changed.
create function refresh_archetype_legality(p_game text) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  insert into archetype_legality (archetype_id, game_id, format_id, status, source)
  select a.id, a.game_id, l.key, l.value, 'card'
  from archetypes a
  join cards c on c.game_id = a.game_id and c.id = a.card_id
  cross join lateral jsonb_each_text(c.legality) l
  where a.game_id = p_game
    and a.deleted_at is null
    and exists (select 1 from formats f where f.game_id = a.game_id and f.id = l.key)
    and exists (select 1 from legality_statuses s where s.id = l.value)
  on conflict (archetype_id, format_id) do update
    set status = excluded.status, updated_at = now()
    where archetype_legality.source = 'card'
      and archetype_legality.status is distinct from excluded.status;
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function refresh_archetype_legality(text) from public, anon, authenticated;
grant execute on function refresh_archetype_legality(text) to service_role;

select refresh_archetype_legality('fab');
