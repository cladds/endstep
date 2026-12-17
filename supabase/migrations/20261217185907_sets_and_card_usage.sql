-- Sets, and card usage from tournament decklists. Synced by service role like cards; public read.
create table sets (
  game_id text not null references games,
  id text not null,                -- printed set code (FaB "SFA", Pokémon ptcgo code "DLR")
  name text not null,
  series text,
  released_on date,
  card_count int,
  logo_url text,
  symbol_url text,
  url text,                        -- official product or gallery page
  attributes jsonb not null default '{}',
  synced_at timestamptz not null default now(),
  primary key (game_id, id)
);
alter table sets enable row level security;
create policy "public read" on sets for select using (true);

-- "which decks play this card": containment lookups on the decklist jsonb
create index results_deck_gin on results using gin (deck jsonb_path_ops) where deck is not null and deleted_at is null;

-- Decklists that include a card, with event, archetype and player.
create or replace function public.card_decks(g text, cid text, n int default 24)
returns table (result_id uuid, placement int, event_slug text, event_name text, start_date date, archetype_slug text, archetype_name text, player_slug text, player_name text, qty int)
language sql stable set search_path = public as $$
  select r.id, r.placement, e.slug, e.name, e.start_date, a.slug, a.name, p.slug, p.name,
         (select sum((c->>'qty')::int) from jsonb_array_elements(r.deck) s, jsonb_array_elements(s->'cards') c where c->>'card_id' = cid)::int
  from results r
  join events e on e.id = r.event_id and e.deleted_at is null and e.game_id = g
  left join archetypes a on a.id = r.archetype_id
  left join players p on p.id = r.player_id
  where r.deleted_at is null and r.deck is not null
    and r.deck @> jsonb_build_array(jsonb_build_object('cards', jsonb_build_array(jsonb_build_object('card_id', cid))))
  order by e.start_date desc nulls last, r.placement nulls last
  limit least(greatest(n, 1), 200)
$$;

-- How many decklists run a card, and with which archetypes.
create or replace function public.card_usage(g text, cid text)
returns table (archetype_slug text, archetype_name text, decks int, total int)
language sql stable set search_path = public as $$
  with d as (
    select r.archetype_id from results r join events e on e.id = r.event_id and e.deleted_at is null and e.game_id = g
    where r.deleted_at is null and r.deck is not null
      and r.deck @> jsonb_build_array(jsonb_build_object('cards', jsonb_build_array(jsonb_build_object('card_id', cid))))
  )
  select a.slug, a.name, count(*)::int, (select count(*) from d)::int
  from d left join archetypes a on a.id = d.archetype_id
  group by a.slug, a.name order by count(*) desc limit 10
$$;

-- Most played cards across decklists: share of decks running the card, average copies.
create or replace function public.top_cards(g text, since date default null, fmt text default null, n int default 30)
returns table (card_id text, decks int, share real, avg_qty real)
language sql stable set search_path = public as $$
  with d as (
    select r.id, r.deck from results r join events e on e.id = r.event_id
    where r.deleted_at is null and r.deck is not null and e.deleted_at is null and e.game_id = g
      and (since is null or e.start_date >= since) and (fmt is null or e.format = fmt)
  ), total as (select count(*)::real t from d),
  lines as (
    select d.id, c->>'card_id' as card_id, sum((c->>'qty')::int) as qty
    from d, jsonb_array_elements(d.deck) s, jsonb_array_elements(s->'cards') c
    where c->>'card_id' is not null and s->>'section' !~* 'hero|weapon|equipment'
    group by 1, 2
  )
  select l.card_id, count(*)::int, (count(*) / nullif(total.t, 0))::real, avg(l.qty)::real
  from lines l, total group by l.card_id, total.t
  order by count(*) desc limit least(greatest(n, 1), 200)
$$;

grant execute on function public.card_decks(text, text, int) to anon, authenticated;
grant execute on function public.card_usage(text, text) to anon, authenticated;
grant execute on function public.top_cards(text, date, text, int) to anon, authenticated;
