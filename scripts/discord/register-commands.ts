// Register the bot's slash commands with Discord. Replaces the whole set each run (PUT), so a
// removed command disappears too.
//
//   node --experimental-strip-types --no-warnings scripts/discord/register-commands.ts --dry-run
//   DISCORD_APP_ID=... DISCORD_BOT_TOKEN=... node --experimental-strip-types --no-warnings scripts/discord/register-commands.ts [--guild <id>] [--global]
//
// --guild <id> (or DISCORD_GUILD_ID) registers in one server, live at once: use it to test.
// --global registers everywhere the app is installed. With neither flag, global.
// --clear sends an empty list instead, removing the commands from that scope.
// The token is read from the environment and never printed.
import { COMMANDS } from "../../supabase/functions/discord-bot/index.ts";

const args = process.argv.slice(2);
const flagValue = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const dry = args.includes("--dry-run");
const guild = flagValue("--guild") ?? process.env.DISCORD_GUILD_ID;
const global = args.includes("--global") || !guild;
const body = args.includes("--clear") ? [] : COMMANDS;

if (dry) {
  console.log(JSON.stringify(COMMANDS, null, 2));
  console.error(`dry run: ${COMMANDS.length} commands, would PUT to ${[guild && `guild ${guild}`, global && "global"].filter(Boolean).join(" and ")}`);
  process.exit(0);
}

const app = process.env.DISCORD_APP_ID, token = process.env.DISCORD_BOT_TOKEN;
if (!app || !token) {
  console.error("Set DISCORD_APP_ID and DISCORD_BOT_TOKEN (Discord developer portal: General Information and Bot pages).");
  process.exit(1);
}
if (!/^\d+$/.test(app) || (guild && !/^\d+$/.test(guild))) {
  console.error("DISCORD_APP_ID and the guild id are numbers.");
  process.exit(1);
}

async function put(path: string, label: string) {
  const res = await fetch(`https://discord.com/api/v10${path}`, {
    method: "PUT",
    headers: { authorization: `Bot ${token}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`${label}: HTTP ${res.status} ${text.slice(0, 500)}`);
    process.exitCode = 1;
    return;
  }
  const names = (JSON.parse(text) as { name: string }[]).map((c) => `/${c.name}`).join(" ");
  console.log(`${label}: ${names ? `registered ${names}` : "cleared"}`);
}

if (guild) await put(`/applications/${app}/guilds/${guild}/commands`, `guild ${guild}`);
if (global) await put(`/applications/${app}/commands`, "global");
