-- FaB set releases as format changes, from our own sets table: booster sets only (190+ cards, not
-- History Packs, dated). Goes through revisions as endstep-bot so each row has history; the revisions
-- trigger applies them. Ids are derived from the set code, so running this twice adds nothing.
-- Separate from 20261223150000 because the new entity_kind value can't be used in the transaction
-- that adds it.

-- act as the service role so the trigger accepts author_id = endstep-bot
select set_config('request.jwt.claims', '{"role": "service_role"}', true);

with s as (
  select md5('format_change:release:' || game_id || ':' || id)::uuid as cid, game_id, id, name, released_on, url
  from sets
  where game_id = 'fab' and released_on is not null and coalesce(card_count, 0) >= 190 and name not ilike 'History Pack%'
)
insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id)
select
  'format_change',
  s.cid,
  jsonb_build_object(
    'id', s.cid,
    'game_id', s.game_id,
    'format', null,
    'kind', 'release',
    'title', s.name,
    'announced_on', null,
    'effective_on', s.released_on,
    'url', s.url,
    'cards', '[]'::jsonb
  ),
  'Seed set release from the sets table',
  coalesce(s.url, 'https://fabtcg.com/en/products/'),
  'b0000000-0000-4000-8000-000000000001'
from s
where not exists (select 1 from format_changes f where f.id = s.cid)
order by s.released_on;

select set_config('request.jwt.claims', '', true);
