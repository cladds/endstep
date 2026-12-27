// Runs a scheduled sync outside Netlify (GitHub Actions or locally) by calling the Netlify
// function's handler as-is, so there is one copy of each job's logic. Jobs still log to sync_runs
// under their usual names and write the same way (limitless through endstep-bot revisions).
//
//   node --experimental-strip-types scripts/sync/run.ts <job> [<job> ...]
//   node --experimental-strip-types scripts/sync/run.ts --check   import every job, no network, no writes
//   node --experimental-strip-types scripts/sync/run.ts --help
//   node --experimental-strip-types scripts/sync/run.ts results-announce --dry-run   print payloads, write nothing
//   node --experimental-strip-types scripts/sync/run.ts sync-magicgg --dry-run       print what it would write (public anon key is enough)
//
// Env: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY.
//      digest also reads DISCORD_DIGEST_WEBHOOK (skips cleanly when unset).
//      results-announce reads DISCORD_RESULTS_WEBHOOK (skips cleanly when unset). With --dry-run the
//      service key is optional: NEXT_PUBLIC_SUPABASE_ANON_KEY is enough to read.
//      fab-imports reads DISCORD_IMPORTS_WEBHOOK (skips cleanly when unset); --dry-run works with the anon key too.
//      fab-prices --dry-run downloads Cardmarket's files, reads cards with the public anon key, prints counts and samples.
import { register } from "node:module";

// lib/announce.ts and lib/facts.ts use the app's "@/..." imports without extensions; resolve them for plain node
const ROOT = new URL("../../", import.meta.url).href;
register("data:text/javascript," + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (spec.startsWith("@/")) spec = ${JSON.stringify(ROOT)} + spec.slice(2);
    try { return await next(spec, ctx); } catch (e) {
      if (/^(\\.|file:)/.test(spec) && !/\\.[a-z]+$/.test(spec)) return next(spec + ".ts", ctx);
      throw e;
    }
  }
`));

const JOBS: Record<string, string> = {
  cards: "../../netlify/functions/sync-cards.mts",
  "pokemon-cards": "../../netlify/functions/sync-pokemon-cards.mts",
  "op-cards": "../../netlify/functions/sync-op-cards.mts", // draft: no Netlify schedule, run here only
  "ygo-cards": "../../netlify/functions/sync-ygo-cards.mts", // draft: not in the GitHub Actions schedule yet
  "mtg-cards": "../../netlify/functions/sync-mtg-cards.mts", // not in the workflow yet
  "card-prices": "../../netlify/functions/sync-card-prices.mts", // draft: needs the card_prices migration; PRICE_GAMES=mtg,ygo,ptcg
  limitless: "../../netlify/functions/sync-limitless.mts",
  "sync-magicgg": "../../netlify/functions/sync-magicgg.mts", // Magic premier events from magic.gg; MAGICGG_IMPORT=off disables
  videos: "../../netlify/functions/sync-videos.mts",
  news: "../../netlify/functions/sync-news.mts",
  digest: "../../netlify/functions/weekly-digest.mts",
  "notify-follows": "../../netlify/functions/notify-follows.mts", // draft: run after result imports, e.g. limitless notify-follows
  "refresh-matchups": "../../netlify/functions/refresh-matchups.mts", // after match imports; needs the hero_matchup_monthly migration
  "refresh-summaries": "../../netlify/functions/refresh-summaries.mts", // after result imports; skips until the precomputed_summaries migration is applied
  "refresh-facts": "../../netlify/functions/refresh-facts.mts", // after imports; needs the facts migration; dry run: scripts/facts-refresh.ts --dry-run
  "results-announce": "../../netlify/functions/results-announce.mts", // workflow schedule commented out until the webhook secret exists
  "fab-imports": "../../netlify/functions/fab-imports.mts", // daily Discord list of FaB majors missing results or rounds
  "fab-prices": "../../netlify/functions/sync-fab-prices.mts", // Cardmarket EUR prices for FaB cards; needs the cardmarket_prices migration
};

const USAGE = `usage: run.ts <job> [<job> ...] [--dry-run] | --check | --help
jobs: ${Object.keys(JOBS).join(", ")}
env:  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (digest: DISCORD_DIGEST_WEBHOOK, results-announce: DISCORD_RESULTS_WEBHOOK, fab-imports: DISCORD_IMPORTS_WEBHOOK, optional)
--dry-run: results-announce and fab-imports (print the Discord payloads), sync-magicgg and fab-prices (print the rows); writes nothing`;

async function load(job: string): Promise<() => Promise<unknown>> {
  const mod = await import(new URL(JOBS[job], import.meta.url).href);
  if (typeof mod.default !== "function") throw new Error(`${job}: no default export`);
  return mod.default;
}

async function main() {
  const all = process.argv.slice(2);
  const dryRun = all.includes("--dry-run");
  const args = all.filter((a) => a !== "--dry-run");
  if (!args.length || args.includes("--help") || args.includes("-h")) { console.log(USAGE); return; }

  const unknown = args.filter((a) => a !== "--check" && !(a in JOBS));
  if (unknown.length) { console.error(`unknown job: ${unknown.join(", ")}\n${USAGE}`); process.exit(2); }

  if (args.includes("--check")) {
    for (const job of Object.keys(JOBS)) { await load(job); console.log(`ok   ${job}`); }
    const missing = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY"].filter((k) => !process.env[k] && !(k === "SUPABASE_URL" && process.env.NEXT_PUBLIC_SUPABASE_URL));
    console.log(missing.length ? `env missing: ${missing.join(", ")}` : "env ok");
    return;
  }

  // the functions read NEXT_PUBLIC_SUPABASE_URL (the Netlify site env name)
  if (process.env.SUPABASE_URL) process.env.NEXT_PUBLIC_SUPABASE_URL ||= process.env.SUPABASE_URL;
  const DRY_RUN_ENV: Record<string, string> = { "results-announce": "RESULTS_ANNOUNCE_DRY_RUN", "fab-imports": "FAB_IMPORTS_DRY_RUN", "sync-magicgg": "MAGICGG_DRY_RUN", "fab-prices": "FAB_PRICES_DRY_RUN" };
  if (dryRun) {
    if (args.some((j) => !DRY_RUN_ENV[j])) { console.error(`--dry-run only works with ${Object.keys(DRY_RUN_ENV).join(", ")}`); process.exit(2); }
    for (const j of args) process.env[DRY_RUN_ENV[j]] = "1";
  }
  // sync-magicgg and fab-prices dry runs fall back to the public project URL and anon key by themselves
  const selfContained = dryRun && args.every((j) => j === "sync-magicgg" || j === "fab-prices");
  if (!selfContained && (!process.env.NEXT_PUBLIC_SUPABASE_URL || !(process.env.SUPABASE_SERVICE_ROLE_KEY || (dryRun && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)))) {
    console.error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set");
    process.exit(2);
  }

  let failed = 0;
  for (const job of args) {
    const t = Date.now();
    try {
      const res = await (await load(job))();
      const text = res instanceof Response ? await res.text() : String(res ?? "");
      console.log(`ok   ${job} (${((Date.now() - t) / 1000).toFixed(1)}s): ${text}`);
    } catch (e) {
      failed++;
      console.error(`FAIL ${job} (${((Date.now() - t) / 1000).toFixed(1)}s):`, e instanceof Error ? e.message : e);
    }
  }
  if (failed) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
