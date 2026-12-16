# Endstep monetisation plan

Two engines: affiliate links on buying moments, and display ads on reading moments.
Rule zero: money never touches results. Nobody pays to change a page.

## 1. Affiliates (from launch)

Code is in place: `lib/affiliate.ts`, `components/BuyLinks.tsx`, `/go` redirect, `/disclosure` page.
Set the env vars once approved; until then links work untracked.

| Programme | Terms (checked Dec 2026) | Use for |
|---|---|---|
| TCGplayer (via Impact) | 3.5% of referred purchases, last-click attribution | US and rest of world. Also supports Mass Entry links, so a whole decklist can go into a cart in one click |
| CardNexus (via Impact) | 3.5% of order value, rising to 4% and 4.5% at higher monthly volume, €1 per referred sign-up, 30-day window | Secondary button everywhere; new marketplace, keen on partners |
| Cardmarket | User referral scheme, not a publisher programme: 50% of Cardmarket's fee on a referral's first buy and first sale (max €5 each), then 15% of fees ongoing | UK/EU visitors. Confirm with Cardmarket that site-wide referral links are allowed, or ask about a partnership like their Scryfall and EDHREC deals |

Placement, best first:
1. **Decklist "Buy this deck"** on every result with a list. Highest intent on the site.
2. **Hero pages:** buy the hero card and its top-performing lists.
3. **Card pages** (once built): price buttons per market.
4. **Event pages:** "Buy the winning deck" under the top 8.

Must do: an unavoidable disclosure near every buy button (already in BuyLinks), `rel="sponsored"` on links,
and the /disclosure page linked in the footer.

## 2. Display ads (once there's traffic)

Code is in place: `components/AdSlot.tsx` reserves space and renders nothing until `NEXT_PUBLIC_ADS_ENABLED=1`.
`public/ads.txt` is a placeholder for the network's lines.

Path by monthly traffic:
- **Launch to ~25k pageviews:** Google AdSense (no traffic minimum) or a gaming-specialist network such as Nitro (Overwolf), which targets gaming and community sites.
- **25k+ pageviews, domain 6+ months old:** apply to Raptive (minimum now 25k pageviews; wants Google Analytics set up and an ad-friendly build).
- **50k+ sessions/month with half from tier-one countries:** Mediavine is an option too.
- Ezoic now needs 250k for new sites, so skip it.

Ad rules for Endstep:
- Never inside standings tables, never above an event title, max 3 slots per page.
- One sidebar rectangle on event, hero and player pages; one leaderboard below content; one mobile slot.
- No ads for signed-in editors with 10+ accepted edits. Rewards the people building the wiki.
- Fixed-size slots so pages don't jump (good for Core Web Vitals and search ranking).

## 3. Later

- **Supporter tier** (Stripe or Patreon, ~£3/month): ad-free, supporter badge on profile, early access to stats.
- **Coverage sponsorship:** "Coverage presented by [store]" on big event pages, sold per event, clearly labelled.
- **Data API** for tournament organisers, stores and content creators: free tier with attribution, paid tier for volume.
- **Weekly results newsletter** with one sponsor slot.

## What to track from day one

- Pageviews, sessions and country split (Plausible or GA4; ad networks want GA4).
- `/go` clicks per market and per page type (logged now, move to a table later).
- Affiliate conversions from the Impact dashboards.
- Revenue per 1,000 pageviews (RPM) per page type, to see whether decklists or heroes earn more.

## Rough sense of scale

Illustrative only. Display ad RPMs for managed networks are commonly reported in the $10 to $25 range
for gaming-adjacent sites, lower on AdSense. At 100k pageviews a month that is roughly $1,000 to $2,500
a month from ads before affiliates. Affiliates depend on how many readers click through to buy decks.
