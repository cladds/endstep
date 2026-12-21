# Endstep data plan: how the wiki gets populated

Goal at launch: every major FaB event from 2022 onward with full standings, top 8 placings,
heroes and decklist links, and a player page for everyone who made a top 8. Empty wikis get no
editors, so the bot does the boring bulk and people do the stories, corrections and local events.

## Sources, in priority order

| # | Source | What it gives | Method | Notes |
|---|---|---|---|---|
| 1 | the-fab-cube/flesh-and-blood-cards (GitHub) | Every card, hero, set, legality | Nightly sync (done: netlify/functions/sync-cards.mts) | Open dataset |
| 2 | fabtcg.com/coverage/{slug}/standings/{round} | Full Swiss standings for big events: rank, player, hero, wins, incl. dropped players | Scraper | Hundreds of rows per event. Page says GEM is the final record, so mark as "coverage" until checked |
| 3 | fabtcg.com/decklists | Top-ranked decklists: country, date, player, event, format, hero, final rank | Scraper, paginated back to 2022 | Gives final top 8 placings, player country and decklist links |
| 4 | Official FaB YouTube channel | Feature match and top 8 VODs | YouTube Data API v3 (free key) | Match by event name in title, store as links kind=vod |
| 5 | fabtcgmeta.com | ~370 events incl. Sunday Showdowns, meta splits | Ask first, do not scrape | Pitch a partnership: they link to us for history, we link to them for meta |
| 6 | Community | Local events, ProQuests, Skirmishes, store champs, corrections | CSV paste importer + edit form | Source URL required on every result |
| 7 | Fabrary | Deck pages | Links only | Users paste Fabrary URLs into decklist_url |

Ask before scraping at scale: email LSS (organised play / community team) saying what Endstep is,
that it links back to official coverage on every page, and asking if they're fine with a polite
scraper or would rather share a feed. Same email to fabtcgmeta. A yes in writing beats a grey area.

## Scraper rules

- Node script in `scripts/import/`, runs locally or as a scheduled GitHub Action. Not in the web app.
- 1 request every 2 seconds, custom User-Agent `EndstepBot/0.1 (+https://endstep.wiki/bot)`, respect robots.txt.
- Cache every raw page in Supabase Storage (`raw/{source}/{path}.html`) so re-parsing never re-fetches.
- Parsers are pure functions: HTML in, typed rows out. Unit test each against a saved page.
- Idempotent: every imported row carries a `source_key` (e.g. `fabtcg:calling-osaka-2024:standings:9:rank:12`). Re-running updates, never duplicates.

## Into the database

All imports go through `revisions`, authored by a bot profile `endstep-bot` (role admin), with
`source_url` set. That keeps one history for bot and human edits and makes any bad import revertable.

Schema additions (one migration):

- `import_runs` (id, source, started_at, finished_at, pages, rows, errors jsonb)
- `source_key text unique` on events, results, players
- `player_aliases` (player_id, alias, country) for name matching
- `events.coverage_url`, `events.is_verified` already exists

## Matching

- **Events:** slug from the coverage URL. Tier from name prefix (Calling, Battle Hardened, Pro Tour, Nationals, World Championship, Showdown).
- **Heroes:** match hero text to `archetypes` by normalised name. Young and adult heroes are separate archetypes. Unknown hero text goes to a review list, never auto-created.
- **Players:** normalise (lowercase, strip accents, collapse spaces). Match on name + country. Exact match = link. Same name, different country = new player plus a "possible duplicate" flag for moderators. Editors merge via a merge revision that repoints results.
- **Placings:** standings give Swiss rank and wins. Decklist database gives final top 8 rank. Final placing = top 8 rank where present, else Swiss rank.

## Order of work

1. Seed heroes from cards (archetypes migration).
2. Decklist database scraper: backfill all pages. Creates events, top 8 players, results with decklists.
3. Coverage standings scraper: for each known big event, find the final standings round and fill the full field.
4. YouTube VOD linker.
5. CSV paste importer for the community.
6. Nightly job: check decklists page 1 and new coverage slugs, import anything new.

## Quality

