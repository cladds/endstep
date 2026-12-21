import { notFound } from "next/navigation";
import NewsPage from "../NewsPage";
import { latestNews } from "@/lib/news";
import { NEWS_GAMES, newsGameName } from "@/lib/news-sources";

export const revalidate = 900;
export const dynamicParams = false;
export const generateStaticParams = async () => NEWS_GAMES.map((g) => ({ game: g.id }));

export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const name = newsGameName(game);
  if (!name) return {};
  return {
    title: `${name} news`,
    description: `Latest ${name} headlines from official and community sources, linked to the original.`,
    alternates: { canonical: `/news/${game}`, types: { "application/rss+xml": "/news/feed.xml" } },
  };
}

export default async function GameNews({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const name = newsGameName(game);
  if (!name) notFound();
  return <NewsPage items={await latestNews(game)} game={game} title={`${name} news`} />;
}
