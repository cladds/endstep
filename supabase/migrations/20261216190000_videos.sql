-- Official streams and VODs, synced from channel feeds by service role (like cards).
create table video_channels (
  id text primary key,                     -- platform channel id, e.g. YouTube UC...
  game_id text not null references games,
  platform text not null default 'youtube' check (platform in ('youtube', 'twitch')),
  name text not null,
  url text not null,
  is_official boolean not null default false,
  is_active boolean not null default true
);

create table videos (
  id text primary key,                     -- platform video id
  game_id text not null references games,
  platform text not null default 'youtube',
  channel_id text references video_channels,
  title text not null,
  published_at timestamptz not null,
  kind text not null default 'video' check (kind in ('coverage', 'video', 'short')),
  event_id uuid references events on delete set null,
  thumbnail_url text,
  url text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index videos_game_published on videos (game_id, published_at desc) where deleted_at is null;
create index videos_event on videos (event_id) where event_id is not null;

alter table video_channels enable row level security;
alter table videos enable row level security;
create policy "public read" on video_channels for select using (true);
create policy "public read" on videos for select using (true);

insert into video_channels (id, game_id, platform, name, url, is_official) values
  ('UCQW-Jql3r6YlBxl1JzJmFJw', 'fab', 'youtube', 'Flesh and Blood TCG', 'https://www.youtube.com/@fabtcg', true);
