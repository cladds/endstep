import NewsPage from "./NewsPage";
import { latestNews } from "@/lib/news";

export const revalidate = 900;
export const metadata = {
  title: "TCG news",
  description: "Latest headlines for Flesh and Blood, Pokémon, Magic, One Piece, Lorcana, Star Wars: Unlimited, Yu-Gi-Oh! and more, linked to the original source.",
  alternates: { canonical: "/news", types: { "application/rss+xml": "/news/feed.xml" } },
};

export default async function News() {
  return <NewsPage items={await latestNews()} title="TCG news" />;
}
