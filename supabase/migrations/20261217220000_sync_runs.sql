-- One row per scheduled job run, for the data health page and the weekly digest.
create table sync_runs (
  id bigint generated always as identity primary key,
  job text not null,                 -- sync-cards, sync-videos, sync-limitless, sync-pokemon-cards
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  ok boolean,
  summary text,
  stats jsonb not null default '{}'
);
create index sync_runs_job on sync_runs (job, started_at desc);
alter table sync_runs enable row level security;
create policy "staff read" on sync_runs for select
  using (exists (select 1 from profiles where id = auth.uid() and role in ('admin', 'moderator')));

-- Data health checks, one row per problem kind with a count and a few examples. Staff only via RLS on
-- the page; the function itself only reads public tables.
create or replace function public.data_health()
returns table (check_name text, n int, examples jsonb)
language sql stable set search_path = public as $$
  -- finished events (2+ days ago) with no results at all
  select 'Finished events with no results', count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('game', game_id, 'slug', slug, 'name', name, 'date', start_date) order by start_date desc) filter (where rn <= 8), '[]')
  from (select e.*, row_number() over (order by start_date desc) rn from events e
        where e.deleted_at is null and e.start_date between current_date - 60 and current_date - 2
          and not exists (select 1 from results r where r.event_id = e.id and r.deleted_at is null)) x
  union all
  -- premier events in the last 90 days with fewer than 8 placed results
  select 'Recent premier events missing a full top 8', count(*)::int,
         coalesce(jsonb_agg(jsonb_build_object('game', game_id, 'slug', slug, 'name', name, 'date', start_date) order by start_date desc) filter (where rn <= 8), '[]')
  from (select e.*, row_number() over (order by start_date desc) rn from events e
        where e.deleted_at is null and e.start_date between current_date - 90 and current_date - 2
          and e.tier in ('world_championship', 'pro_tour', 'nationals', 'calling', 'international', 'regional', 'national')
          and (select count(*) from results r where r.event_id = e.id and r.deleted_at is null and r.placement <= 8) < 8) x
  union all
  -- top 8 results in the last 90 days with no archetype
  select 'Recent top 8 results with no hero or deck', count(*)::int, '[]'::jsonb
  from results r join events e on e.id = r.event_id
  where r.deleted_at is null and e.deleted_at is null and r.placement <= 8 and r.archetype_id is null and e.start_date >= current_date - 90
  union all
  -- decklist cards we could not match to a card
  select 'Decklist cards not matched to a card', count(*)::int,
         coalesce((select jsonb_agg(name) from (select c->>'name' as name from results r2, jsonb_array_elements(r2.deck) s2, jsonb_array_elements(s2->'cards') c
                   where r2.deck is not null and r2.deleted_at is null and c->>'card_id' is null group by 1 order by count(*) desc limit 8) t), '[]')
  from results r, jsonb_array_elements(r.deck) s, jsonb_array_elements(s->'cards') c
  where r.deck is not null and r.deleted_at is null and c->>'card_id' is null
  union all
  select 'Edits waiting for review', count(*)::int, '[]'::jsonb from revisions where status = 'pending'
  union all
  -- same name and country, different player rows
  select 'Possible duplicate players', count(*)::int,
         coalesce((select jsonb_agg(name) from (select min(name) as name from players where deleted_at is null group by lower(name), country having count(*) > 1 limit 8) t), '[]')
  from (select 1 from players where deleted_at is null group by lower(name), country having count(*) > 1) d;
$$;
revoke execute on function public.data_health() from anon;
grant execute on function public.data_health() to authenticated, service_role;
