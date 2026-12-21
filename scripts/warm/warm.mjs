// Post-deploy cache warm. Each deploy starts with an empty page cache, so the first visitor to every
// page waits for a full render. This waits for the new deploy, then visits the pages people land on:
// game hubs and their main pages, then the heroes, events and players those pages link to.
//
//   node scripts/warm/warm.mjs [sha]     (WARM_BASE, default https://endstep.wiki; WARM_MAX pages, default 250)
//
// Two requests at a time, so the database (Supabase free tier, 500 MB RAM) sees a trickle, not a burst.
const BASE = process.env.WARM_BASE ?? "https://endstep.wiki";
const MAX = Number(process.env.WARM_MAX ?? 250);
const sha = process.argv[2];
const UA = "EndstepCacheWarm/1.0 (+https://endstep.wiki)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(path) {
  const t = Date.now();
  try {
    const r = await fetch(BASE + path, { headers: { "user-agent": UA }, redirect: "follow", signal: AbortSignal.timeout(60000) });
    const body = await r.text();
    return { path, status: r.status, ms: Date.now() - t, body };
  } catch (e) {
    return { path, status: 0, ms: Date.now() - t, body: "", error: String(e) };
  }
}

// wait for the deploy built from this commit (up to 20 minutes)
if (sha) {
  for (let i = 0; ; i++) {
    const live = (await get("/version")).body.trim();
    if (live && sha.startsWith(live)) break;
    if (i >= 80) { console.log(`deploy for ${sha} not live after 20 minutes (live: ${live || "?"}), warming anyway`); break; }
    await sleep(15000);
  }
}

const games = ["fab", "ptcg"];
const core = ["/", "/events", "/news", ...games.flatMap((g) => ["", "/events", "/meta", "/decks", "/archetypes", "/players", "/ratings", "/matchups", "/records", "/champions", "/facts", "/cards"].map((p) => `/${g}${p}`))];
const seen = new Set();
const queue = [...core];
const links = (html) => [...html.matchAll(/href="(\/(?:fab|ptcg)\/(?:archetypes|events)\/[^"?#]+|\/players\/[^"?#/]+)"/g)].map((m) => m[1]);

let done = 0, slow = 0, failed = 0;
async function worker() {
  while (queue.length && done < MAX) {
    const path = queue.shift();
    if (seen.has(path)) continue;
    seen.add(path);
    const r = await get(path);
    done++;
    if (r.status !== 200) { failed++; console.log(`${r.status} ${path} ${r.error ?? ""}`); }
    else if (r.ms > 3000) { slow++; console.log(`slow ${r.ms}ms ${path}`); }
    // follow links from the hubs and list pages only, so the crawl stays on the busiest pages
    if (core.includes(path)) for (const l of links(r.body)) if (!seen.has(l)) queue.push(l);
  }
}
const t0 = Date.now();
await Promise.all([worker(), worker()]);
console.log(`warmed ${done} pages in ${Math.round((Date.now() - t0) / 1000)}s: ${slow} slow, ${failed} failed`);
