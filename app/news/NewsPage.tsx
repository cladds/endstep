import Link from "next/link";
import NewsList from "@/components/NewsList";
import { JsonLd, SITE } from "@/lib/seo";
import { NEWS_GAMES } from "@/lib/news-sources";
import type { NewsItem } from "@/lib/news";
import "./news.css";

// Shared body for /news and /news/[game]. Filter chips are static paths so every view stays ISR.
export default function NewsPage({ items, game, title }: { items: NewsItem[]; game?: string; title: string }) {
  const path = game ? `/news/${game}` : "/news";
  return (
    <>
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "ItemList", name: title, url: `${SITE}${path}`,
        itemListElement: items.slice(0, 30).map((x, i) => ({ "@type": "ListItem", position: i + 1, url: x.url, name: x.title })),
      }} />
      <h1>{title}</h1>
      <p className="meta">Headlines from publishers and TCG sites. Every link goes to the original.</p>
      <nav className="chips" aria-label="Filter by game">
        <Link href="/news" className={`chip${game ? "" : " on"}`}>All</Link>
        {NEWS_GAMES.map((g) => <Link key={g.id} href={`/news/${g.id}`} className={`chip${g.id === game ? " on" : ""}`}>{g.name}</Link>)}
      </nav>
      <NewsList items={items} showGame={!game} />
      <p className="meta news-foot"><a href="/news/feed.xml">RSS feed</a>. Headlines and short excerpts belong to their publishers.</p>
    </>
  );
}
