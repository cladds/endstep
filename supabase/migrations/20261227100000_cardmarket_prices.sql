-- Cardmarket prices (EUR) for Flesh and Blood, from Cardmarket's public daily files
-- (price_guide_16.json + products_singles_16.json; written OK from Cardmarket). Synced daily by service role
-- (netlify/functions/sync-fab-prices.mts via scripts/sync/run.ts fab-prices), like cards; public read.
-- Only products matched to one of our cards are stored (by name and pitch, see lib/prices.ts).
-- Not wiki content: no revisions.
-- Named cardmarket_prices, not card_prices: card_prices (20261223100000) already exists on the hosted
-- project, keyed (game_id, key), and deck pages read it for TCGplayer estimates.
create table cardmarket_prices (
  cardmarket_id bigint not null,     -- Cardmarket idProduct (one per printing/version on Cardmarket)
  foil boolean not null,
  game_id text not null default 'fab' references games,
  card_id text not null,             -- cards.id (game_id, card_id)
  trend numeric(10, 2),
  avg numeric(10, 2),
  low numeric(10, 2),
  avg7 numeric(10, 2),
  avg30 numeric(10, 2),
  currency text not null default 'EUR',
  updated_on date,                   -- price guide createdAt (Cardmarket's build date)
  primary key (cardmarket_id, foil)
);
create index cardmarket_prices_card on cardmarket_prices (game_id, card_id);
alter table cardmarket_prices enable row level security;
create policy "public read" on cardmarket_prices for select using (true);
-- no insert/update/delete policies: only the service role (which bypasses RLS) writes
