// Runs a scheduled sync outside Netlify (GitHub Actions or locally) by calling the Netlify
// function's handler as-is, so there is one copy of each job's logic. Jobs still log to sync_runs
// under their usual names and write the same way (limitless through endstep-bot revisions).
//
//   node --experimental-strip-types scripts/sync/run.ts <job> [<job> ...]
//   node --experimental-strip-types scripts/sync/run.ts --check   import every job, no network, no writes
//   node --experimental-strip-types scripts/sync/run.ts --help
//   node --experimental-strip-types scripts/sync/run.ts results-announce --dry-run   print payloads, write nothing
//
// Env: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY.
//      digest also reads DISCORD_DIGEST_WEBHOOK (skips cleanly when unset).
//      results-announce reads DISCORD_RESULTS_WEBHOOK (skips cleanly when unset). With --dry-run the
//      service key is optional: NEXT_PUBLIC_SUPABASE_ANON_KEY is enough to read.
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
  videos: "../../netlify/functions/sync-videos.mts",
  news: "../../netlify/functions/sync-news.mts",
  digest: "../../netlify/functions/weekly-digest.mts",
  "notify-follows": "../../netlify/functions/notify-follows.mts", // draft: run after result imports, e.g. limitless notify-follows
  "refresh-matchups": "../../netlify/functions/refresh-matchups.mts", // after match imports; needs the hero_matchup_monthly migration
  "refresh-summaries": "../../netlify/functions/refresh-summaries.mts", // after result imports; skips until the precomputed_summaries migration is applied
  "refresh-facts": "../../netlify/functions/refresh-facts.mts", // after imports; needs the facts migration; dry run: scripts/facts-refresh.ts --dry-run
  "results-announce": "../../netlify/functions/results-announce.mts", // workflow schedule commented out until the webhook secret exists
};

const USAGE = `usage: run.ts <job> [<job> ...] [--dry-run] | --check | --help
jobs: ${Object.keys(JOBS).join(", ")}
env:  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (digest: DISCORD_DIGEST_WEBHOOK, results-announce: DISCORD_RESULTS_WEBHOOK, optional)
--dry-run: results-announce only, prints the Discord payloads and writes nothing`;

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
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= process.env.SUPABASE_URL;
  if (dryRun) {
    if (args.some((j) => j !== "results-announce")) { console.error("--dry-run only works with results-announce"); process.exit(2); }
    process.env.RESULTS_ANNOUNCE_DRY_RUN = "1";
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !(process.env.SUPABASE_SERVICE_ROLE_KEY || (dryRun && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY))) {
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
