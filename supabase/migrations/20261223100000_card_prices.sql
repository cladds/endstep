-- DRAFT, not applied. Card prices for deck price estimates on deck pages ("About $X on TCGplayer").
-- Synced by service role (netlify/functions/sync-card-prices.mts via scripts/sync/run.ts card-prices),
-- like cards; public read. Only sources whose terms allow showing prices: Scryfall (mtg),
-- TCGdex (ptcg), YGOPRODeck (ygo). No rows for FaB or One Piece until an allowed source exists.
create table card_prices (
  game_id text not null references games,
  key text not null,                 -- cards.id; Pokémon: the decklist printing "OBF 125" (Limitless lists carry no card id)
  usd numeric(10, 2),                -- TCGplayer market price as the source reports it
  eur numeric(10, 2),                -- Cardmarket trend where the source has one
  tcgplayer_id text,                 -- TCGplayer product id; Pokémon Mass Entry uses it ("2-509879") as names vary
  source text not null,              -- scryfall | tcgdex | ygoprodeck
  source_updated_at timestamptz,     -- when the source last refreshed the price, if it says
  synced_at timestamptz not null default now(),
  primary key (game_id, key)
);
alter table card_prices enable row level security;
create policy "public read" on card_prices for select using (true);
