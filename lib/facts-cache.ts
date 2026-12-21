// Cached fact lists for pages. Game facts read every result for the game, so they are worked out
// at most once an hour per game and shared by /[game]/facts, the share images and DidYouKnow.
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { gameFacts, playerFacts, heroFacts, eventFacts, type Fact, type FactScope } from "@/lib/facts";

export const cachedGameFacts = unstable_cache((game: string) => gameFacts(supabasePublic(), game), ["facts-game"], { revalidate: 3600 });

const scoped = unstable_cache(
  (scope: Exclude<FactScope, "game">, id: string): Promise<Fact[]> => {
    const db = supabasePublic();
    return scope === "player" ? playerFacts(db, id) : scope === "hero" ? heroFacts(db, id) : eventFacts(db, id);
  },
  ["facts-scoped"],
  { revalidate: 21600 },
);

/** Facts for a scope, or none if anything fails: a missing tidbit should never break a page. */
export async function factsFor(scope: FactScope, id: string): Promise<Fact[]> {
  try {
    return scope === "game" ? await cachedGameFacts(id) : await scoped(scope, id);
  } catch (e) {
    console.error(`facts ${scope} ${id}:`, e);
    return [];
  }
}

/** Display order of categories on the facts page. */
export const CATEGORY_ORDER = ["Players", "Heroes", "Decks", "Events", "Matchups", "Countries", "Ratings"];
