-- hero_matchups aggregated every paper match on every call: 19-29s, statement timeouts on hero, meta and
-- matchups renders, and it starved the rest of the database. Precompute per (game, format, month) instead;
-- hero_matchups keeps its signature and sums the summary. p_since now works to the month (start of its month).
create table if not exists public.hero_matchup_monthly (
  game_id text not null,
  format text not null default '',
  month date not null,
  x uuid not null,
  y uuid not null,
  wins int not null,
  losses int not null,
  draws int not null,
  primary key (game_id, format, month, x, y)
);
create index if not exists hero_matchup_monthly_game_month on public.hero_matchup_monthly (game_id, month);
alter table public.hero_matchup_monthly enable row level security;
create policy "public read" on public.hero_matchup_monthly for select using (true);
grant select on public.hero_matchup_monthly to anon, authenticated;

-- Same rules as before: paper only, non-mirror, outcome from matches.result (double losses left out).
create or replace function public.refresh_hero_matchups(p_game text default null)
returns int language plpgsql security definer set search_path = public set statement_timeout = '120s' as $$
declare n int;
begin
  delete from hero_matchup_monthly where p_game is null or game_id = p_game;
  insert into hero_matchup_monthly (game_id, format, month, x, y, wins, losses, draws)
  with m as (
    select e.game_id g, coalesce(e.format, '') f, date_trunc('month', e.start_date)::date mo,
      m.archetype_a a, m.archetype_b b, m.result
    from matches m join events e on e.id = m.event_id
    where (p_game is null or e.game_id = p_game) and m.deleted_at is null and e.deleted_at is null
      and not e.is_online and e.start_date is not null
      and m.result in ('a', 'b', 'draw')
      and m.player_b is not null and m.archetype_a is not null and m.archetype_b is not null
      and m.archetype_a <> m.archetype_b
  ), sides as (
    select g, f, mo, a x, b y, result = 'a' won, result = 'draw' drew from m
    union all
    select g, f, mo, b, a, result = 'b', result = 'draw' from m
  )
  select g, f, mo, x, y,
    count(*) filter (where won), count(*) filter (where not won and not drew), count(*) filter (where drew)
  from sides group by g, f, mo, x, y;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.refresh_hero_matchups(text) from public, anon, authenticated;
grant execute on function public.refresh_hero_matchups(text) to service_role;

create or replace function public.hero_matchups(p_game text, p_format text default null, p_since date default null)
returns table (x uuid, y uuid, wins bigint, losses bigint, draws bigint)
language sql stable security invoker set search_path = public as $$
  select x, y, sum(wins)::bigint, sum(losses)::bigint, sum(draws)::bigint
  from hero_matchup_monthly
  where game_id = p_game
    and (p_format is null or format = p_format)
    and (p_since is null or month >= date_trunc('month', p_since)::date)
  group by x, y;
$$;

select public.refresh_hero_matchups();
