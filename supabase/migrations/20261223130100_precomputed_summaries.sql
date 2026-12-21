-- Precomputed summaries. Pages render on request, and every cold render of a hub, meta, records or event
-- page re-aggregated a whole game's results (no game_id on results, so always via events): hundreds of
-- statement timeouts an hour on the free compute. Each area gets a summary table, one service-role
-- refresh function (full rebuild, per game or all), and the read functions pages already call keep
-- their names and signatures. Refreshed by the refresh-summaries job after imports (scripts/sync/run.ts).
-- Same pattern as hero_matchup_monthly / refresh_hero_matchups.

-- ---------------------------------------------------------------------------------------------
-- 1. Per-game hub numbers: /<game>, the homepage tiles, sitemap series, records header.
create table if not exists public.game_stats (
  game_id text primary key,
  events int not null default 0,       -- live events, past and upcoming
  results int not null default 0,      -- live results at live events
  decklists int not null default 0,
  players int not null default 0,      -- distinct players with a live result
  archetypes int not null default 0,
  winner_tiers text[] not null default '{}', -- tiers with at least one recorded winner
  refreshed_at timestamptz not null default now()
);
alter table public.game_stats enable row level security;
create policy "public read" on public.game_stats for select using (true);
grant select on public.game_stats to anon, authenticated;

create or replace function public.refresh_game_stats(p_game text default null)
returns int language plpgsql security definer set search_path = public set statement_timeout = '120s' as $$
declare v_rows int;
begin
  delete from game_stats where p_game is null or game_id = p_game;
  insert into game_stats (game_id, events, results, decklists, players, archetypes, winner_tiers)
  select g.id,
    (select count(*) from events e where e.game_id = g.id and e.deleted_at is null),
    coalesce(r.results, 0), coalesce(r.decklists, 0), coalesce(r.players, 0),
    (select count(*) from archetypes a where a.game_id = g.id and a.deleted_at is null),
    coalesce(r.winner_tiers, '{}')
  from games g
  left join lateral (
    select count(*) results, count(*) filter (where x.deck is not null) decklists, count(distinct x.player_id) players,
      array_agg(distinct e.tier) filter (where x.placement = 1 and e.tier is not null) winner_tiers
    from results x join events e on e.id = x.event_id
    where e.game_id = g.id and e.deleted_at is null and x.deleted_at is null
  ) r on true
  where p_game is null or g.id = p_game;
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

-- ---------------------------------------------------------------------------------------------
-- 2. Archetype results per game, event day, format and tier: meta, hub meta, hero OG image, event
-- summaries ("in the 90 days before"), top_cards denominators. One row per (day, format, tier,
-- archetype); archetype_id null counts results with no archetype recorded.
create table if not exists public.archetype_daily (
  game_id text not null,
  day date not null,
  format text not null default '',
  tier text not null default '',
  archetype_id uuid,
  results int not null,
  top8s int not null,
  wins int not null,
  decks int not null
);
create index if not exists archetype_daily_game_day on public.archetype_daily (game_id, day);
alter table public.archetype_daily enable row level security;
create policy "public read" on public.archetype_daily for select using (true);
grant select on public.archetype_daily to anon, authenticated;

create or replace function public.refresh_archetype_daily(p_game text default null)
returns int language plpgsql security definer set search_path = public set statement_timeout = '120s' as $$
declare v_rows int;
begin
  delete from archetype_daily where p_game is null or game_id = p_game;
  insert into archetype_daily (game_id, day, format, tier, archetype_id, results, top8s, wins, decks)
  select e.game_id, e.start_date, coalesce(e.format, ''), coalesce(e.tier, ''), r.archetype_id,
    count(*), count(*) filter (where r.placement <= 8), count(*) filter (where r.placement = 1),
    count(*) filter (where r.deck is not null)
  from results r join events e on e.id = r.event_id
  where (p_game is null or e.game_id = p_game) and r.deleted_at is null and e.deleted_at is null and e.start_date is not null
  group by 1, 2, 3, 4, 5;
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

