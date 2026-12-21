-- News aggregator: headlines from publisher and outlet feeds, synced by service role (like videos).
-- Not wiki content, so no revisions. We keep title, link, date and a <=160 char plain-text snippet
-- from the feed itself; never full text, never images.
-- Sources are defined in lib/news-sources.ts; the sync upserts them here each run.

create table news_sources (
  id text primary key,                       -- slug from lib/news-sources.ts
  game_id text,                              -- null = multi-game outlet, items tagged by keyword
  name text not null,
  site_url text not null,
  feed_url text not null,
  is_official boolean not null default false,
  active boolean not null default true,
  -- conditional GET state, written by the sync
  etag text,
  last_modified text,
  last_status smallint,
  last_fetched_at timestamptz
);

-- game_id has no FK on purpose: news covers games not yet in `games` (mtg, lorcana, swu, ...).
create table news_items (
  id uuid primary key default gen_random_uuid(),
  source_id text not null references news_sources on delete cascade,
  game_id text,
  url text not null unique,                  -- canonical, tracking params stripped; the dedupe key
  title text not null,
  snippet text check (snippet is null or char_length(snippet) <= 160),
  published_at timestamptz not null,
  fetched_at timestamptz not null default now(),
  hidden boolean not null default false
);
create index news_items_published on news_items (published_at desc) where not hidden;
create index news_items_game_published on news_items (game_id, published_at desc) where not hidden;

alter table news_sources enable row level security;
alter table news_items enable row level security;
create policy "public read" on news_sources for select using (true);
create policy "public read" on news_items for select using (true);

-- Videos have no staff moderation (service role only, soft delete). News adds one lever: staff
-- can hide an item. Column grant keeps them to the `hidden` flag; everything else is service role.
revoke insert, update, delete on news_sources from anon, authenticated;
revoke insert, update, delete on news_items from anon, authenticated;
grant update (hidden) on news_items to authenticated;
create policy "staff hide" on news_items for update
  using (exists (select 1 from profiles where id = auth.uid() and role in ('admin', 'moderator')))
  with check (exists (select 1 from profiles where id = auth.uid() and role in ('admin', 'moderator')));
