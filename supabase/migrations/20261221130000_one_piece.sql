-- One Piece Card Game: game, tiers and formats. Inactive (hidden from navigation) until it has data.
-- Tiers follow Bandai's organised play ladder, top down. 'online' is for community online events
-- (Limitless play); official online events (e.g. Online Regionals) keep their tier and set is_online.
insert into games (id, name, archetype_label, is_active) values ('op', 'One Piece Card Game', 'Leader', false)
on conflict (id) do nothing;

insert into tiers (game_id, id, label, sort) values
  ('op', 'world_championship', 'World Championship', 1),
  ('op', 'national', 'National Championship', 2),
  ('op', 'regional', 'Regional Championship', 3),
  ('op', 'treasure_cup', 'Treasure Cup', 4),
  ('op', 'store_championship', 'Store Championship', 5),
  ('op', 'flagship', 'Flagship Battle', 6),
  ('op', 'store', 'Store Tournament', 7),
  ('op', 'community', 'Community event', 10),
  ('op', 'online', 'Online event', 11),
  ('op', 'other', 'Other', 99)
on conflict do nothing;

insert into formats (game_id, id, label) values
  ('op', 'standard', 'Standard'),
  ('op', 'extra', 'Extra Regulation'),
  ('op', 'other', 'Other')
on conflict do nothing;
