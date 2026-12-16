-- TCG results wiki: initial Supabase schema (multi-game, FaB seeded first)
-- Model: public read on everything. All writes to wiki tables go through
-- the revisions table. Approved revisions are applied by apply_revision().
-- Cards are synced from the-fab-cube dataset by a service-role job, never edited.

create extension if not exists pg_trgm;

-- ---------- enums and lookups ----------

create type user_role as enum ('user', 'autoconfirmed', 'moderator', 'admin');
create type revision_status as enum ('pending', 'approved', 'rejected');
create type entity_kind as enum (
  'player', 'archetype', 'event', 'result', 'match',
  'team', 'team_member', 'article', 'link'
);

create table games (
  id text primary key,               -- 'fab', 'mtg', 'ptcg', 'lorcana', 'op'
  name text not null,
  archetype_label text not null default 'Deck',  -- 'Hero' for FaB
  is_active boolean not null default true
);

insert into games (id, name, archetype_label) values
  ('fab', 'Flesh and Blood', 'Hero');

create table tiers (
  game_id text not null references games,
  id text not null,
  label text not null,
  sort smallint not null,
  primary key (game_id, id)
);

insert into tiers (game_id, id, label, sort) values
  ('fab', 'world_championship', 'World Championship', 1),
  ('fab', 'pro_tour', 'Pro Tour', 2),
  ('fab', 'nationals', 'National Championship', 3),
  ('fab', 'battle_hardened', 'Battle Hardened', 4),
  ('fab', 'calling', 'The Calling', 5),
  ('fab', 'showdown', 'Showdown', 6),
  ('fab', 'road_to_nationals', 'Road to Nationals', 7),
  ('fab', 'proquest', 'ProQuest', 8),
  ('fab', 'skirmish', 'Skirmish', 9),
  ('fab', 'community', 'Community event', 10),
  ('fab', 'other', 'Other', 99);

create table formats (
  game_id text not null references games,
  id text not null,
  label text not null,
  primary key (game_id, id)
);

insert into formats (game_id, id, label) values
  ('fab', 'cc', 'Classic Constructed'),
  ('fab', 'blitz', 'Blitz'),
  ('fab', 'silver_age', 'Silver Age'),
  ('fab', 'll', 'Living Legend'),
  ('fab', 'commoner', 'Commoner'),
  ('fab', 'upf', 'Ultimate Pit Fight'),
  ('fab', 'draft', 'Booster Draft'),
  ('fab', 'sealed', 'Sealed'),
  ('fab', 'other', 'Other');

-- ---------- users ----------

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  username text unique not null,
  discord_id text unique,
  role user_role not null default 'user',
  accepted_edits int not null default 0,
  created_at timestamptz not null default now()
);

create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, username, discord_id)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', 'user') || '-' || left(new.id::text, 4),
    new.raw_user_meta_data->>'provider_id'
  );
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function handle_new_user();

create function my_rank() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case role
      when 'user' then 1
      when 'autoconfirmed' then 2
      when 'moderator' then 3
      when 'admin' then 4
    end
    from profiles where id = auth.uid()
  ), 0)
$$;

-- ---------- cards (synced, read-only) ----------

create table cards (
  game_id text not null references games,
  id text not null,                 -- source id, e.g. the-fab-cube unique_id
  name text not null,
  pitch smallint,
  cost text,
  power text,
  defense text,
  health text,
  intelligence text,
  type_text text,
  types text[] not null default '{}',
  keywords text[] not null default '{}',
  functional_text text,
  printings jsonb not null default '[]',
  legality jsonb not null default '{}',
  attributes jsonb not null default '{}', -- game-specific fields
  synced_at timestamptz not null default now(),
  primary key (game_id, id)
);

-- ---------- wiki entities ----------

