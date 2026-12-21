import { newsGameName } from "@/lib/news-sources";
import type { NewsItem } from "@/lib/news";
import { fmtDate } from "@/lib/format";

// Headlines that link out. Title, source, date and the feed's own short snippet; nothing rehosted.
// Needs app/news/news.css (imported by the news pages; import it too wherever this is reused).
export default function NewsList({ items, showGame = true }: { items: NewsItem[]; showGame?: boolean }) {
  if (!items.length) return <p className="meta">No news yet.</p>;
  return (
    <ul className="news-list">
      {items.map((x) => {
        const game = showGame ? newsGameName(x.game_id) : null;
        return (
          <li key={x.id}>
            <a href={x.url} target="_blank" rel="noopener" className="news-title">{x.title}</a>
            <span className="meta">
              {x.news_sources?.name ?? "Unknown"}{x.news_sources?.is_official ? " (official)" : ""}
              {" · "}<time dateTime={x.published_at}>{fmtDate(x.published_at)}</time>
              {game ? <> · {game}</> : null}
            </span>
            {x.snippet ? <p className="news-snippet">{x.snippet}</p> : null}
          </li>
        );
      })}
    </ul>
  );
}
