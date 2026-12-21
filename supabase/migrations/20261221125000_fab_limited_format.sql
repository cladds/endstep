-- "Limited" for FaB events that mix sealed and draft rounds (most Callings on a set's release weekend),
-- or are limited without saying which.
insert into formats (game_id, id, label) values ('fab', 'limited', 'Limited') on conflict do nothing;
