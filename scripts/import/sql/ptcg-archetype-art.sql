-- Pokémon deck art: point each archetype at a card of its first icon Pokémon.
-- Only cards out by the deck's median result date (decks like Dragapult span eras); prefer ex, VSTAR, VMAX and GX, then V, then plain, then the newest.
-- Dry run: as is. Apply: scripts/import/sql/ptcg-archetype-art-apply.sql (same CTEs, inserts endstep-bot revisions).
with icon as (
  select a.id, a.name,
    (select percentile_disc(0.5) within group (order by e.start_date) from results r join events e on e.id = r.event_id where r.archetype_id = a.id) as era,
    initcap(replace(replace(split_part(a.attributes->'icons'->>0, ' ', 1), '-gmax', ''), '-', ' ')) as mon
  from archetypes a
  where a.game_id = 'ptcg' and a.deleted_at is null and a.card_id is null and jsonb_array_length(coalesce(a.attributes->'icons', '[]')) > 0
),
cand as (
  select id, name, printings, replace(printings->0->>'released', '/', '-') as released, lower(regexp_replace(name, ' (ex|vstar|vmax|v|gx)$', '', 'i')) as base, case when name ~* ' (ex|vstar|vmax|gx)$' then 2 when name ~* ' v$' then 1 else 0 end as rule_box
  from cards where game_id = 'ptcg' and 'Pokémon' = any(types)
),
pick as (
  select distinct on (i.id) i.id, i.name, i.mon, c.id as card_id, c.name as card_name
  from icon i join cand c on c.base = lower(i.mon)
  order by i.id, (c.released <= coalesce(i.era, current_date)::text) desc, c.rule_box desc, c.released desc nulls last
)
select * from pick order by name;
