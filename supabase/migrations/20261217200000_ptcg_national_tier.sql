-- Pokémon national championships (Japan, Indonesia, Malaysia and other national-level events).
insert into tiers (game_id, id, label, sort) values ('ptcg', 'national', 'National Championship', 3)
on conflict do nothing;
