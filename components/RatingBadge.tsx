import Link from "next/link";
import { createClient } from "@supabase/supabase-js";

// leaderboard bar, mirrored in RatingsBoard.tsx and scripts/compute-ratings.ts
import { MIN_MATCHES, MAX_RD } from "@/lib/ratings-bar";

const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

/** "Endstep rating 1834 ±62 · #12" for a player page. Renders nothing until the player has a rating. */
export default async function RatingBadge({ game, playerId }: { game: string; playerId: string }) {
  const supabase = db();
  const { data: r, error } = await supabase.from("player_ratings").select("rating, rd, matches")
    .eq("game_id", game).eq("player_id", playerId).maybeSingle();
  if (error || !r) return null;
  const listed = r.matches >= MIN_MATCHES && r.rd <= MAX_RD;
  let rank: number | null = null;
  if (listed) {
    const { count } = await supabase.from("player_ratings").select("player_id", { count: "exact", head: true })
      .eq("game_id", game).gte("matches", MIN_MATCHES).lte("rd", MAX_RD).gt("rating", r.rating);
    rank = count != null ? count + 1 : null;
  }
  return (
    <p className="meta rating-badge">
      <Link href={`/${game}/ratings`}>Endstep rating</Link> <strong>{Math.round(r.rating)}</strong> ±{Math.round(r.rd)}
      {rank != null ? <> · #{rank}</> : <> · provisional</>}
    </p>
  );
}
