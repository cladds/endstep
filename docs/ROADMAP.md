# Endstep roadmap: competitive analytics, then more games

Endstep is the record of paper competitive play: who won, what they played, what they earned,
and how every round went. Online play data is useful context, but the core is sanctioned events.

Phases are ordered by value and by what the data already supports.

---

## Phase 1: Match data (Flesh and Blood)

Everything else in this plan needs round-by-round results.

### 1.1 Import Swiss and top cut matches
- Source: fabtcg.com coverage, `results/<round>/` pages (pairings, winner, hero for each side).
- Write to the existing `matches` table, one row per pairing:
  `event_id, stage ('swiss' | 'top_cut'), round, table_no, player_a, player_b, archetype_a, archetype_b, winner, score`.
- `winner` null with both players set = draw. `player_b` null = bye (excluded from all rates).
- Add `matches.source_key` (unique, `fabtcg:match:<coverage-slug>:<round>:<table>`) so reimports are idempotent.
- Add `matches.result text check (result in ('a','b','draw','bye'))` so draws are explicit rather than inferred.
- Archetype per side comes from the final standings hero for that player at that event.
- Matches go through `revisions` like everything else (kind `match`). Batch per event.

### 1.2 Derived tables (views or nightly materialised views)
- `hero_matchups`: game, format, period, archetype_x, archetype_y, wins, losses, draws.
  Mirror rows so lookups are one direction. Exclude mirror matches from overall win rate.
- `hero_performance`: per archetype per format per period:
  field share (players registered), day 2 / top cut conversion, top 8 share, win rate (non-mirror),
  `conversion = top8_share / field_share` ("over-performing" when above 1).
- `player_head_to_head`: player pair, wins each, draws, last met (event).
- Refresh: `refresh materialized view concurrently` after each import, from the import script.

### 1.3 Pages
- **Meta page v2** (`/fab/meta`): add field share, win rate with a 95% confidence interval,
  conversion rate, and sample size. Hide rates under 30 matches or show them greyed.
- **Matchup matrix** (`/fab/matchups`): heroes x heroes grid, coloured by win rate, cell shows
  win rate and n. Filters: format, period, tier. Click a cell for the list of matches.
- **Hero page**: "Best and worst matchups" table, win rate trend by quarter, field share trend.
- **Event page**: round-by-round tab (pairings per round, searchable), field breakdown by hero,
  conversion from field to top 8.
- **Player page**: full match history per event, record per hero played, head-to-head search
  (`/players/<a>/vs/<b>`), most-faced opponents.

### 1.4 Ratings
- Glicko-2 rating per player per game, from sanctioned matches only, recomputed nightly.
- Store as `player_ratings (game_id, player_id, rating, deviation, matches, updated_at)`.
- Player leaderboard sortable by rating (show only players with deviation under a threshold).
- Make clear it is an Endstep rating, not an official ranking.

---

## Phase 2: Decks and cards

### 2.1 Full decklists
- Finish importing card lists from the fabtcg decklist archive into `results.deck`.
- Decklist pages already exist. Add a deck compare view (two lists side by side, diff).

### 2.2 Card analytics
- `card_usage`: per card per archetype per period: % of lists playing it, average copies.
- **Card impact**: for each card in a hero's lists, top 8 rate with vs without the card.
  Only meaningful once lists cover more than the top 8; label sample sizes honestly.
- **Card pages** (`/fab/cards/<slug>`): art, text, which heroes play it, usage trend,
  buy links (existing `/go` redirect).
- **Core and flex**: per hero, cards in 90%+ of lists (core) vs the rest (flex). Feeds a
  "typical list" on the hero page.

### 2.3 Sideboards
- Keep `section` in the deck JSON (`main`, `equipment`, `sideboard`). Show sideboard usage per
  hero alongside the matchup matrix.

---

## Phase 3: Live and community

- **Live coverage**: during a Calling, Pro Tour or Worlds, poll the coverage pages every few
  minutes (polite rate) and show live standings and pairings on the event page.
  Scheduled Netlify function, only active for events marked `is_live`.
- **VODs**: `matches.vod_url` already exists. Let editors attach YouTube links to matches,
  show a VOD badge on matches and players. Event pages list all VODs.
- **Tier list maker**: users drag heroes into tiers, save and share as an image or link.
  Stored per profile. A community average tier list per format.
- **Predictions**: pick the top 8 or winner before a major event; leaderboard of predictors.
- **Teams**: team pages already exist. Add a team leaderboard (combined winnings, top 8s,
  results this season).

---

## Phase 4: More games

The schema is already per-game (`games`, per-game `formats`, `tiers`, `archetypes`, legality).
The work is mostly source adapters and archetype classification.