- Bot rows show "Imported from official coverage" with the source link until a human ticks verified.
- A `/review/imports` page lists unmatched heroes, possible duplicate players and events missing a top 8.
- Never import personal data beyond what the official pages publish (name, country, hero, results).
- Takedown: any player can ask for their name to be removed or anonymised; honour it fast.

## Scraping with the browser worker

Sources that need a real browser session are read by a worker running in a Chrome tab on that
site, fed by a local job queue. Nothing runs in parallel; the worker waits 4 seconds between pages
(`localStorage.scrapeDelay` to change) and backs off for 5 minutes on 403 or 429.

1. `node scripts/scrape/server.mjs` (queue on http://localhost:8787, data in `.scrape/`, git-ignored)
2. Seed jobs: `node scripts/scrape/server.mjs seed <type> urls.json` (types are the keys of
   `scripts/scrape/parsers/<site>.js`; parsers queue follow-on pages themselves)
3. In a tab on the site, run:
   `fetch('http://localhost:8787/worker.js?site=fabtcg').then(r => r.text()).then(c => (0, eval)(c))`
4. `node scripts/scrape/server.mjs status` for progress. Results are `.scrape/<type>.jsonl`.
   Stop the worker with `window.__scrape.stop = true`.

Importers read the jsonl files and emit revision SQL as usual.

## Scheduled jobs (Netlify functions)

All jobs log to `sync_runs`; staff see the latest run per job and the data health checks on `/stats`.
Routine syncs publish straight through endstep-bot revisions (with source_url). One-off backfills and
new sources still get a dry run and a review first.

| Job | Schedule | What it does |
|---|---|---|
| `sync-cards` | daily | FaB cards and sets from the-fab-cube, hero legality, search index refresh |
| `sync-pokemon-cards` | daily | New Pokémon sets, and cards of sets released in the last 45 days |
| `sync-limitless` | hourly | Pokémon upcoming events, then standings for one finished event per run (last 60 days) |
| `sync-magicgg` | every 6 hours (GitHub Actions) | Magic premier events found on magic.gg (Pro Tour, Worlds, Spotlight, Regionals with standings there, Arena Championship) that started in the last 120 days: standings, round results, decklists. Live events refresh each run. 3s between requests, pages cached in `.scrape/mtg`. `MAGICGG_IMPORT=off` (repo variable) stops it. Dry run: `scripts/sync/run.ts sync-magicgg --dry-run` |
| `sync-videos` | hourly | Official channel uploads, linked to events |
| `weekly-digest` | Mondays 08:00 UTC | Staff summary to Discord (needs `DISCORD_DIGEST_WEBHOOK`) |

FaB results, decklists and upcoming events come from fabtcg.com, which we only read through a
browser tab (see the scraper section above), so they need a periodic manual catch-up session.

## Hero art

Square faces (96 and 192 px) and 900x300 banners for every Flesh and Blood hero, cut from one
canonical printing (standard foiling, regular art, no promo, Marvel or alt-art) by
`scripts/art/crop-archetypes.ts`. LSS's "Terms of Use for Game and Studio Assets and IP" allow
card images for card databases and fan sites that earn through ads, provided "© Legend Story Studios"
is shown (it's in the footer). The permission can be revoked, and LSS bars commercial entities from
running third-party apps. Pokémon scans are not copied, because nobody grants rights to them:
they stay hotlinked and `HeroFace` crops them in CSS.

- Local: `node --experimental-strip-types scripts/art/crop-archetypes.ts` writes `public/art/`
  (gitignored) and `lib/art-manifest.json`. Set `NEXT_PUBLIC_ART_BASE=/art`.
- Production: apply `supabase/migrations/20261223161000_art_bucket.sql` (public bucket `art`), then
  run with `--upload` (needs `SUPABASE_SERVICE_ROLE_KEY`). Commit the manifest and set
  `NEXT_PUBLIC_ART_BASE=https://obvrbaratzkcctwjnoop.supabase.co/storage/v1/object/public/art` in Netlify.
- Re-run after a new hero is added. Until then that hero falls back to the CSS crop.
- Use `storedBanner(scan)` from `lib/art.ts` for banners (event headers, deck pages).
