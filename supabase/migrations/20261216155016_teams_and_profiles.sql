-- Richer player profiles (Liquipedia style) and teams with roster history.

alter table players
  add column photo_url text,
  add column born_on date,
  add column alternate_ids text,                 -- other handles, comma separated
  add column status text not null default 'active'
    check (status in ('active', 'inactive', 'retired', 'deceased'));

alter table teams
  add column short_name text,
  add column country char(2),
  add column logo_url text,
  add column founded_on date,
  add column disbanded_on date;

alter table team_members
  add column role text not null default 'player'
    check (role in ('player', 'captain', 'coach', 'manager', 'content', 'other'));

create index on team_members (player_id);
create index on team_members (team_id);
