-- Applies ptcg-archetype-art.sql as endstep-bot revisions (live on insert).
begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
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
insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id)
select 'archetype', a.id, (to_jsonb(a) - 'created_at' - 'updated_at') || jsonb_build_object('card_id', p.card_id),
       'Deck art: ' || p.card_name, 'https://github.com/PokemonTCG/pokemon-tcg-data', 'b0000000-0000-4000-8000-000000000001'
from pick p join archetypes a on a.id = p.id;
commit;
