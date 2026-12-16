# Endstep

TCG results wiki: who won what, playing what. Flesh and Blood first.

Stack: Next.js 15 (app router) on Netlify, Supabase (Postgres, Auth via Discord, RLS).

## Setup

1. Supabase project, then run `supabase/migrations/0001_init.sql`.
2. Supabase Auth > Providers > Discord: add the Discord app's client id and secret.
   Redirect URL: `https://endstep.wiki/auth/callback` (and the Netlify preview URL).
3. Copy `.env.example` to `.env.local` and fill in the values. Set the same in Netlify.
4. `npm install && npm run dev`
5. Make yourself admin: `update profiles set role = 'admin' where username like 'yourname%';`

## How edits work

All writes go into `revisions`. Autoconfirmed users (10 accepted edits) and up go live
immediately; others wait in `/moderation`. Approved revisions are applied by
`apply_revision()` in the database, so the app never writes wiki tables directly.

## Card data

`netlify/functions/sync-cards.mts` runs daily and upserts the open
the-fab-cube dataset into `cards`. Needs `SUPABASE_SERVICE_ROLE_KEY`.

## Next up

- Pickers for player / event / hero on the result form (currently raw ids)
- Bulk result import (CSV paste for a whole top cut)
- Hero meta share and player stats views
- Affiliate buy links on decklists
