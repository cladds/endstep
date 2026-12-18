# Player profile claims, Discord link, then games and events

Goal: a player can claim their Endstep player page, get it verified by a mod, and earn a badge
on the site and a role in the Endstep Discord. Login is already Discord-only, so every Endstep
account already has a `profiles.discord_id`. The Discord link is free; the hard part is proving
that a Discord account belongs to the person behind a player page.

---

## 1. Claim flow (user side)

1. Signed in, on `/players/<slug>`, the user clicks **Claim this profile**.
2. `/players/<slug>/claim` shows a one-time code (`ENDSTEP-7KQ2`) and the proof methods for
   the games that player has results in. The user needs one proof that passes.
3. The user submits. The claim goes to **Claims** in /moderation, and the page shows
   "Claim pending" to that user only.
4. A mod approves or rejects with a reason. On approval the user gets a notice on the site, and a
   DM if they're in the Discord, and the player page shows the badge.

One open claim per player. One approved owner per player. A profile can own exactly one player
(people are one page across games). Mods can revoke a claim.

## 2. Proof methods (ranked strongest first)

A mod decides. The methods are evidence, not automatic checks, except where noted.

| Method | Games | How | Auto-checkable |
|---|---|---|---|
| Code in a public profile they control | Any | Put the code in the bio of an account already linked on their player page (X, YouTube, Twitch, Bluesky), or a page linked from it | Yes, fetch the URL and look for the code |
| Code in a deck they own | FaB | Put the code in the name or notes of a public Fabrary deck under their Fabrary name | Yes, if the Fabrary name matches the player's handle |
| Official account screenshot | FaB: GEM profile with GEM ID. Pokémon: Play! Pokémon profile with player ID | Upload a screenshot showing name + ID, with the code written on paper in shot. Players can crop out anything they like except name, ID and code | No, mod checks the name and ID against `players.gem_id` or our records |
| Event knowledge | Any | Answer two questions about their own events that aren't on Endstep (table number, round 1 opponent, a deck card we don't list). Questions come from data we hold but don't publish | Partly |
| Vouch | Any | A Judge / TO or a verified player from the same local scene vouches in Discord | No |

Rule of thumb for mods: one strong method (code in a linked profile, GEM/Play! screenshot),
or two weaker ones (event knowledge + vouch).

Unknowns to check before building:
- Whether the GEM player profile page shows a GEM ID a player can screenshot (it should, but confirm).
- Whether Play! Pokémon shows a player ID on the profile page in all regions.
- Whether Limitless play accounts have a bio or display name the player can edit (would make an
  auto-checkable Pokémon method like the Fabrary one).

## 3. Rewards

On the site:
- **Verified** tick next to the player's name everywhere (player page, standings, decklists).
- The owner can edit their own page's bio, photo, socials, team and country. Edits still go into
  `revisions`, but the trigger auto-approves the owner's edits to those fields of their own page,
  whatever their role.
- The owner can hide their real name and birth date.
- Achievement badges are derived from data, not granted by hand: first top 8, Calling winner,
  Nationals champion, Pro Tour top 8, Worlds competitor, $10k+ career winnings, 10 events in a year.
  They show on the page for everyone, and verification adds the tick.

In Discord, via **Linked Roles**:
- Discord's Linked Roles let a server require metadata from a connected app. Endstep becomes that
  app, so no bot needs role permissions.
- Metadata (max 5 fields): `verified` (bool), `top8s` (int), `wins` (int), `career_usd` (int),
  `first_event` (date).
- Server roles: **Verified Player** (verified = true), **Top 8 Player** (top8s >= 1),
  **Champion** (wins >= 1). Players connect Endstep from the server's Linked Roles menu, and
  Discord assigns the roles automatically.
- A nightly job pushes fresh metadata for verified owners after imports.

## 4. Data model

New migration `profile_claims`:

```sql
create table player_claims (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references players,
  profile_id uuid not null references profiles,
  code text not null,
  methods text[] not null default '{}',        -- 'social_code','fabrary_code','official_screenshot','knowledge','vouch'
  evidence jsonb not null default '{}',        -- URLs, answers, storage paths
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','revoked')),
  decided_by uuid references profiles,
  decided_at timestamptz,
  reason text,
  created_at timestamptz not null default now()
);
create unique index on player_claims (player_id) where status in ('pending','approved');
create unique index on player_claims (profile_id) where status = 'approved';

alter table players add column claimed_by uuid references profiles;   -- set only by approve_claim()
```

- RLS: claimants read their own claims; moderators read all; nobody inserts or updates directly.
- `submit_claim(player_id, methods, evidence)` and `decide_claim(claim_id, decision, reason)`:
  security definer RPCs. `decide_claim` checks `my_rank() >= 3`, sets `players.claimed_by`, and
  writes a `revisions` row for the player so the change shows in history.
- Screenshots go in a private Storage bucket, `claim-evidence`. Delete them 30 days after the
  decision. Say so on the claim page and in the privacy policy.
- `players.claimed_by` is public, so the badge is visible. Evidence never is.

## 5. Build order

1. Migration + RPCs + private bucket. Local first, then hosted with OK.
2. Claim page and the pending state on the player page.
3. Claims tab in /moderation: side-by-side evidence, one-click auto-checks for code methods,
   approve or reject with a reason.