create table players (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,                -- display / handle
  real_name text,
  gem_id text unique,                -- LSS GEM player id if public
  country char(2),
  body_md text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- "playing what": FaB hero, MTG archetype, Pokemon deck, Lorcana ink pair
create table archetypes (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references games,
  slug text not null,
  name text not null,
  card_id text,                      -- signature card, e.g. the hero card
  attributes jsonb not null default '{}', -- FaB: class, talent, is_young
  status text,                       -- legal / banned / living_legend etc
  body_md text not null default '',
  unique (game_id, slug),
  foreign key (game_id, card_id) references cards (game_id, id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table events (
  id uuid primary key default gen_random_uuid(),
  game_id text not null references games,
  slug text not null,
  name text not null,
  tier text not null,
  format text,
  season text,                       -- e.g. '2026'
  start_date date,
  end_date date,
  city text,
  country char(2),
  venue text,
  organiser text,
  player_count int,
  prize_pool_usd numeric,
  is_verified boolean not null default false,
  body_md text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (game_id, slug),
  foreign key (game_id, tier) references tiers (game_id, id),
  foreign key (game_id, format) references formats (game_id, id)
);

create table results (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  player_id uuid not null references players,
  archetype_id uuid references archetypes,
  placement int,                     -- 1, 2, 3, 5, 9...
  placement_label text,              -- 'Top 8', 'Top 16'
  wins int,
  losses int,
  draws int,
  prize_usd numeric,
  decklist_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (event_id, player_id)
);

create table matches (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references events on delete cascade,
  stage text not null default 'swiss',   -- swiss / top8 / final
  round int,
  table_no int,
  player_a uuid references players,
  player_b uuid references players,
  archetype_a uuid references archetypes,
  archetype_b uuid references archetypes,
  winner uuid references players,
  score text,
  vod_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table teams (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  name text not null,
  body_md text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references teams on delete cascade,
  player_id uuid not null references players,
  joined_on date,
  left_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create table articles (
  id uuid primary key default gen_random_uuid(),
  slug text unique not null,
  title text not null,
  category text,
  body_md text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- outbound resources for any entity (cards included, hence text id)
create table links (
  id uuid primary key default gen_random_uuid(),
  entity_kind text not null,         -- player / hero / event / card / team / article
  entity_id text not null,
  kind text not null,                -- official / fabrary / talishar / vod / youtube / twitch / x / fabtcgmeta / other
  url text not null,
  label text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- ---------- revisions ----------

create table revisions (
  id bigint generated always as identity primary key,
  entity_kind entity_kind not null,
  entity_id uuid not null,
  data jsonb not null,               -- full row snapshot, must include id
  summary text,
  source_url text,
  author_id uuid not null references profiles,
  status revision_status not null default 'pending',
  reviewer_id uuid references profiles,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  check (data ? 'id' and (data->>'id')::uuid = entity_id)
);

create function apply_revision(r revisions) returns void
language plpgsql security definer set search_path = public as $$
declare
  tbl text := case r.entity_kind
    when 'player' then 'players'
    when 'archetype' then 'archetypes'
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

-- force status on insert: trusted users go live, everyone else queues
create function revisions_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.author_id := auth.uid();
  new.reviewer_id := null;
  new.reviewed_at := null;
  new.status := case when my_rank() >= 2 then 'approved' else 'pending' end;
  return new;
end $$;

create trigger revisions_bi
  before insert on revisions
  for each row execute function revisions_before_insert();

-- stamp reviewer on moderation
create function revisions_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    new.reviewer_id := auth.uid();
    new.reviewed_at := now();
  end if;
  return new;
end $$;

create trigger revisions_bu
  before update on revisions
  for each row execute function revisions_before_update();

-- apply approved revisions, credit author, auto-promote at 10 accepted edits
create function revisions_after_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved'
     and (tg_op = 'INSERT' or old.status is distinct from 'approved') then
    perform apply_revision(new);
    update profiles
      set accepted_edits = accepted_edits + 1,
          role = case when role = 'user' and accepted_edits + 1 >= 10
                      then 'autoconfirmed' else role end
      where id = new.author_id;
  end if;
  return new;
end $$;

create trigger revisions_aiu
  after insert or update on revisions
  for each row execute function revisions_after_write();

-- ---------- indexes ----------

create index on results (player_id);
create index on results (archetype_id);
create index on events (game_id, start_date desc);
create index on archetypes (game_id);
create index on results (event_id);
create index on matches (event_id);
create index on events (start_date desc);
create index on events (tier);
create index on links (entity_kind, entity_id);
create index on revisions (entity_kind, entity_id, created_at desc);
create index on revisions (status) where status = 'pending';
create index on players using gin (name gin_trgm_ops);
create index on events using gin (name gin_trgm_ops);
create index on cards using gin (name gin_trgm_ops);

-- ---------- RLS ----------

do $$
declare t text;
begin
  foreach t in array array[
    'games', 'tiers', 'formats', 'cards', 'players', 'archetypes', 'events', 'results',
    'matches', 'teams', 'team_members', 'articles', 'links'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy "public read" on %I for select using (true)', t);
    -- no write policies: writes only via apply_revision or service role
  end loop;
end $$;

alter table profiles enable row level security;
create policy "public read" on profiles for select using (true);
create policy "edit own" on profiles for update using (id = auth.uid());
revoke update on profiles from authenticated;
grant update (username) on profiles to authenticated;

alter table revisions enable row level security;
create policy "public history" on revisions for select using (true);
create policy "signed in can propose" on revisions for insert
  to authenticated with check (author_id = auth.uid());
create policy "mods review" on revisions for update
  to authenticated using (my_rank() >= 3);
