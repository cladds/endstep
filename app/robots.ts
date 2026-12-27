import type { MetadataRoute } from "next";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki";

// Every page a crawler opens is a server render we pay for. Keep crawlers on the pages that matter
// for search (players, events, heroes, decks) and off the near-endless ones: head to head pairs,
// share and wrapped views, filtered list URLs. SEO-tool and AI-training crawlers get nothing.
const HEAVY = [
  "AhrefsBot", "SemrushBot", "MJ12bot", "DotBot", "BLEXBot", "DataForSeoBot", "SeekportBot", "serpstatbot",
  "Bytespider", "PetalBot", "CCBot", "GPTBot", "ClaudeBot", "anthropic-ai", "meta-externalagent",
  "Amazonbot", "ImagesiftBot", "Timpibot", "omgili", "Diffbot", "cohere-ai",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: HEAVY, disallow: "/" },
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/edit/", "/moderation", "/go", "/auth/", "/login", "/search", "/following",
          "/players/*/vs", "/players/*/wrapped", "/*/events/*/share", "/api/", "/*?",
        ],
      },
    ],
    sitemap: [0, 1, 2, 3].map((i) => `${SITE}/sitemap/${i}.xml`),
  };
}
