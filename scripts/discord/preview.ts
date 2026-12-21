// Run bot commands against live data without Discord: calls the handlers directly with the public
// read-only key and prints each reply as text. Writes nothing.
//
//   node --experimental-strip-types --no-warnings scripts/discord/preview.ts player name=lexi-hoffman
//   node --experimental-strip-types --no-warnings scripts/discord/preview.ts meta game=fab period=30
//   node --experimental-strip-types --no-warnings scripts/discord/preview.ts --autocomplete player name=mich
//   add --json for the raw payload Discord would get
import { createClient } from "@supabase/supabase-js";
import { autocomplete, runCommand, type Reply } from "../../supabase/functions/discord-bot/index.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only (same as scripts/compute-ratings.ts)

const args = process.argv.slice(2);
const json = args.includes("--json"), auto = args.includes("--autocomplete");
const [name, ...rest] = args.filter((a) => !a.startsWith("--"));
if (!name) { console.error("usage: preview.ts [--json] [--autocomplete] <command> key=value ..."); process.exit(1); }
const pairs = rest.map((a) => { const i = a.indexOf("="); return [a.slice(0, i), a.slice(i + 1)] as const; });
// with --autocomplete the last option is the one being typed
const options = pairs.map(([k, v], i) => ({ name: k, type: 3, value: v, ...(auto && i === pairs.length - 1 ? { focused: true } : {}) }));

const ctx = {
  db: createClient(SUPABASE, ANON, { auth: { persistSession: false, autoRefreshToken: false } }),
  today: new Date().toISOString().slice(0, 10),
};

const t0 = Date.now();
if (auto) {
  const choices = await autocomplete(name, options, ctx);
  console.log((choices as { name: string; value: string }[]).map((c) => `${c.name}  ->  ${c.value}`).join("\n") || "(no choices)");
  console.error(`${Date.now() - t0} ms`);
  process.exit(0);
}
const r: Reply = await runCommand(name, options, ctx);
const ms = Date.now() - t0;
if (json) console.log(JSON.stringify(r, null, 2));
else {
  if (r.content) console.log(r.content + (r.flags === 64 ? "   (only you can see this)" : ""));
  for (const e of r.embeds ?? []) {
    console.log(`[${e.title}](${e.url})`);
    if (e.description) console.log(e.description);
    for (const f of e.fields ?? []) console.log(`${f.inline ? "" : "\n"}${f.name}: ${f.value.includes("\n") ? "\n" + f.value : f.value}`);
    if (e.image) console.log(`image: ${e.image.url}`);
    if (e.footer) console.log(`-- ${e.footer.text}`);
  }
}
console.error(`/${name} in ${ms} ms${ms > 2200 ? " (would be deferred)" : ""}`);
