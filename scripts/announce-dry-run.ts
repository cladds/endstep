// Builds the results-announce posts for recent majors against live data (read only, public key) and
// writes them to a JSON file: Discord payload, X/Bluesky post and Reddit/Discord post per event.
// Ignores event_announcements, so it shows everything in the window. No writes, no Discord.
//
//   node --experimental-strip-types --no-warnings scripts/announce-dry-run.ts [--days=30] [--out=file.json] [game ...]
import { register } from "node:module";
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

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

const args = process.argv.slice(2);
const opt = (k: string) => args.find((a) => a.startsWith(`--${k}=`))?.split("=")[1];
const days = Number(opt("days") ?? 30);
const out = opt("out") ?? "announce-dry.json";
const games = args.filter((a) => !a.startsWith("--"));

const { announce } = await import("../netlify/functions/results-announce.mts");
const { shortPost, longPost, embedSize } = await import("../lib/announce.ts");

const res = await announce({ db, days, games: games.length ? games : ["fab", "ptcg"], dryRun: true, limit: 200, log: (s) => console.error(s) });
const rows = res.map((r) => ({
  event: `${r.event.game}/${r.event.slug}`,
  date: r.event.date,
  embed_chars: embedSize(r.payload),
  error: r.error,
  discord: r.payload,
  short: shortPost(r.event),
  short_chars: [...shortPost(r.event)].length,
  long: longPost(r.event),
}));
writeFileSync(out, JSON.stringify(rows, null, 2));
for (const r of rows) console.log(`${r.date} ${r.event}  embed ${r.embed_chars}  short ${r.short_chars}${r.error ? `  ERROR ${r.error}` : ""}`);
console.log(`${rows.length} posts -> ${out}`);
