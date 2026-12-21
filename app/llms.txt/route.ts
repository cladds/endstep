// /llms.txt: a plain summary of the site for AI answer engines (llmstxt.org).
export const revalidate = 86400;
export function GET() {
  const body = `# Endstep

> Endstep (endstep.wiki) is a free, community-edited wiki of trading card game tournament results: who played, where they finished, what they played (hero or deck) and what they won, with source links. Flesh and Blood is covered from 2019 to today; Pokémon TCG is being added. It is not the Magic: The Gathering "end step" rule and not an MTG app.

## Main pages
- [Flesh and Blood events](https://endstep.wiki/fab/events): Callings, Battle Hardened, Pro Tours, Nationals and World Championships with standings, top 8s and prize payouts
- [Meta](https://endstep.wiki/fab/meta): share of top 8s and wins by hero, format and period
- [Decklists](https://endstep.wiki/fab/decks): full tournament decklists with card links
- [Heroes](https://endstep.wiki/fab/archetypes): every hero with results over time and top pilots
- [Players](https://endstep.wiki/players): player pages with career results and earnings
- [Champions](https://endstep.wiki/fab/champions): roll of honour by event tier
- [Watch](https://endstep.wiki/fab/watch): official coverage and VODs linked to events
- [About](https://endstep.wiki/about)

## Data
- Sitemaps: https://endstep.wiki/sitemap/0.xml (pages), /sitemap/1.xml (players), /sitemap/2.xml (cards), /sitemap/3.xml (decks)
- Every result links to its published source. Edits are moderated and versioned.
`;
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