### 4.1 Schema changes
- `cards`: move game-specific stats into `attributes jsonb` (FaB pitch/power/defense,
  Pokémon HP/type/stage, One Piece cost/power/counter/colour, Lorcana ink/strength/willpower/lore).
  Keep `name`, `types`, `set_code`, `image_url`, `printings` as shared columns.
- `games`: add `card_source`, `colour` (brand accent per game), `archetype_rule`
  (`hero_card` | `leader_card` | `signature_cards` | `manual`).
- `archetypes`: add `signature_cards jsonb` for rule-based classification and `parent_id`
  for variants (e.g. "Charizard ex" > "Charizard ex / Pidgeot ex").
- `events`: `prize_currency` with `prize_payouts` stored in the original currency and
  converted to USD for totals at the event date.
- `players`: unchanged. One person page across all games, with a per-game tab.
  Liquipedia-style cross-game careers are a differentiator.

### 4.2 Archetype classification
- `hero_card` (FaB): the deck's hero. Done.
- `leader_card` (One Piece, Star Wars Unlimited, Riftbound legend): the leader/base pair.
- `signature_cards` (Pokémon, Lorcana, Magic): ordered rules, first match wins:
  `{ "requires": ["Charizard ex", "Pidgeot ex"], "min_copies": 2 }`. Unmatched lists go to
  a review queue for editors to name.
- Classification runs in the importer and can be re-run when rules change.

### 4.3 Source adapter interface
Each source lives in `scripts/import/sources/<source>.ts` and exports:

```ts
type Source = {
  id: string;                         // 'fabtcg', 'melee', 'rk9', ...
  games: string[];
  listEvents(since: string): Promise<SourceEvent[]>;
  standings(event: SourceEvent): Promise<SourceStanding[]>;
  rounds?(event: SourceEvent): Promise<SourceMatch[]>;
  decklist?(standing: SourceStanding): Promise<DeckSection[]>;
  prizes?(event: SourceEvent): Promise<Payout[]>;
};
```

A shared writer (`scripts/import/write.ts`, built from `lib/import/core.ts`) does player
matching, archetype classification, dedupe by `source_key`, and emits revision SQL.
All existing FaB importers get folded into a `fabtcg` adapter.

Rules for every adapter: respect robots.txt and terms, identify the client, at most one
request every 2 to 4 seconds, cache raw pages locally, never republish a source's original
writing. Facts (placings, records, card lists) are what we store.

### 4.4 Candidate games and sources (check terms before building each)
| Game | Organised play results | Cards |
|---|---|---|
| Pokémon TCG | RK9 (official standings and lists), Play! Pokémon | Pokémon TCG API |
| One Piece | Bandai event results, community TO platforms | community card DB |
| Disney Lorcana | Melee.gg, Ravensburger OP | Lorcast API |
| Star Wars Unlimited | Melee.gg | SWU-DB API |
| Riftbound | Riot OP announcements, TO platforms | community card DB |
| Magic | Melee.gg, Wizards event coverage | Scryfall |

Suggested order: Star Wars Unlimited or Lorcana first (Melee.gg covers both, smaller and
less served), then Riftbound (new game, little existing coverage), then One Piece and Pokémon.

### 4.5 Front end
- Game switcher in the header; `/[game]/...` routes already exist.
- Homepage becomes per-game with a cross-game "this weekend" strip.
- Per-game accent colour from `games.colour`; brand stays flat colour.

---

## Order of work
1. Match import for FaB coverage events, `matches` schema additions.
2. Matchup matrix, meta v2 (win rate, conversion), event rounds tab.
3. Head-to-head and player match history.
4. Card lists import, card pages, card usage.
5. Ratings.
6. `cards.attributes` migration, adapter interface, fold FaB importers into it.
7. First new game.
8. Live coverage, VODs, tier list maker.

---

## Pokémon TCG: status

- Migration `20261216180000_pokemon.sql`: game `ptcg` (inactive until it has data), tiers, formats,
  and `events.is_online` for every game.
- Cards: `scripts/sync/pokemon-cards.ts` from the open pokemon-tcg-data repo (MIT). Row per printing;
  `attributes.set_code` + `number` match Limitless decklists.
- Results, source 1: Limitless platform API (`scripts/import/sources/limitless.ts`). No key, 50 requests
  per 5 minutes, cached in `.scrape/limitless/`. Gives standings, record, deck archetype, full decklist
  and all pairings. Mostly community and online events: import with `is_online` set and keep online
  results out of the main meta by default (separate "online meta" view).
- Results, source 2 (needed for Regionals, Internationals, Worlds): official standings and lists.
  Check RK9's terms first, then write a browser-worker parser like `parsers/fabtcg.js`.
