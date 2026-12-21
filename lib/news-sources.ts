// News aggregator sources: headline, link, date and a short snippet from each site's own public
// feed. Offering an RSS/Atom feed is an invitation to syndicate headlines and links; we never
// fetch article pages, never store full text or images, and always link out to the original.
//
// Every source below was checked on 2026-12-21 with the sync's own UA: feed returns RSS/Atom,
// robots.txt allows the feed path for `*` (and has no rule naming us). Re-check before adding one.
// No imports: this file is loaded by netlify/functions/sync-news.mts under node strip-types.

export type NewsGame = { id: string; name: string };

// Games the news pages cover. Ids match `games.id` where the game exists there (fab, ptcg, op, mtg, ygo);
// the rest are reserved for when those games land. news_items.game_id has no FK for that reason.
export const NEWS_GAMES: NewsGame[] = [
  { id: "fab", name: "Flesh and Blood" },
  { id: "ptcg", name: "Pokémon TCG" },
  { id: "mtg", name: "Magic: The Gathering" },
  { id: "op", name: "One Piece" },
  { id: "lorcana", name: "Lorcana" },
  { id: "swu", name: "Star Wars: Unlimited" },
  { id: "ygo", name: "Yu-Gi-Oh!" },
  { id: "riftbound", name: "Riftbound" },
  { id: "cyberpunk", name: "Cyberpunk TCG" },
  { id: "ga", name: "Grand Archive" },
  { id: "gundam", name: "Gundam" },
];
export const newsGameName = (id: string | null | undefined) => NEWS_GAMES.find((g) => g.id === id)?.name ?? null;

// Keyword tagging for multi-game outlets. First match wins, so specific names come before the
// broad ones ("Magic's Star Wars set" should not read as SWU; "Pokémon" and "Magic" go last).
export const GAME_KEYWORDS: [string, RegExp][] = [
  ["fab", /flesh (and|&) blood|\bfabtcg\b|legend story studios/i],
  ["swu", /star wars:? unlimited|\bSWU\b/i],
  ["lorcana", /lorcana/i],
  // bare "One Piece", "Gundam", "Cyberpunk" are mostly manga, anime, kits and video games
  ["op", /one piece (card game|tcg)|\bOPTCG\b|\bOP-?\d\d\b/i],
  ["ygo", /yu-?gi-?oh|\bOCG\b/i],
  ["riftbound", /riftbound/i],
  ["cyberpunk", /cyberpunk:? (tcg|trading card|card game)/i],
  ["ga", /grand archive/i],
  ["gundam", /gundam (card game|tcg)|\bGCG\b/i],
  ["ptcg", /pok[eé]mon/i],
  // not "Wizards of the Coast" (also D&D) and not bare "Magic" (RPG and comics titles)
  ["mtg", /magic: the gathering|\bMTGA?\b|secret lair/i],
];

export type NewsSource = {
  id: string;
  name: string;
  site_url: string;
  feed_url: string;
  /** fixed game for single-game sources; null = tag each item by keyword */
  game_id: string | null;
  /** multi-game sources: game to use when no keyword matches */
  default_game?: string;
  /** multi-game sources: drop items that match no game (general tabletop or trade news) */
  require_match?: boolean;
  official?: boolean;
};

