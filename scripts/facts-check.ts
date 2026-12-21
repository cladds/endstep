// Runs every facts generator against live data (read only, public key) and prints the facts.
//
//   node --experimental-strip-types --no-warnings scripts/facts-check.ts [game ...]
//
// Prints game facts for each game (default fab and ptcg), then player, hero and event facts for a
// few sample ids picked from those facts' pages. Check the printed numbers against the linked pages.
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
const db = createClient(SUPABASE, ANON, { auth: { persistSession: false } });
const { gameFacts, playerFacts, heroFacts, eventFacts, pickDaily } = await import("../lib/facts.ts");
type Fact = Awaited<ReturnType<typeof gameFacts>>[number];

const show = (title: string, fs: Fact[]) => {
  console.log(`\n== ${title} (${fs.length})`);
  for (const f of fs) console.log(`[${f.kind}] ${f.text}\n    ${f.href}`);
};
const time = async <T>(label: string, p: Promise<T>) => { const t = Date.now(); const r = await p; console.log(`   (${label}: ${Date.now() - t} ms)`); return r; };

async function idFor(table: string, slug: string, game?: string) {
  let q = db.from(table).select("id").eq("slug", slug);
  if (game) q = q.eq("game_id", game);
  const { data } = await q.maybeSingle();
  return (data as { id: string } | null)?.id ?? null;
}

const games = process.argv.slice(2).length ? process.argv.slice(2) : ["fab", "ptcg"];
for (const game of games) {
  const facts = await time(`${game} game facts`, gameFacts(db, game));
  show(`${game}: game`, facts);
  console.log(`\n   today's pick: ${pickDaily(facts, 3, game).map((f) => f.key).join(", ")}`);

  // sample scoped facts from pages the game facts point at
  const players = [...new Set(facts.map((f) => f.href.match(/^\/players\/([^/#?]+)/)?.[1]).filter(Boolean))].slice(0, 3) as string[];
  const heroes = [...new Set(facts.map((f) => f.href.match(/\/archetypes\/([^/#?]+)/)?.[1]).filter(Boolean))].slice(0, 2) as string[];
  const events = [...new Set(facts.map((f) => f.href.match(/\/events\/([^/#?]+)/)?.[1]).filter(Boolean))].slice(0, 3) as string[];
  for (const s of players) { const id = await idFor("players", s); if (id) show(`${game}: player ${s}`, await time("player", playerFacts(db, id))); }
  for (const s of heroes) { const id = await idFor("archetypes", s, game); if (id) show(`${game}: ${game === "fab" ? "hero" : "deck"} ${s}`, await time("hero", heroFacts(db, id))); }
  for (const s of events) { const id = await idFor("events", s, game); if (id) show(`${game}: event ${s}`, await time("event", eventFacts(db, id))); }
}
