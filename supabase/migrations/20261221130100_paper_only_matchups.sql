-- Matchup stats are paper only (the matchups page says so): leave out online events, which the
-- Limitless play import (scripts/import/limitless-online.ts) brings in with round-by-round matches.
-- Outcomes come from matches.result, so double losses (result null) are left out rather than counted as draws.
create or replace function public.hero_matchups(p_game text, p_format text default null, p_since date default null)
returns table (x uuid, y uuid, wins bigint, losses bigint, draws bigint)
language sql stable security invoker set search_path = public as $$
  with m as (
    select m.archetype_a a, m.archetype_b b, m.result
    from matches m join events e on e.id = m.event_id
    where e.game_id = p_game and m.deleted_at is null and e.deleted_at is null
      and not e.is_online
      and m.result in ('a', 'b', 'draw')
      and m.player_b is not null and m.archetype_a is not null and m.archetype_b is not null
      and m.archetype_a <> m.archetype_b
      and (p_format is null or e.format = p_format)
      and (p_since is null or e.start_date >= p_since)
  ), sides as (
    select a x, b y, result = 'a' won, result = 'draw' drew from m
    union all
    select b, a, result = 'b', result = 'draw' from m
  )
  select x, y,
    count(*) filter (where won),
    count(*) filter (where not won and not drew),
    count(*) filter (where drew)
  from sides group by x, y;
$$;
