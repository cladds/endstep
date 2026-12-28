// Fact lists for pages, read from the facts table. The refresh-facts job works them out offline
// (netlify/functions/refresh-facts.mts); pages never compute facts. One indexed select per subject,
// cached an hour and shared by /[game]/facts, the share images and DidYouKnow.
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { isMissingTable } from "@/lib/facts-util";
import type { Fact, FactScope } from "@/lib/facts";

// more than any subject has today (a game has about 40); a cap so a bad run can't flood a page
const MAX = 300;

// Throws on a failed read, so unstable_cache never keeps "no facts" for an hour
async function readFacts(scope: FactScope, id: string): Promise<Fact[]> {
  const { data, error } = await supabasePublic().from("facts").select("key, kind, category, weight, text, href")
    .eq("scope", scope).eq("subject_id", id).order("weight", { ascending: false }).order("key").limit(MAX);
  if (error) {
    // before the migration is applied there is no table: no facts, quietly
    if (isMissingTable(error)) return [];
    throw new Error(`facts ${scope} ${id}: ${error.message}`);
  }
  return ((data ?? []) as Omit<Fact, "scope">[]).map((f) => ({ ...f, scope, weight: Number(f.weight) }));
}

const cached = unstable_cache(readFacts, ["facts-table"], { revalidate: 3600 });

/** Facts for a subject, highest weight first, or none if anything fails: a missing tidbit should never break a page. */
export async function factsFor(scope: FactScope, id: string): Promise<Fact[]> {
  try {
    return await cached(scope, id);
  } catch (e) {
    console.error(`facts ${scope} ${id}:`, e);
    return [];
  }
}

/** Every fact about a game, for the facts page and its share cards. Throws if the read fails. */
export const cachedGameFacts = (game: string): Promise<Fact[]> => cached("game", game);

/** Display order of categories on the facts page. */
export const CATEGORY_ORDER = ["Players", "Heroes", "Decks", "Events", "Matchups", "Countries", "Ratings"];
