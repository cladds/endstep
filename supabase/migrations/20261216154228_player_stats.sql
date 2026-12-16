-- One row per player with career totals, for the players index and leaderboards.
-- security_invoker so it follows the same RLS as the tables underneath (public read).
create view player_stats with (security_invoker = true) as
select
  p.id, p.slug, p.name, p.country,
  count(r.id)::int                                    as results,
  (count(r.id) filter (where r.placement = 1))::int   as wins,
  (count(r.id) filter (where r.placement <= 8))::int  as top8s,
  sum(r.prize_usd)                                    as winnings,
  max(e.start_date)                                   as last_played,
  mode() within group (order by r.archetype_id)       as main_archetype_id
from players p
left join results r on r.player_id = p.id and r.deleted_at is null
left join events e on e.id = r.event_id and e.deleted_at is null
where p.deleted_at is null
group by p.id;

grant select on player_stats to anon, authenticated;
