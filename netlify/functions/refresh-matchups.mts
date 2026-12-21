import { createClient } from "@supabase/supabase-js";
import { logged } from "../lib/sync-log.mts";

// Rebuilds hero_matchup_monthly, the summary behind hero_matchups (matchups, meta and hero pages).
// Run after match imports: node --experimental-strip-types scripts/sync/run.ts refresh-matchups
// No schedule, so Netlify would expose it over HTTP: refuse those calls.
export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "refresh-matchups", async () => {
    const { data, error } = await supabase.rpc("refresh_hero_matchups");
    if (error) throw new Error(error.message);
    return { summary: `${data} matchup rows`, stats: { rows: data } };
  });
};
