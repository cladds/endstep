// Fetches every news feed once and prints what the sync would store. No DB, no writes.
//   node --experimental-strip-types --no-warnings scripts/news-dry-run.ts [source-id ...]
import { GAME_KEYWORDS, NEWS_SOURCES } from "../lib/news-sources.ts";
import { fetchFeed, parseFeed, tagGame } from "../lib/news-feed.ts";

const only = process.argv.slice(2);
const ok: string[] = [], bad: string[] = [];
for (const src of NEWS_SOURCES.filter((s) => !only.length || only.includes(s.id))) {
  try {
    const res = await fetchFeed(src.feed_url);
    if (res.status !== 200) { bad.push(`${src.id} HTTP ${res.status}`); console.log(`FAIL ${src.id}: HTTP ${res.status}\n`); continue; }
    const parsed = parseFeed(res.body, res.final_url);
    const kept = parsed.filter((it) => it.published_at).map((it) => ({ ...it, game: tagGame(src, it, GAME_KEYWORDS) })).filter((it) => it.game !== undefined);
    const games = Object.entries(kept.reduce<Record<string, number>>((a, it) => ((a[it.game ?? "none"] = (a[it.game ?? "none"] ?? 0) + 1), a), {})).map(([g, n]) => `${g}:${n}`).join(" ");
    (parsed.length ? ok : bad).push(parsed.length ? `${src.id} ${kept.length}/${parsed.length}` : `${src.id} no items`);
    console.log(`${parsed.length ? "ok  " : "FAIL"} ${src.id}: ${parsed.length} items, ${kept.length} kept [${games}] etag=${res.etag ? "yes" : "no"} last-modified=${res.last_modified ? "yes" : "no"}`);
    for (const it of kept.slice(0, 3)) console.log(`     ${it.published_at?.slice(0, 10)} [${it.game ?? "-"}] ${it.title}\n       ${it.url}\n       ${it.snippet ?? "(no snippet)"}`);
    console.log("");
  } catch (e) {
    bad.push(`${src.id} ${e instanceof Error ? e.message : e}`);
    console.log(`FAIL ${src.id}: ${e instanceof Error ? e.message : e}\n`);
  }
}
console.log(`worked (${ok.length}): ${ok.join(", ")}\nfailed (${bad.length}): ${bad.join(", ") || "none"}`);
