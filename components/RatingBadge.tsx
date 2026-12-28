import Link from "@/components/Link";
import { createClient } from "@supabase/supabase-js";
import Sparkline from "@/components/Sparkline";
import { safe } from "@/lib/summary";

// leaderboard bar, mirrored in RatingsBoard.tsx and scripts/compute-ratings.ts
import { MIN_MATCHES, MAX_RD } from "@/lib/ratings-bar";

const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

type Rated = { rating: number; rd: number; matches: number; peak_rating: number | null };

async function load(game: string, playerId: string) {
  const supabase = db();
  const { data: r, error } = await supabase.from("player_ratings").select("rating, rd, matches, peak_rating")
    .eq("game_id", game).eq("player_id", playerId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!r || !(r.matches >= MIN_MATCHES && r.rd <= MAX_RD)) return null;
  const { count } = await supabase.from("player_ratings").select("player_id", { count: "exact", head: true })
    .eq("game_id", game).gte("matches", MIN_MATCHES).lte("rd", MAX_RD).gt("rating", r.rating);
  return { r: r as Rated, rank: count != null ? count + 1 : null };
}

/** Rating plate for the player header: rating, rank, ± and a trend line. Listed players only. */
export default async function RatingBadge({ game, playerId, trend = [] }: { game: string; playerId: string; trend?: number[] }) {
  const got = await safe(() => load(game, playerId), null, "rating badge");
  if (!got) return null;
  const { r, rank } = got;
  return (
    <div className="rating-badge">
      <span className="rb-k">Rating <Link href={`/${game}/ratings/how-it-works`} className="rb-help">How it works</Link></span>
      <Link href={`/${game}/ratings`} className="rb-num" title="Ratings board">{Math.round(r.rating)}</Link>
      <span className="rb-sub">
        {rank != null && <b title="Rank on the ratings board">#{rank}</b>}
        <span title="How sure the rating is: smaller is surer">±{Math.round(r.rd)}</span>
        {r.peak_rating != null && <span title="Highest rating while listed">Peak {Math.round(r.peak_rating)}</span>}
      </span>
      {trend.length > 1 && <Sparkline values={trend} width={132} height={30} className="rb-spark" label={`Rating over the last ${trend.length} events`} />}
    </div>
  );
}
