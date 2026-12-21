import { unstable_cache } from "next/cache";
import { notFound } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";

// Games not launched yet (games.is_active false) work by URL as a hidden preview: no links from
// the nav, home page, search or sitemap, and every page under /<game> is noindex.
const isActive = unstable_cache(async (game: string) => {
  if (!/^[a-z0-9]{1,16}$/.test(game)) return null;
  const { data, error } = await supabasePublic().from("games").select("is_active").eq("id", game).maybeSingle();
  if (error) throw new Error(`games: ${error.message}`);
  // null: no such game, so every page under it is a 404 (crawlers probe /lorcana/meta and the like)
  return data ? Boolean(data.is_active) : null;
}, ["game-active"], { revalidate: 600 });

export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  return (await isActive(game)) ? {} : { robots: { index: false, follow: false } };
}

export default async function GameLayout({ children, params }: { children: React.ReactNode; params: Promise<{ game: string }> }) {
  const { game } = await params;
  const active = await isActive(game);
  if (active === null) notFound();
  return (
    <div className={`game-wrap game-${game.replace(/[^a-z0-9]/g, "")}`}>
      {/* also as a tag: a page's own robots metadata can't switch this back on */}
      {!active && <meta name="robots" content="noindex, nofollow" />}
      {children}
    </div>
  );
}
