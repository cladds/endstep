-- Seed FaB archetypes from hero cards. Goes through revisions as endstep-bot so it has
-- history like any other edit; the revisions trigger applies each one to archetypes.
--
-- type_text looks like "Royal Draconic Warrior Wizard Hero - Young":
--   before "Hero": talents and classes; after " - ": subtypes (Young, Pit-Fighter, Demon, Merchant).
-- attributes: { class: [..], talent: [..], is_young: bool, subtypes: [..] }

-- act as the service role so the trigger accepts author_id = endstep-bot
select set_config('request.jwt.claims', '{"role": "service_role"}', true);

with classes(c) as (
  select unnest(array[
    'Adjudicator', 'Assassin', 'Bard', 'Brute', 'Guardian', 'Illusionist', 'Mechanologist',
    'Merchant', 'Necromancer', 'Ninja', 'Pirate', 'Ranger', 'Runeblade', 'Shapeshifter',
    'Thief', 'Warrior', 'Wizard'
  ])
),
heroes as (
  select
    gen_random_uuid() as id,
    c.id as card_id,
    c.name,
    trim(both '-' from regexp_replace(
      translate(lower(replace(replace(c.name, '''', ''), '’', '')),
                'ðáàâäãåéèêëíìîïóòôöõøúùûüýçñ', 'daaaaaaeeeeiiiiooooooouuuuycn'),
      '[^a-z0-9]+', '-', 'g')) as slug,
    regexp_split_to_array(trim(split_part(split_part(c.type_text, ' - ', 1), 'Hero', 1)), '\s+') as pre,
    case when c.type_text like '% - %'
      then regexp_split_to_array(trim(split_part(c.type_text, ' - ', 2)), '\s+')
      else '{}'::text[] end as post
  from cards c
  where c.game_id = 'fab' and 'Hero' = any(c.types)
),
parsed as (
  select h.*,
    -- classes before "Hero", else a class named as a subtype (e.g. "Hero - Merchant")
    coalesce(
      nullif(array(select t from unnest(h.pre) t where t in (select c from classes)), '{}'),
      array(select t from unnest(h.post) t where t in (select c from classes))
    ) as cls,
    array(select t from unnest(h.pre) t where t <> '' and t not in (select c from classes)) as tal,
    'Young' = any(h.post) as young,
    array(select t from unnest(h.post) t where t not in (select c from classes)) as subs
  from heroes h
)
insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id)
select
  'archetype',
  p.id,
  jsonb_build_object(
    'id', p.id,
    'game_id', 'fab',
    'slug', p.slug,
    'name', p.name,
    'card_id', p.card_id,
    'attributes', jsonb_build_object(
      'class', to_jsonb(p.cls),
      'talent', to_jsonb(p.tal),
      'is_young', p.young,
      'subtypes', to_jsonb(p.subs)
    )
  ),
  'Seed hero from card data',
  'https://github.com/the-fab-cube/flesh-and-blood-cards',
  'b0000000-0000-4000-8000-000000000001'
from parsed p
where not exists (select 1 from archetypes a where a.game_id = 'fab' and a.slug = p.slug)
order by p.name;

select set_config('request.jwt.claims', '', true);