4. Verified tick, owner editing, privacy toggles.
5. Data-derived achievement badges (a view over results and prizes).
6. Discord Linked Roles: register the app's role connection metadata, add a
   `/api/discord/linked-role` OAuth route (scope `role_connections.write`), and a nightly
   metadata push. Needs `DISCORD_CLIENT_SECRET` in Netlify, which Spencer adds.
7. Announce in #announcements, and add "Claim your profile" to the Server Guide.

Abuse cases to handle: impersonation (fake code screenshots, so check the paper code and
consistency), two accounts claiming one player (the unique index plus the mod sees both),
a banned Discord user (revoke the claim), and a player who wants their page hidden (separate
removal process, already in the privacy policy).

---

## 6. After this: more games and events

More games, in this order (each follows ROADMAP phase 4):
1. **One Piece**: leader-based archetypes, so it maps cleanly. Source: Bandai and community TO
   results, check terms first.
2. **Cyberpunk TCG**: new game, little coverage, so early ownership is cheap.
3. **Lorcana / Star Wars Unlimited**: Melee.gg covers both.
Per game: a Discord game role and channel only once 5 members ask (per the Discord setup doc).

Events, aiming to make this the easiest place to find and follow events:
- **Upcoming events calendar** per game and across games: date, tier, location, format, link
  to register. Filter by country and distance. Calendar export (ICS).
- **Event pages before the event**: what's at stake (prize pool, invites), who's registered when
  known, the format's current meta, past winners of the same event.
- **Live**: standings and pairings during majors (ROADMAP phase 3).
- **After**: the existing summary, plus a shareable results card (OG image) and a
  "your results" link for verified players.
- **Follow**: follow a player, hero or event series; email or Discord ping when they top 8 or an
  event posts results. Follows run on the Discord link, so it ties back into claims.

UX for the whole site, so people use it as their default:
- Search first: one box that finds players, events, heroes and cards, with instant results.
- Every page answers its main question above the fold (who won, what's good, what's next).
- Mobile first. Most traffic will be phones at events.
- Fast: static pages, cached, no layout shift.
- Clear empty states and "missing something? edit or tell us in Discord" on every page.

---

## 7. Reactions and votes on decks

Signed-in users react to any decklist. Votes are private: nobody sees who voted, everyone sees
the totals.

- **Vote:** thumbs up or thumbs down, one per user per deck, can be changed or removed.
- **Tags:** any of **Fun**, **Toxic**, **Budget**, **Spicy** (off-meta), **Beginner friendly**. A user can
  add several to one deck.
- **Shown on the deck page and deck lists:** "84% liked, 37 votes", plus tags with counts once a
  tag has 3 or more ("Toxic ×12"). A tag that most voters used becomes the deck's community
  label ("Community says: Toxic").
- **Hero and deck pages** roll these up: "Most fun Classic Constructed decks", "Most toxic heroes
  right now", from the last 90 days of votes.

Data:

```sql
create table deck_votes (
  result_id uuid references results on delete cascade,
  profile_id uuid references profiles on delete cascade,
  vote smallint not null check (vote in (-1, 1)),
  created_at timestamptz not null default now(),
  primary key (result_id, profile_id)
);
create table deck_tags (
  result_id uuid references results on delete cascade,
  profile_id uuid references profiles on delete cascade,
  tag text not null check (tag in ('fun', 'toxic', 'budget', 'spicy', 'beginner')),
  created_at timestamptz not null default now(),
  primary key (result_id, profile_id, tag)
);
```

- RLS: a user reads only their own rows. Totals come from a `deck_reaction_totals` view
  (security definer, counts only, no profile ids), so names can never leak.
- Writes go through `react(result_id, kind, on)` RPC: checks the account is older than 24 hours,
  caps 200 reactions a day per account, and ignores decks from events in the future.
- These aren't wiki tables, so they skip `revisions`.

## 8. Solo interactions (no user-to-user contact)

Everything here is between one user and the data. No comments, no DMs, no public usernames
unless the user opts in. That keeps moderation light and avoids toxicity.

| Feature | What the user does | What everyone sees |
|---|---|---|
| Deck votes and tags | Vote and tag decks | Totals and community labels |
| Follow | Follow a player, hero, deck archetype or event series | Nothing. The user gets a "Following" feed and optional alerts (email or Discord DM via the linked account) when they top 8 or results post |
| Save decks | Save lists to "Decks to try", export to Fabrary or Limitless | Save count per deck ("saved 120 times") |
| What are you bringing? | Before a major, pick the hero or deck they plan to play | Anonymous expected meta for that event, compared with the real field afterwards |
| Pick'em | Predict the top 8 and winner of a major before it starts | Aggregate picks. Opt-in leaderboard by score |
| Community tier list | Drag heroes into tiers for a format | The averaged community tier list next to the results-based one |
| Matchup polls | "Who's favoured, X or Y?" | Poll result next to the real match data, once there is some |
| Report a problem | Flag a wrong result, name or deck | Nothing. It goes to the mod queue with the page and field |
| Claimed profile | Claim their player page (sections 1 to 5) | Verified tick, their own bio |

## 9. Signed-out users

Every interactive control renders for everyone. Signed-out, it opens a small prompt instead of
acting: "Sign in with Discord to vote. It takes 5 seconds and we never post for you." The prompt
sends them to `/login?next=<this page>`, and they land back where they were (already built).
One shared `<SignInPrompt>` component, so the wording and tracking (Umami event
`signin-prompt`, with the feature name) are the same everywhere.
