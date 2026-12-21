import { supabasePublic } from "@/lib/supabase/public";
import DeckReactionsPanel, { type Totals } from "@/components/DeckReactionsPanel";

// Private votes, public totals. Nobody can see who voted.
// Totals render on the server (cached with the page); the visitor's own votes and the buttons load in the browser.
export default async function DeckReactions({ resultId, path }: { resultId: string; path: string }) {
  const { data: t } = await supabasePublic().from("deck_reactions").select("*").eq("result_id", resultId).maybeSingle();
  return <DeckReactionsPanel resultId={resultId} path={path} initial={(t ?? {}) as Totals} />;
}
