-- Pokémon TCG: game, tiers and formats. Inactive (hidden from navigation) until it has data.
insert into games (id, name, archetype_label, is_active) values ('ptcg', 'Pokémon TCG', 'Deck', false)
on conflict (id) do nothing;

insert into tiers (game_id, id, label, sort) values
  ('ptcg', 'world_championship', 'World Championship', 1),
  ('ptcg', 'international', 'International Championship', 2),
  ('ptcg', 'regional', 'Regional Championship', 3),
  ('ptcg', 'special_event', 'Special Event', 4),
  ('ptcg', 'league_cup', 'League Cup', 5),
  ('ptcg', 'league_challenge', 'League Challenge', 6),
  ('ptcg', 'community', 'Community event', 10),
  ('ptcg', 'online', 'Online event', 11),
  ('ptcg', 'other', 'Other', 99)
on conflict do nothing;

insert into formats (game_id, id, label) values
  ('ptcg', 'standard', 'Standard'),
  ('ptcg', 'expanded', 'Expanded'),
  ('ptcg', 'glc', 'Gym Leader Challenge'),
  ('ptcg', 'other', 'Other')
on conflict do nothing;

-- events.is_online so paper and online results can be told apart in every game
alter table events add column if not exists is_online boolean not null default false;
