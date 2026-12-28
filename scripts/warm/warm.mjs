// Post-deploy cache warm. Each deploy starts with an empty page cache, so the first visitor to every
// page waits for a full render. This waits for the new deploy, then loads the daily game's lists and
// today's puzzles, then visits the pages people land on: game hubs and their main pages, then the heroes, events and players those pages link to.
//
//   node scripts/warm/warm.mjs [sha]     (WARM_BASE, default https://endstep.wiki; WARM_MAX pages, default 150)
//
// One request at a time with a pause, so the database sees a trickle, not a burst. A slow or failed
// page means the database is busy: back off before the next one.
const BASE = process.env.WARM_BASE ?? "https://endstep.wiki";
const MAX = Number(process.env.WARM_MAX ?? 150);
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
    // query string skips Cloudflare's cached copy, which otherwise shows the old commit for an hour
    const live = (await get(`/version?t=${Date.now()}`)).body.trim();
    if (live && sha.startsWith(live)) break;
    if (i >= 80) { console.log(`deploy for ${sha} not live after 20 minutes (live: ${live || "?"}), warming anyway`); break; }
    await sleep(15000);
  }
}

const games = ["fab", "ptcg"];
// the daily game first: a deploy empties its lists too, and the first player would wait for them
const puzzle = Math.floor((Date.now() - Date.parse("2026-12-23T00:00:00Z")) / 864e5) + 1; // LAUNCH in lib/daily.ts
const daily = [...["card", "art", "champion", "deepcut"].map((m) => `/api/daily/${m}/list`),
  `/api/daily/art/image?n=${puzzle}`, `/api/daily/deepcut/day?n=${puzzle}`,
  ...["", "/deepcut", "/card", "/art", "/champion"].map((p) => `/fab/daily${p}`)];
const core = ["/", "/events", "/news", ...games.flatMap((g) => ["", "/events", "/meta", "/decks", "/archetypes", "/players", "/ratings", "/matchups", "/records", "/champions", "/facts", "/cards"].map((p) => `/${g}${p}`))];
const seen = new Set();
const queue = [...daily, ...core];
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
    await sleep(r.status !== 200 || r.ms > 3000 ? 5000 : 500);
  }
}
const t0 = Date.now();
await worker();
console.log(`warmed ${done} pages in ${Math.round((Date.now() - t0) / 1000)}s: ${slow} slow, ${failed} failed`);