-- Archetype totals for a window: since inclusive, until exclusive, optional format and tiers.
create or replace function public.archetype_share(p_game text, p_since date default null, p_until date default null,
  p_format text default null, p_tiers text[] default null)
returns table (format text, archetype_id uuid, results bigint, top8s bigint, wins bigint, decks bigint)
language sql stable security invoker set search_path = public as $$
  select d.format, d.archetype_id, sum(d.results)::bigint, sum(d.top8s)::bigint, sum(d.wins)::bigint, sum(d.decks)::bigint
  from archetype_daily d
  where d.game_id = p_game
    and (p_since is null or d.day >= p_since)
    and (p_until is null or d.day < p_until)
    and (p_format is null or d.format = p_format)
    and (p_tiers is null or d.tier = any (p_tiers))
  group by d.format, d.archetype_id;
$$;
grant execute on function public.archetype_share(text, date, date, text, text[]) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 3. Player stats per game and per tier: player_stats (view, kept), /players, records.
create table if not exists public.player_game_stats (
  game_id text not null,
  player_id uuid not null,
  results int not null,
  wins int not null,
  top8s int not null,
  winnings numeric,                 -- null when no prize is known, like the old view
  last_played date,
  main_archetype_id uuid,           -- most played, ties to the lowest id (the old mode())
  main_archetype_results int not null default 0,
  archetypes_won int not null default 0, -- distinct archetypes with an event win
  primary key (game_id, player_id)
);
create index if not exists player_game_stats_player on public.player_game_stats (player_id);
-- records boards: top N per game without sorting every player
create index if not exists player_game_stats_wins on public.player_game_stats (game_id, wins desc, player_id);
create index if not exists player_game_stats_results on public.player_game_stats (game_id, results desc, player_id);
create index if not exists player_game_stats_winnings on public.player_game_stats (game_id, winnings desc, player_id);
create index if not exists player_game_stats_archetypes on public.player_game_stats (game_id, archetypes_won desc, player_id);
alter table public.player_game_stats enable row level security;
create policy "public read" on public.player_game_stats for select using (true);
grant select on public.player_game_stats to anon, authenticated;

create table if not exists public.player_tier_stats (
  game_id text not null,
  tier text not null,
  player_id uuid not null,
  results int not null,
  wins int not null,
  top8s int not null,
  winnings numeric,
  primary key (game_id, tier, player_id)
);
alter table public.player_tier_stats enable row level security;
create policy "public read" on public.player_tier_stats for select using (true);
grant select on public.player_tier_stats to anon, authenticated;

create or replace function public.refresh_player_stats(p_game text default null)
returns int language plpgsql security definer set search_path = public set statement_timeout = '180s' as $$
declare v_rows int;
begin
  delete from player_tier_stats where p_game is null or game_id = p_game;
  delete from player_game_stats where p_game is null or game_id = p_game;

  insert into player_tier_stats (game_id, tier, player_id, results, wins, top8s, winnings)
  select e.game_id, coalesce(e.tier, ''), r.player_id,
    count(*), count(*) filter (where r.placement = 1), count(*) filter (where r.placement <= 8),
    sum(result_prize(r.prize_usd, r.placement, e.prize_payouts))
  from results r join events e on e.id = r.event_id
  where (p_game is null or e.game_id = p_game) and r.deleted_at is null and e.deleted_at is null and r.player_id is not null
  group by 1, 2, 3;

  insert into player_game_stats (game_id, player_id, results, wins, top8s, winnings, last_played,
    main_archetype_id, main_archetype_results, archetypes_won)
  with t as (
    select game_id, player_id, sum(results)::int results, sum(wins)::int wins, sum(top8s)::int top8s, sum(winnings) winnings
    from player_tier_stats where p_game is null or game_id = p_game
    group by 1, 2
  ), a as (
    select e.game_id, r.player_id, r.archetype_id, count(*)::int n, count(*) filter (where r.placement = 1) w, max(e.start_date) last
    from results r join events e on e.id = r.event_id
    where (p_game is null or e.game_id = p_game) and r.deleted_at is null and e.deleted_at is null and r.player_id is not null
    group by 1, 2, 3
  ), m as (
    select game_id, player_id, max(last) last_played,
      (array_agg(archetype_id order by n desc, archetype_id) filter (where archetype_id is not null))[1] main,
      coalesce(max(n) filter (where archetype_id is not null), 0) main_n,
      count(*) filter (where archetype_id is not null and w > 0)::int won
    from a group by 1, 2
  )
  select t.game_id, t.player_id, t.results, t.wins, t.top8s, t.winnings, m.last_played, m.main, m.main_n, m.won
  from t join m using (game_id, player_id);
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

