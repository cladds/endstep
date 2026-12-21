import type { NextConfig } from "next";

// Pages that read searchParams can't be ISR in Next 15, so they render per request. They hold no
// per-user content (the session is read in the browser), so let Netlify's CDN cache each URL.
// The Netlify adapter leaves an existing Netlify-CDN-Cache-Control alone on dynamic responses and
// varies the cache on the full query string; `durable` shares one copy across edge nodes.
const cdn = (secs: number) => [
  { key: "Netlify-CDN-Cache-Control", value: `public, durable, s-maxage=${secs}, stale-while-revalidate=86400` },
];

const config: NextConfig = {
  // profile claim screenshots are up to 5 MB
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  async headers() {
    return [
      { source: "/:game/decks", headers: cdn(900) },
      { source: "/:game/meta", headers: cdn(900) },
      { source: "/:game/cards", headers: cdn(3600) },
      { source: "/:game/events", headers: cdn(900) },
      { source: "/:game/matchups", headers: cdn(3600) },
      { source: "/events", headers: cdn(1800) },
      { source: "/players", headers: cdn(900) },
      { source: "/search", headers: cdn(300) },
    ];
  },
};

export default config;
