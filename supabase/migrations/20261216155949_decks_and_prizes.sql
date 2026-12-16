-- Full decklists on results, and prize payouts per event (Liquipedia style "approx. winnings").

alter table results add column deck jsonb;   -- [{ "section": "Pitch 1", "cards": [{ "qty": 3, "name": "...", "card_id": "...", "printing": "AMO007" }] }]

alter table events
  add column prize_pool numeric,             -- USD
  add column prize_payouts jsonb;            -- [{ "from": 1, "to": 1, "usd": 10000 }, { "from": 5, "to": 8, "usd": 1250 }]

-- prize for a placement: an explicit amount on the result wins, otherwise the event's payout band
create function result_prize(p_prize numeric, p_place int, p_payouts jsonb) returns numeric
language sql immutable as $$
  select coalesce(p_prize, (
    select (b->>'usd')::numeric from jsonb_array_elements(coalesce(p_payouts, '[]')) b
    where p_place between (b->>'from')::int and (b->>'to')::int limit 1));
$$;

drop view player_stats;
create view player_stats with (security_invoker = true) as
select
  p.id, p.slug, p.name, p.country,
  count(r.id)::int                                    as results,
  (count(r.id) filter (where r.placement = 1))::int   as wins,
  (count(r.id) filter (where r.placement <= 8))::int  as top8s,
  sum(result_prize(r.prize_usd, r.placement, e.prize_payouts)) as winnings,
  max(e.start_date)                                   as last_played,
  mode() within group (order by r.archetype_id)       as main_archetype_id
from players p
left join results r on r.player_id = p.id and r.deleted_at is null
left join events e on e.id = r.event_id and e.deleted_at is null
where p.deleted_at is null
group by p.id;

grant select on player_stats to anon, authenticated;
