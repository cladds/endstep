// Dry run of the refresh-facts job: reads the hosted database with the public key and writes the
// facts it would store to a JSON file. Nothing is written to the database.
//
//   node --experimental-strip-types --no-warnings scripts/facts-refresh.ts --dry-run [--out facts.json] [game ...]
//
// The real run goes through scripts/sync/run.ts refresh-facts (service key).
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";

// lib/facts.ts uses the app's "@/..." imports without extensions; resolve them for plain node
const root = pathToFileURL(process.cwd() + "/").href;
register("data:text/javascript," + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (spec.startsWith("@/")) spec = ${JSON.stringify(root)} + spec.slice(2);
    try { return await next(spec, ctx); } catch (e) {
      if (/^(\\.|file:)/.test(spec) && !/\\.[a-z]+$/.test(spec)) return next(spec + ".ts", ctx);
      throw e;
    }
  }
`));

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only

const args = process.argv.slice(2);
if (!args.includes("--dry-run")) {
  console.error("only --dry-run here; the real run is: node --experimental-strip-types scripts/sync/run.ts refresh-facts");
  process.exit(2);
}
const o = args.indexOf("--out");
const out = o >= 0 ? args[o + 1] : "facts-dry-run.json";
const games = args.filter((a, i) => !a.startsWith("--") && !(o >= 0 && i === o + 1));

const db = createClient(SUPABASE, ANON, { auth: { persistSession: false } });
const { refreshFacts } = await import("../netlify/functions/refresh-facts.mts");
const r = await refreshFacts({ db, games: games.length ? games : undefined, dryRun: out });
console.log(JSON.stringify(r.counts, null, 1));
if (r.failed.length) process.exit(1);
