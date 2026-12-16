# Endstep (endstep.wiki)

Community-edited TCG results wiki, Liquipedia style: who won what, playing what.
Flesh and Blood first, schema is multi-game from day one. Ad and affiliate funded later.

## Stack
- Next.js 15 app router, TypeScript, plain CSS (app/globals.css)
- Supabase: Postgres, Auth (Discord only), RLS. Project ref `obvrbaratzkcctwjnoop`, region eu-west-2
- Netlify hosting, team `s-f-afy8qgc`, project `endstep-557` (endstep.netlify.app was taken). Repo github.com/cladds/endstep (public). Scheduled function `netlify/functions/sync-cards.mts`
- Domain endstep.wiki registered at Porkbun

## Data model rules
- Public read on everything. Clients NEVER write wiki tables directly.
- All edits insert into `revisions` with a full row snapshot in `data` (must include `id`).
- Trigger sets status: autoconfirmed and above go live, `user` role waits for /moderation.
- `apply_revision()` upserts approved snapshots into the target table. Soft delete via `deleted_at`.
- `cards` is synced from the-fab-cube dataset by service role only.
- `archetypes` = "playing what" (FaB hero, MTG archetype etc). `games.archetype_label` names it per game.
- Tiers and formats are per-game lookup tables keyed (game_id, id).

## Brand, money, data
- Brand rules and tokens: brand/BRAND.md. CSS variables in app/globals.css. Flat colour only, no gradients.
- Monetisation plan: docs/MONETISATION.md. Affiliate links only via /go and BuyLinks; ads only via AdSlot. Never in results tables.
- Data population plan: docs/DATA.md. Imports go through revisions as the endstep-bot profile with source_url.

## Conventions
- Migrations live in supabase/migrations, created with `npx supabase migration new <name>`.
- Never read `.env.local`. Leave secret values empty and tell Spencer where to get them.
- Before anything touches the hosted Supabase project or Netlify production, say what will change and wait for OK.
- Spencer prefers terse replies, targeted edits over rewrites, no em dashes.