-- Same columns, names and types as before, so search_items and every page keep working; reads the
-- per-game summary instead of aggregating results joined to events for every player.
create or replace view public.player_stats with (security_invoker = true) as
select p.id, p.slug, p.name, p.country,
  coalesce(sum(s.results), 0)::int as results,
  coalesce(sum(s.wins), 0)::int as wins,
  coalesce(sum(s.top8s), 0)::int as top8s,
  sum(s.winnings) as winnings,
  max(s.last_played) as last_played,
  (array_agg(s.main_archetype_id order by s.main_archetype_results desc, s.main_archetype_id)
    filter (where s.main_archetype_id is not null))[1] as main_archetype_id
from players p
left join player_game_stats s on s.player_id = p.id
where p.deleted_at is null
group by p.id;

-- Records boards for one game, top p_n each. p_major is the game's major tiers (lib/games.ts).
create or replace function public.game_records(p_game text, p_major text[], p_n int default 15)
returns table (board text, player_id uuid, value numeric)
language sql stable security invoker set search_path = public as $$
  (select 'major_wins', t.player_id, sum(t.wins)::numeric v from player_tier_stats t
    where t.game_id = p_game and t.tier = any (p_major) and t.wins > 0 group by t.player_id
    order by v desc, t.player_id limit least(greatest(p_n, 1), 100))
  union all
  (select 'major_tops', t.player_id, sum(t.top8s)::numeric v from player_tier_stats t
    where t.game_id = p_game and t.tier = any (p_major) and t.top8s > 0 group by t.player_id
    order by v desc, t.player_id limit least(greatest(p_n, 1), 100))
  union all
  (select 'winnings', s.player_id, s.winnings from player_game_stats s where s.game_id = p_game and s.winnings > 0
    order by s.winnings desc, s.player_id limit least(greatest(p_n, 1), 100))
  union all
  (select 'wins', s.player_id, s.wins::numeric from player_game_stats s where s.game_id = p_game and s.wins > 0
    order by s.wins desc, s.player_id limit least(greatest(p_n, 1), 100))
  union all
  (select 'events', s.player_id, s.results::numeric from player_game_stats s where s.game_id = p_game and s.results > 0
    order by s.results desc, s.player_id limit least(greatest(p_n, 1), 100))
  union all
  (select 'archetypes', s.player_id, s.archetypes_won::numeric from player_game_stats s where s.game_id = p_game and s.archetypes_won > 1
    order by s.archetypes_won desc, s.player_id limit least(greatest(p_n, 1), 100));
$$;
grant execute on function public.game_records(text, text[], int) to anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- 4. Card usage per game, month, format, card and archetype: card pages (card_usage) and the cards
-- index (top_cards). card_decks (the latest decks with a card) stays a live, indexed lookup.
create table if not exists public.card_usage_monthly (
  game_id text not null,
  month date not null,
  format text not null default '',
  card_id text not null,
  archetype_id uuid,
  decks int not null,       -- decks with the card in any section
  main_decks int not null,  -- decks with it outside hero, weapon and equipment sections
  main_qty int not null     -- copies across those decks
);
create index if not exists card_usage_monthly_card on public.card_usage_monthly (game_id, card_id);
create index if not exists card_usage_monthly_month on public.card_usage_monthly (game_id, month);
alter table public.card_usage_monthly enable row level security;
create policy "public read" on public.card_usage_monthly for select using (true);
grant select on public.card_usage_monthly to anon, authenticated;

