// Runs a scheduled sync outside Netlify (GitHub Actions or locally) by calling the Netlify
// function's handler as-is, so there is one copy of each job's logic. Jobs still log to sync_runs
// under their usual names and write the same way (limitless through endstep-bot revisions).
//
//   node --experimental-strip-types scripts/sync/run.ts <job> [<job> ...]
//   node --experimental-strip-types scripts/sync/run.ts --check   import every job, no network, no writes
//   node --experimental-strip-types scripts/sync/run.ts --help
//
// Env: SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY.
//      digest also reads DISCORD_DIGEST_WEBHOOK (skips cleanly when unset).

const JOBS: Record<string, string> = {
  cards: "../../netlify/functions/sync-cards.mts",
  "pokemon-cards": "../../netlify/functions/sync-pokemon-cards.mts",
  "op-cards": "../../netlify/functions/sync-op-cards.mts", // draft: no Netlify schedule, run here only
  "ygo-cards": "../../netlify/functions/sync-ygo-cards.mts", // draft: not in the GitHub Actions schedule yet
  "mtg-cards": "../../netlify/functions/sync-mtg-cards.mts", // not in the workflow yet
  limitless: "../../netlify/functions/sync-limitless.mts",
  "refresh-matchups": "../../netlify/functions/refresh-matchups.mts", // after match imports; needs the hero_matchup_monthly migration
  videos: "../../netlify/functions/sync-videos.mts",
  news: "../../netlify/functions/sync-news.mts",
  digest: "../../netlify/functions/weekly-digest.mts",
};

const USAGE = `usage: run.ts <job> [<job> ...] | --check | --help
jobs: ${Object.keys(JOBS).join(", ")}
env:  SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (digest: DISCORD_DIGEST_WEBHOOK, optional)`;

async function load(job: string): Promise<() => Promise<unknown>> {
  const mod = await import(new URL(JOBS[job], import.meta.url).href);
  if (typeof mod.default !== "function") throw new Error(`${job}: no default export`);
  return mod.default;
}

async function main() {
  const args = process.argv.slice(2);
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
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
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
