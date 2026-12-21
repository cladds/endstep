-- Yu-Gi-Oh! TCG: game, tiers and formats. Inactive (hidden from navigation) until it has data.
-- DRAFT, not applied. Runs after 20261222100000_mtg.sql, which adds archetypes.format, parent_id,
-- source_key and archetype_cards. Yu-Gi-Oh! deck types use source_key (konami:deck:<key>) and keep
-- their card families ("Power Patron", "Ars Magna") in attributes.families; parent_id can later point
-- a hybrid ("Snake-Eye Fire King") at its main deck type. archetype_cards' roles are Commander-shaped
-- and Konami's "archetypes" are name families, not single cards, so nothing goes there for ygo.
insert into games (id, name, archetype_label, is_active) values ('ygo', 'Yu-Gi-Oh! TCG', 'Deck', false)
on conflict (id) do nothing;

-- Konami's own ladder: Worlds (tier 4), WCQ and YCS (tier 3), Regionals and OTS (tier 2).
insert into tiers (game_id, id, label, sort) values
  ('ygo', 'world_championship', 'World Championship', 1),
  ('ygo', 'wcq', 'World Championship Qualifier', 2),
  ('ygo', 'ycs', 'Yu-Gi-Oh! Championship Series', 3),
  ('ygo', 'regional', 'Regional Qualifier', 4),
  ('ygo', 'ots', 'OTS Championship', 5),
  ('ygo', 'online', 'Online event', 11),
  ('ygo', 'other', 'Other', 99)
on conflict do nothing;

-- TCG card pool to start. OCG and Asian-English are separate pools: add them later as
-- ('ygo', 'ocg_advanced', ...), ('ygo', 'ae_advanced', ...) rather than overloading these ids.
insert into formats (game_id, id, label) values
  ('ygo', 'advanced', 'Advanced'),
  ('ygo', 'genesys', 'Genesys')
on conflict do nothing;

-- Forbidden & Limited List statuses, used in cards.legality for ygo
insert into legality_statuses (id, label, sort, is_playable) values
  ('limited', 'Limited', 2, true),
  ('semi_limited', 'Semi-Limited', 2, true)
on conflict (id) do nothing;

-- Not here, on purpose:
-- * Team YCS (3v3) needs team entries: results per team, not per player. Left out until teams can
--   enter events; the importer skips Team YCS coverage.
