-- Import pipeline: run log, player aliases, idempotency keys, coverage links, endstep-bot.
-- See docs/DATA.md.

-- ---------- import runs (service role only) ----------

create table import_runs (
  id bigint generated always as identity primary key,
  source text not null,              -- 'fabtcg:decklists', 'fabtcg:coverage'
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  pages int not null default 0,
  rows int not null default 0,
  errors jsonb not null default '[]'
);

alter table import_runs enable row level security;
-- no policies: only the service role reads or writes

-- ---------- player aliases ----------

create table player_aliases (
  player_id uuid not null references players on delete cascade,
  alias text not null,               -- name as written by the source
  country char(2),
  created_at timestamptz not null default now(),
  primary key (player_id, alias)
);

create index on player_aliases (lower(alias));

alter table player_aliases enable row level security;
create policy "public read" on player_aliases for select using (true);

-- ---------- idempotency keys and coverage ----------

alter table events  add column source_key text unique, add column coverage_url text;
alter table results add column source_key text unique;
alter table players add column source_key text unique;

-- ---------- endstep-bot ----------
-- An auth user with no password or identity, so nobody can sign in as it.
-- handle_new_user() creates its profile; then it is renamed and made admin.

insert into auth.users (
  instance_id, id, aud, role, email,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values (
  '00000000-0000-0000-0000-000000000000',
  'b0000000-0000-4000-8000-000000000001',
  'authenticated', 'authenticated', 'bot@endstep.wiki',
  '{"provider": "bot", "providers": []}', '{"full_name": "endstep-bot"}',
  now(), now()
);

update profiles set username = 'endstep-bot', role = 'admin'
where id = 'b0000000-0000-4000-8000-000000000001';

-- ---------- revisions from the service role ----------
-- The importer runs with the service role, where auth.uid() is null. Let it name the
-- author (the bot) and take that author's status. Signed-in users are unchanged.

create or replace function revisions_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  author_rank int;
begin
  new.reviewer_id := null;
  new.reviewed_at := null;

  if auth.uid() is null and coalesce(auth.role(), '') = 'service_role' then
    if new.author_id is null then
      raise exception 'service role revisions must set author_id';
    end if;
    select case role when 'user' then 1 when 'autoconfirmed' then 2
                     when 'moderator' then 3 when 'admin' then 4 end
      into author_rank from profiles where id = new.author_id;
    new.status := case when coalesce(author_rank, 0) >= 2 then 'approved' else 'pending' end;
    return new;
  end if;

  new.author_id := auth.uid();
  new.status := case when my_rank() >= 2 then 'approved' else 'pending' end;
  return new;
end $$;