- Archetypes: take Limitless deck ids/names directly (`deck.id`, `deck.name`) as `archetypes`
  rows for ptcg; icons give the deck art. Sanctioned event lists from other sources get classified
  against those.
- Next: importer that turns a cached Limitless tournament into events, players, results (with
  deck) and matches revisions, using the shared writer.

---

## Edge features (from the December 2026 survey of results and meta sites)

Ranked by impact against effort. Items already in the phases above are not repeated.

1. **Programmatic pages**: player x game, hero x format x season, card x hero, player vs player,
   "winners of <event series>" lists. Many indexable pages per entity from data we already hold.
2. **One person, all games**: a single person page linking per-game results, with a Discord claim
   flow and alias merging. No incumbent links a player across games.
3. **Source and history on every fact**: show `revisions.source_url` and the edit history next to
   results and payouts. Official sources disagree with each other; provenance builds trust.
4. **Historical archive backfill**: mirror old coverage (2019 to 2023) in structured form while it
   is still reachable through archives.
5. **Follow alerts**: follow a player, hero or event; Discord DM or email after each import.
6. **Embeddable widgets**: player card, event top 8 and hero snippet as iframes and share images,
   for streamers and organisers. Earns backlinks.
7. **Open data**: documented read API (PostgREST with rate limits) and nightly CSV dumps under
   CC BY-SA, with attribution back to the page.
8. **Deck prices**: price per decklist, price history, budget swaps, alongside the TCGplayer
   mass-entry buy button.
9. **Team leaderboard** by season (winnings, top 8s, results).
10. **Pick'em and bracket predictor** for majors, using matchup data.

Next game after Pokémon: Riftbound (large and growing, results scattered across several sites,
no full standings, careers or earnings anywhere; legend-based archetypes are easy to classify).
One Piece is bigger but already well served.

---

## One-stop plan (December 2026 planning session)

Goal: one place to look up anything competitive for a game. That means its meta, players and
winnings, events past and upcoming, streams and VODs, news, sets and cards, and where to buy.
Every game gets the same set of pages; a game goes live when it has a real data source for
at least results and cards.

### Pillars: what we have, and what we still need

| Pillar | Have | Need (must) | Later |
|---|---|---|---|
| Meta | Share of top 8s by format, period and tier; change against the previous period | Conversion rate (field share to top 8 share), matchup matrix from pairings, "online" vs "paper" toggle | Tier list maker, meta snapshots per set release |
| Decks | Winning lists, deck browser, buy via TCGplayer mass entry | Average or "consensus" list per archetype, deck price, card counts across all lists of an archetype | Budget swaps, deck diff between two lists |
| Players | Liquipedia-style pages, winnings, teams | Earnings leaderboard per game and across games, head-to-head, match history, one person across games | Ratings, follow alerts |
| Events | Results, side events, prize tables, other years | **Upcoming calendar** with dates, location, format and registration link; event status (upcoming, live, finished); live standings links | Pick'em, bracket predictor |
| Watch | Official channel VODs, linked to events | **Live now** strip (Twitch and YouTube live), more channels per game, VOD per match with timestamps | Clips, creator pages |
| News | Nothing | **News feed**: official announcements, ban and restricted list changes, set releases, auto "X wins Y" posts from imports | Our own write-ups |
| Sets and cards | FaB card data in the database, Pokémon sync ready | **Set pages** (release date, card list, legality), **card pages** (image, text, formats, play rate in top decks, price, buy links) | Spoiler tracker, price history |
| Where to buy | TCGplayer links via /go, Cardmarket and CardNexus ready | Price on card and deck pages, region-aware market (TCGplayer US, Cardmarket EU) | Store finder |

### Site structure (every game)

`/<game>`: game hub (live now, next big event, latest winners, meta snapshot, newest set, news)
then Events (past and upcoming), Meta, Decks, <archetype label>, Cards and Sets, Watch, News.
Players and Teams stay global. The root homepage becomes a cross-game "this week" page once
two games are live.

### Order of work

1. Pokémon live: Limitless paper events (crawl running), card sync, archetype icons as deck art.
2. Upcoming events calendar (FaB from the official event locator, Pokémon from Limitless upcoming).
3. Set and card pages with prices and buy links (FaB and Pokémon data already held).
4. News feed: official RSS and blogs per game, plus auto result posts.
5. Live now strip for Watch, plus channels per game.
6. Meta v2 (conversion, matchups) once match imports land.
7. One Piece (onepiece.limitlesstcg.com plus punk-records cards), then Cyberpunk (Deckodex
   cards, Melee results once we have access). Naruto stays hidden until its 2027 launch.
