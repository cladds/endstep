-- Magic: The Gathering: game, tiers and formats, plus the archetype schema Magic needs and other
-- games can use: per-format archetypes, variants of a parent archetype, and cards that define an
-- archetype (Commander: the commander or partner pair). Inactive (hidden from navigation) until launch.

insert into games (id, name, archetype_label, is_active) values ('mtg', 'Magic: The Gathering', 'Archetype', false)
on conflict (id) do nothing;

insert into tiers (game_id, id, label, sort) values
  ('mtg', 'world_championship', 'World Championship', 1),
  ('mtg', 'pro_tour', 'Pro Tour', 2),
  ('mtg', 'spotlight', 'Spotlight Series', 3),
  ('mtg', 'regional_championship', 'Regional Championship', 4),
  ('mtg', 'rcq', 'Regional Championship Qualifier', 5),
  ('mtg', 'store_championship', 'Store Championship', 6),
  ('mtg', 'mtgo_challenge', 'MTGO Challenge', 7),
  ('mtg', 'arena_championship', 'Arena Championship', 8),
  ('mtg', 'other', 'Other', 99)
on conflict do nothing;

insert into formats (game_id, id, label) values
  ('mtg', 'standard', 'Standard'),
  ('mtg', 'pioneer', 'Pioneer'),
  ('mtg', 'modern', 'Modern'),
  ('mtg', 'legacy', 'Legacy'),
  ('mtg', 'vintage', 'Vintage'),
  ('mtg', 'pauper', 'Pauper'),
  ('mtg', 'commander', 'Commander'),
  ('mtg', 'cedh', 'cEDH'),
  ('mtg', 'draft', 'Booster Draft'),
  ('mtg', 'sealed', 'Sealed'),
  ('mtg', 'team_limited', 'Team Limited')
on conflict do nothing;

-- ---------- archetypes: format, parent, idempotency key ----------
-- format: the format an archetype belongs to ("Izzet Prowess" in Standard). Null = any format
--         (FaB heroes, Pokémon decks).
-- parent_id: a variant's parent archetype in the same game ("Jeskai Control" under "Control").
alter table archetypes
  add column if not exists format text,
  add column if not exists parent_id uuid,
  add column if not exists source_key text unique;

alter table archetypes
  add constraint archetypes_format_fkey foreign key (game_id, format) references formats (game_id, id),
  add constraint archetypes_parent_fkey foreign key (parent_id, game_id) references archetypes (id, game_id) on delete set null (parent_id),
  add constraint archetypes_parent_not_self check (parent_id is distinct from id);

create index if not exists archetypes_game_format_idx on archetypes (game_id, format) where deleted_at is null;
create index if not exists archetypes_parent_idx on archetypes (parent_id) where parent_id is not null;

-- ---------- archetype_cards ----------
-- Cards that define an archetype: Commander's commander, partner, background or companion.
-- A wiki table like the rest: public read, written only through revisions and apply_revision.
create table archetype_cards (
  id uuid primary key default gen_random_uuid(),
  archetype_id uuid not null,
  game_id text not null,
  card_id text not null,
  role text not null default 'commander' check (role in ('commander', 'partner', 'background', 'companion')),
  sort smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  foreign key (archetype_id, game_id) references archetypes (id, game_id) on delete cascade,
  foreign key (game_id, card_id) references cards (game_id, id)
);

create unique index archetype_cards_live_key on archetype_cards (archetype_id, card_id, role) where deleted_at is null;
create index on archetype_cards (game_id, card_id) where deleted_at is null;

alter table archetype_cards enable row level security;
create policy "public read" on archetype_cards for select using (true);
-- no write policies: writes only via apply_revision or service role

-- ---------- revisions can target archetype_cards ----------
-- New enum values can't be used in the transaction that adds them; apply_revision only compares
-- against it at run time, so creating the function here is fine.
alter type entity_kind add value if not exists 'archetype_card';

-- Same as init, plus 'archetype_card'.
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