export const NEWS_SOURCES: NewsSource[] = [
  // Official. Disney Lorcana site (Ravensburger), WordPress feed linked from /en/news. robots: no rule for /en/feed/.
  { id: "lorcana-official", name: "Disney Lorcana", site_url: "https://disneylorcana.com/en/news/", feed_url: "https://disneylorcana.com/en/feed/", game_id: "lorcana", official: true },

  // Star City Games articles: mostly MTG, also Riftbound, FaB and others. robots: no rule for /feed/.
  { id: "scg", name: "Star City Games", site_url: "https://articles.starcitygames.com/", feed_url: "https://articles.starcitygames.com/feed/", game_id: null, default_game: "mtg" },
  // Card Kingdom blog, MTG. robots: no rule for /feed/.
  { id: "cardkingdom", name: "Card Kingdom", site_url: "https://blog.cardkingdom.com/", feed_url: "https://blog.cardkingdom.com/feed/", game_id: "mtg" },
  // MTGGoldfish left out: robots.txt blocks ClaudeBot and anthropic-ai, and Endstep doesn't take its data.
  // EDHREC articles, Commander. robots: no rule for /articles/feed.
  { id: "edhrec", name: "EDHREC", site_url: "https://edhrec.com/articles", feed_url: "https://edhrec.com/articles/feed", game_id: "mtg" },
  // Commander's Herald (EDHREC's news site). robots: no rule for /feed/.
  { id: "commandersherald", name: "Commander's Herald", site_url: "https://commandersherald.com/", feed_url: "https://commandersherald.com/feed/", game_id: "mtg" },
  // Hipsters of the Coast, MTG news and culture. robots: no rule for /feed/. Slow host, can time out.
  { id: "hipsters", name: "Hipsters of the Coast", site_url: "https://www.hipstersofthecoast.com/", feed_url: "https://www.hipstersofthecoast.com/feed/", game_id: "mtg" },
  // Draftsim: mostly MTG, some other games. robots: no rule for /feed/.
  { id: "draftsim", name: "Draftsim", site_url: "https://draftsim.com/blog/", feed_url: "https://draftsim.com/feed/", game_id: null, default_game: "mtg" },
  // MTG Arena Zone. robots: no rule for /feed/.
  { id: "mtgazone", name: "MTG Arena Zone", site_url: "https://mtgazone.com/", feed_url: "https://mtgazone.com/feed/", game_id: "mtg" },

  // YGOrganization, Yu-Gi-Oh news and translations. robots: no rule for /feed/.
  { id: "ygorganization", name: "YGOrganization", site_url: "https://ygorganization.com/", feed_url: "https://ygorganization.com/feed/", game_id: "ygo" },
  // One Piece TopDecks: news, leaks, decklists. robots: no rule for /feed/.
  { id: "onepiecetopdecks", name: "One Piece TopDecks", site_url: "https://onepiecetopdecks.com/", feed_url: "https://onepiecetopdecks.com/feed/", game_id: "op" },
  // onepiece.gg (dotGG network), reposts official Bandai announcements. robots: no rule for /feed/.
  { id: "onepiece-gg", name: "onepiece.gg", site_url: "https://onepiece.gg/", feed_url: "https://onepiece.gg/feed/", game_id: "op" },
  // lorcana.gg (dotGG network). robots: no rule for /feed/.
  { id: "lorcana-gg", name: "lorcana.gg", site_url: "https://lorcana.gg/", feed_url: "https://lorcana.gg/feed/", game_id: "lorcana" },
  // starwarsunlimited.gg (dotGG network). robots: no rule for /feed/.
  { id: "swu-gg", name: "starwarsunlimited.gg", site_url: "https://starwarsunlimited.gg/", feed_url: "https://starwarsunlimited.gg/feed/", game_id: "swu" },
  // riftbound.gg (dotGG network). robots: no rule for /feed/.
  { id: "riftbound-gg", name: "riftbound.gg", site_url: "https://riftbound.gg/", feed_url: "https://riftbound.gg/feed/", game_id: "riftbound" },

  // Card Gamer: news across TCGs (Pokémon, SWU, MTG, One Piece...), plus collectibles. Keyword
  // tagged, untagged items dropped. robots: Allow / for *.
  { id: "cardgamer", name: "Card Gamer", site_url: "https://cardgamer.com/", feed_url: "https://cardgamer.com/feed/", game_id: null, require_match: true },
  // ICv2: hobby trade news (comics, tabletop, TCG product announcements). Keyword tagged,
  // untagged items dropped. robots: Allow / for *.
  { id: "icv2", name: "ICv2", site_url: "https://icv2.com/", feed_url: "https://icv2.com/rss", game_id: null, require_match: true },
];

// Checked and left out (2026-12-21), so nobody re-adds them without a fresh look:
// - fabtcg.com (official FaB): 403 to non-browser clients on every path, robots.txt included. Blocks bots.
// - pokebeach.com: feed 403 to our UA; robots denies AI crawlers. Blocks bots.
// - lorcanaplayer.com, mushureport.com, riftmana.com, mtgdecks.net: feed 403 to our UA.
// - rathetimes.com (FaB): /feed.rss is linked but serves the HTML home page. Retry later.
// - pokemon.com, magic.wizards.com, magic.gg, en.onepiece-cardgame.com, starwarsunlimited.com,
//   playriftbound.com, gatcg.com, gundam-gcg.com, cyberpunktcg.com, yugioh-card.com (stale /en/feed/ 404),
//   yugiohblog.konami.com, tcgplayer.com: no working RSS/Atom feed found. We do not scrape pages.
// - limitlesstcg.com: no scraping without written OK (see project memory).
// - dicebreaker.com, dotgg.gg: general games outlets, almost no TCG news. Not worth the noise.
