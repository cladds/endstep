# Endstep: Claude Code setup prompts

Unzip endstep.zip into the folder you want, open that folder in VS Code, start Claude Code, then paste these one at a time. Each waits for your OK before touching anything hosted.

## 1. Project and Supabase

```
Read CLAUDE.md and README.md first.

Set up this repo and connect it to my Supabase project:
1. git init, npm install, then npm install supabase --save-dev.
2. npx supabase init. Keep the existing schema: move supabase/migrations/0001_init.sql to a timestamped name the CLI accepts (e.g. 20261216000000_init.sql).
3. Tell me to run npx supabase login in my own terminal, wait, then run npx supabase link --project-ref obvrbaratzkcctwjnoop.
4. Create .env.local with:
   NEXT_PUBLIC_SUPABASE_URL=https://obvrbaratzkcctwjnoop.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp
   NEXT_PUBLIC_SITE_URL=http://localhost:3000
   SUPABASE_SERVICE_ROLE_KEY= (leave empty, send me https://supabase.com/dashboard/project/obvrbaratzkcctwjnoop/settings/api-keys)
   Do not read the file afterwards. Confirm .gitignore covers it.
5. In supabase/config.toml set site_url to https://endstep.wiki and additional_redirect_urls to http://localhost:3000/auth/callback, https://endstep.wiki/auth/callback and https://*--endstep.netlify.app/auth/callback.
6. Run npx supabase db push --dry-run, explain in plain terms what it will create, wait for my OK, then push.
7. Verify by starting the dev server and checking that the seeded FaB tiers can be read through the app's Supabase client. Then commit.
```

## 2. Discord sign-in

```
Set up Discord auth for Endstep.
1. Walk me through creating a Discord application at https://discord.com/developers/applications. The OAuth2 redirect URL is https://obvrbaratzkcctwjnoop.supabase.co/auth/v1/callback.
2. Add [auth.external.discord] to supabase/config.toml with enabled = true, client_id and secret read from env(SUPABASE_AUTH_EXTERNAL_DISCORD_CLIENT_ID) and env(SUPABASE_AUTH_EXTERNAL_DISCORD_SECRET). I'll put the values in supabase/.env myself; make sure it's gitignored.
3. Show me what npx supabase config push will change, wait for OK, then push.
4. Have me sign in locally, then give me the SQL to make my profile admin and run it after I confirm my username.
```

## 3. Netlify and the domain

```
Deploy Endstep to Netlify and put it on endstep.wiki.
1. Create a private GitHub repo called endstep and push main.
2. Using the Netlify CLI (npx netlify), log me in, create a site called endstep in team spencerjfagan, and link it to the repo with continuous deploys.
3. Set env vars on Netlify: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_SITE_URL=https://endstep.wiki. Tell me to add SUPABASE_SERVICE_ROLE_KEY myself in the Netlify UI and send the link.
4. Deploy, check the build log, open the site.
5. Add endstep.wiki and www.endstep.wiki as custom domains. Tell me exactly which DNS records to add at Porkbun (apex and www), then wait and confirm SSL is issued.
6. Trigger the sync-cards function once and confirm the cards table fills (about 5,000 FaB cards).
```

## 4. Data import pipeline

```
Read docs/DATA.md. Build the import pipeline in scripts/import/, one step at a time, committing after each and waiting for my OK before anything writes to the hosted database:
1. Migration: import_runs, player_aliases, source_key unique columns on events/results/players, events.coverage_url. Create the endstep-bot profile (role admin).
2. Seed archetypes from FaB hero cards (see step 1 of prompt 5 below, do it here instead).
3. Decklist database scraper for fabtcg.com/decklists: polite (1 req / 2s, EndstepBot user agent, robots.txt), cache raw HTML in Supabase Storage, pure parser with a unit test against a saved page. Dry run first: print what it would create for the first 3 pages.
4. Importer that turns parsed rows into revisions authored by endstep-bot with source_url, using source_key for idempotency and the matching rules in DATA.md. Unmatched heroes and possible duplicate players go to a /review/imports page.
5. Coverage standings scraper for fabtcg.com/coverage/{slug}/standings/{round}, final round only, same pattern.
6. GitHub Action running steps 3 and 5 nightly for new pages.
```

## 5. First real content tools

```
Next features for Endstep, one at a time, committing after each:
1. (Done in prompt 4) Seed archetypes from cards: every FaB card whose types include Hero becomes an archetype (slug from name, card_id linked, attributes.class and talent from types, is_young for young heroes). Do it as a migration I can review first.
2. Replace the raw id inputs on the result form with search pickers for event, player and hero.
3. Bulk result import: paste a top cut as CSV (placement, player name, hero, record, decklist url) on an event page. Unknown players get created. Everything goes through revisions.
4. Hero page stats: results count, top 8s and wins in the last 90 days.
```
