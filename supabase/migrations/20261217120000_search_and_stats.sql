-- Site search: accent-insensitive, typo-tolerant, ranked. Plus anonymous search and outbound click logs.
create extension if not exists unaccent with schema extensions;

create or replace function public.norm(t text) returns text
language sql immutable parallel safe set search_path = public, extensions as $$
  select lower(regexp_replace(extensions.unaccent('extensions.unaccent', coalesce(t, '')), '[^[:alnum:] ]+', ' ', 'g'))
$$;

-- One row per searchable thing. Refreshed by refresh_search() after imports and nightly.
create materialized view search_items as
select 'player'::text as kind, null::text as game_id, '/players/' || p.slug as url, p.name as title,
       coalesce(p.country, '') as subtitle,
       norm(p.name || ' ' || coalesce((select string_agg(a.alias, ' ') from player_aliases a where a.player_id = p.id), '')) as doc,
       (coalesce(s.results, 0) + 5 * coalesce(s.wins, 0) + 2 * coalesce(s.top8s, 0))::real as weight
from players p left join player_stats s on s.id = p.id
where p.deleted_at is null
union all
select 'archetype', a.game_id, '/' || a.game_id || '/archetypes/' || a.slug, a.name, g.archetype_label,
       norm(a.name), (20 + (select count(*) from results r where r.archetype_id = a.id and r.deleted_at is null))::real
from archetypes a join games g on g.id = a.game_id
where a.deleted_at is null
union all
select 'event', e.game_id, '/' || e.game_id || '/events/' || e.slug, e.name, coalesce(e.start_date::text, ''),
       norm(e.name || ' ' || coalesce(e.city, '') || ' ' || coalesce(e.country, '')),
       (case e.tier when 'world_championship' then 60 when 'pro_tour' then 50 when 'nationals' then 35 when 'calling' then 35
                    when 'battle_hardened' then 15 when 'showdown' then 12 else 5 end + coalesce(e.player_count, 0) / 20.0)::real
from events e
where e.deleted_at is null
union all
select 'team', null, '/teams/' || t.slug, t.name, coalesce(t.short_name, ''), norm(t.name || ' ' || coalesce(t.short_name, '')), 30
from teams t
where t.deleted_at is null;

create unique index search_items_url on search_items (url);
create index search_items_doc on search_items using gin (doc gin_trgm_ops);
grant select on search_items to anon, authenticated;

create or replace function public.refresh_search() returns void
language sql security definer set search_path = public as $$
  refresh materialized view concurrently search_items;
$$;
revoke execute on function public.refresh_search() from anon, authenticated;

-- search(q): best matches first. Prefix and whole-word hits beat fuzzy ones; weight breaks ties.
create or replace function public.search(q text, game text default null, n int default 20)
returns table (kind text, game_id text, url text, title text, subtitle text, score real)
language sql stable set search_path = public, extensions as $$
  with term as (select norm(left(q, 100)) as t)
  select s.kind, s.game_id, s.url, s.title, s.subtitle,
         (greatest(similarity(s.doc, term.t), word_similarity(term.t, s.doc))
          + case when s.doc like term.t || '%' then 0.5 when s.doc like '% ' || term.t || '%' then 0.3 else 0 end
          + ln(1 + s.weight) / 20)::real as score
  from search_items s, term
  where length(term.t) >= 2
    and (s.doc like '%' || term.t || '%' or word_similarity(term.t, s.doc) > 0.45)
    and (game is null or s.game_id is null or s.game_id = game)
  order by score desc
  limit least(greatest(n, 1), 50)
$$;
grant execute on function public.search(text, text, int) to anon, authenticated;

-- Anonymous logs for site stats. No user ids, IPs or cookies.
create table search_log (
  id bigint generated always as identity primary key,
  term text not null,
  results int not null,
  created_at timestamptz not null default now()
);
create table outbound_clicks (
  id bigint generated always as identity primary key,
  market text not null,
  kind text not null,           -- card, deck, footer, other
  from_path text,
  query text,
  created_at timestamptz not null default now()
);
alter table search_log enable row level security;
alter table outbound_clicks enable row level security;
-- staff can read; nobody writes directly (inserts go through the functions below)
create policy "staff read" on search_log for select using (exists (select 1 from profiles where id = auth.uid() and role in ('admin', 'moderator')));
create policy "staff read" on outbound_clicks for select using (exists (select 1 from profiles where id = auth.uid() and role in ('admin', 'moderator')));

create or replace function public.log_search(term text, results int) returns void
language sql security definer set search_path = public as $$
  insert into search_log (term, results) select norm(left(term, 100)), greatest(results, 0) where length(norm(term)) >= 2;
$$;
create or replace function public.log_click(market text, kind text, from_path text, query text) returns void
language sql security definer set search_path = public as $$
  insert into outbound_clicks (market, kind, from_path, query)
  values (left(market, 20), left(kind, 20), left(from_path, 200), left(query, 200));
$$;
grant execute on function public.log_search(text, int) to anon, authenticated;
grant execute on function public.log_click(text, text, text, text) to anon, authenticated;