create or replace function public.refresh_card_usage(p_game text default null)
returns int language plpgsql security definer set search_path = public set statement_timeout = '180s' as $$
declare v_rows int;
begin
  delete from card_usage_monthly where p_game is null or game_id = p_game;
  insert into card_usage_monthly (game_id, month, format, card_id, archetype_id, decks, main_decks, main_qty)
  with d as (
    select r.id, r.archetype_id, r.deck, e.game_id, date_trunc('month', e.start_date)::date mo, coalesce(e.format, '') f
    from results r join events e on e.id = r.event_id
    where (p_game is null or e.game_id = p_game) and r.deleted_at is null and r.deck is not null
      and e.deleted_at is null and e.start_date is not null
  ), lines as (
    select d.id, d.game_id, d.mo, d.f, d.archetype_id, c->>'card_id' card_id,
      bool_or(s->>'section' !~* 'hero|weapon|equipment') main,
      sum((c->>'qty')::int) filter (where s->>'section' !~* 'hero|weapon|equipment') qty
    from d, jsonb_array_elements(d.deck) s, jsonb_array_elements(s->'cards') c
    where c->>'card_id' is not null
    group by 1, 2, 3, 4, 5, 6
  )
  select game_id, mo, f, card_id, archetype_id, count(*), count(*) filter (where main), coalesce(sum(qty), 0)
  from lines group by 1, 2, 3, 4, 5;
  get diagnostics v_rows = row_count;
  return v_rows;
end $$;

-- Same signature and output as before.
create or replace function public.card_usage(g text, cid text)
returns table (archetype_slug text, archetype_name text, decks integer, total integer)
language sql stable set search_path = public as $$
  with u as (
    select archetype_id, sum(decks)::int n from card_usage_monthly where game_id = g and card_id = cid group by archetype_id
  )
  select a.slug, a.name, u.n, (select sum(n) from u)::int
  from u left join archetypes a on a.id = u.archetype_id
  order by u.n desc limit 10
$$;

-- Same signature and output; since now counts from the start of its month.
create or replace function public.top_cards(g text, since date default null, fmt text default null, n int default 30)
returns table (card_id text, decks int, share real, avg_qty real)
language sql stable set search_path = public as $$
  with total as (
    select sum(decks)::real t from archetype_daily
    where game_id = g and (since is null or day >= date_trunc('month', since)::date) and (fmt is null or format = fmt)
  )
  select u.card_id, sum(u.main_decks)::int, (sum(u.main_decks) / nullif(total.t, 0))::real,
    (sum(u.main_qty)::real / nullif(sum(u.main_decks), 0))::real
  from card_usage_monthly u, total
  where u.game_id = g and (since is null or u.month >= date_trunc('month', since)::date) and (fmt is null or u.format = fmt)
  group by u.card_id, total.t
  having sum(u.main_decks) > 0
  order by 2 desc limit least(greatest(n, 1), 200)
$$;

-- ---------------------------------------------------------------------------------------------
-- One call for the refresh job. Each area is its own statement, so one failing doesn't hide the others'
-- counts in sync_runs; the job calls the parts one by one.
create or replace function public.refresh_summaries(p_game text default null)
returns jsonb language plpgsql security definer set search_path = public set statement_timeout = '300s' as $$
begin
  return jsonb_build_object(
    'game_stats', refresh_game_stats(p_game),
    'archetype_daily', refresh_archetype_daily(p_game),
    'player_stats', refresh_player_stats(p_game),
    'card_usage', refresh_card_usage(p_game));
end $$;

revoke all on function public.refresh_game_stats(text) from public, anon, authenticated;
revoke all on function public.refresh_archetype_daily(text) from public, anon, authenticated;
revoke all on function public.refresh_player_stats(text) from public, anon, authenticated;
revoke all on function public.refresh_card_usage(text) from public, anon, authenticated;
revoke all on function public.refresh_summaries(text) from public, anon, authenticated;
grant execute on function public.refresh_game_stats(text) to service_role;
grant execute on function public.refresh_archetype_daily(text) to service_role;
grant execute on function public.refresh_player_stats(text) to service_role;
grant execute on function public.refresh_card_usage(text) to service_role;
grant execute on function public.refresh_summaries(text) to service_role;

-- first fill, so the rewritten player_stats, card_usage and top_cards read data straight away
select public.refresh_summaries();