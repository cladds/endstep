-- Paper matchup stats from round-by-round matches. (20261218171756_matchup_stats was applied empty.)
-- Mirror matches are left out, byes have no player_b. Each match counts once from each side.
create or replace function public.hero_matchups(p_game text, p_format text default null, p_since date default null)
returns table (x uuid, y uuid, wins bigint, losses bigint, draws bigint)
language sql stable security invoker set search_path = public as $$
  with m as (
    select m.archetype_a a, m.archetype_b b, m.winner, m.player_a, m.player_b
    from matches m join events e on e.id = m.event_id
    where e.game_id = p_game and m.deleted_at is null and e.deleted_at is null
      and m.player_b is not null and m.archetype_a is not null and m.archetype_b is not null
      and m.archetype_a <> m.archetype_b
      and (p_format is null or e.format = p_format)
      and (p_since is null or e.start_date >= p_since)
  ), sides as (
    select a x, b y, winner = player_a won, winner is null drew from m
    union all
    select b, a, winner = player_b, winner is null from m
  )
  select x, y,
    count(*) filter (where won),
    count(*) filter (where not won and not drew),
    count(*) filter (where drew)
  from sides group by x, y;
$$;

grant execute on function public.hero_matchups(text, text, date) to anon, authenticated;

create index if not exists events_game_format_date on events (game_id, format, start_date);
