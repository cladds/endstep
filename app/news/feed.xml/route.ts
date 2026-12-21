import { latestNews } from "@/lib/news";
import { newsGameName } from "@/lib/news-sources";
import { SITE } from "@/lib/seo";

export const revalidate = 900;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Headlines only, each item links to the publisher's page.
export async function GET() {
  const items = await latestNews(undefined, 50);
  const body = items.map((x) => {
    const game = newsGameName(x.game_id);
    const src = x.news_sources;
    return `<item><title>${esc(x.title)}</title><link>${esc(x.url)}</link><guid isPermaLink="true">${esc(x.url)}</guid><pubDate>${new Date(x.published_at).toUTCString()}</pubDate>${src ? `<source url="${esc(src.feed_url)}">${esc(src.name)}</source>` : ""}${game ? `<category>${esc(game)}</category>` : ""}${x.snippet ? `<description>${esc(x.snippet)}</description>` : ""}</item>`;
  }).join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel>
<title>Endstep: TCG news</title><link>${SITE}/news</link><description>TCG headlines from publishers and outlets, linked to the original.</description><language>en</language>
<atom:link href="${SITE}/news/feed.xml" rel="self" type="application/rss+xml"/>
${body}
</channel></rss>`;
  return new Response(xml, { headers: { "content-type": "application/rss+xml; charset=utf-8", "cache-control": "public, max-age=900" } });
}
