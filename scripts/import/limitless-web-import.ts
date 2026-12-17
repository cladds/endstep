// Turns a Limitless web crawl (sources/limitless-web.ts) into endstep-bot revisions:
// events, decks (archetypes), players and results. Reruns skip anything already imported (by source_key).
//
//   node --experimental-strip-types scripts/import/limitless-web-import.ts <host> <out-dir> [--min-players 0]
//
// Players are keyed by their Limitless player id. We deliberately do not merge them with players from
// other games by name: cross-game identity needs a human to confirm it.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { slugify, uniqueSlug } from "../../lib/import/core.ts";
import type { WebTournament } from "./sources/limitless-web.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";

type Site = { game: string; tier: (name: string) => string; format: (f: string | null) => string };
const SITES: Record<string, Site> = {
  "limitlesstcg.com": {
    game: "ptcg",
    tier: (n) =>
      /world championship/i.test(n) ? "world_championship" :
      /players cup|online|limitless/i.test(n) ? "online" :
      /international|^(NA|EU|LA|OC|MS)IC\b/i.test(n) ? "international" :
      /championships? \d{4}|nationals/i.test(n) ? "national" :
      /regional|^champions league|^cl .*(open league)?$/i.test(n) && !/ extra$/i.test(n) ? "regional" :
      /special|^cl .*extra$|open|cup|spe$/i.test(n) ? "special_event" :
      /league cup/i.test(n) ? "league_cup" : "other",
    // Limitless marks Japanese events "standard-jp" / "expanded-jp"
    format: (f) => (f?.startsWith("standard") ? "standard" : f?.startsWith("expanded") ? "expanded" : f === "glc" ? "glc" : "other"),
  },
};

type Rev = { kind: string; id: string; data: Record<string, unknown>; summary: string; source: string };
async function api<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${SUPABASE}/rest/v1/${path}`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const page = (await r.json()) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}
function sqlFiles(dir: string, name: string, rows: Rev[], per = 400) {
  for (let i = 0, n = 1; i < rows.length; i += per, n++) {
    const body = rows.slice(i, i + per).map((r) =>
      `('${r.kind}', '${r.id}', '${JSON.stringify(r.data).replace(/'/g, "''")}'::jsonb, '${r.summary.replace(/'/g, "''")}', '${r.source.replace(/'/g, "''")}', '${BOT}')`).join(",\n");
    writeFileSync(`${dir}/${name}-${String(n).padStart(3, "0")}.sql`,
      `begin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\ninsert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n${body};\ncommit;\n`);
  }
}

async function main() {
  const [host, outDir, ...rest] = process.argv.slice(2);
  if (rest.includes("--upcoming")) return upcoming(host, outDir);
  const site = SITES[host];
  if (!site || !outDir) throw new Error(`usage: limitless-web-import.ts <${Object.keys(SITES).join("|")}> <out-dir>`);
  const minPlayers = rest.includes("--min-players") ? Number(rest[rest.indexOf("--min-players") + 1]) : 0;
  mkdirSync(outDir, { recursive: true });
  const tournaments: WebTournament[] = JSON.parse(readFileSync(`.scrape/limitless-web/${host}/tournaments.json`, "utf8"));
  const g = site.game;

  const events = await api<Record<string, any>>(`events?select=*&game_id=eq.${g}`);
  const decks = await api<{ id: string; slug: string; name: string; attributes: any }>(`archetypes?select=id,slug,name,attributes&game_id=eq.${g}`);
  const players = await api<{ id: string; slug: string; source_key: string | null }>("players?select=id,slug,source_key");
  const results = await api<{ source_key: string | null }>(`results?select=source_key&source_key=like.limitless*`);

  const eventByKey = new Map(events.filter((e) => e.source_key).map((e) => [e.source_key, e]));
  const eventSlugs = new Set(events.map((e) => e.slug));
  const playerSlugs = new Set(players.map((p) => p.slug));
  const playerByKey = new Map(players.filter((p) => p.source_key).map((p) => [p.source_key!, p.id]));
  const deckSlugs = new Set(decks.map((d) => d.slug));
  const deckByKey = new Map(decks.map((d) => [d.attributes?.limitless_id ? `${d.attributes.limitless_id}` : `name:${d.name.toLowerCase()}`, d.id]));
  const resultKeys = new Set(results.map((r) => r.source_key));

  const revs = { event: [] as Rev[], archetype: [] as Rev[], player: [] as Rev[], result: [] as Rev[] };
  const tiers: Record<string, number> = {};
  for (const t of tournaments) {
    if ((t.players ?? 0) < minPlayers || !t.standings.length) continue;
    const key = `limitless:${host}:${t.id}`;
    const url = `https://${host}/tournaments/${t.id}`;
    const found = eventByKey.get(key);
    const existing = found ? Object.fromEntries(Object.entries(found).filter(([k]) => k !== "created_at" && k !== "updated_at")) : undefined;
    const year = t.date.slice(0, 4);
    const name = t.name.includes(year) ? t.name : `${t.name} ${year}`;
    const tier = site.tier(t.name);
    tiers[tier] = (tiers[tier] ?? 0) + 1;
    const eventId = existing?.id ?? randomUUID();
    const city = t.name.replace(/^(regional|international|special event|world championships?)\s*/i, "").replace(/\s*(championship|regional)s?$/i, "").trim() || null;
    if (existing && existing.player_count && results.some((r) => r.source_key?.startsWith(`${key}:`))) continue;   // already has standings
    revs.event.push({ kind: "event", id: eventId, source: url, summary: existing ? "Import: standings for an upcoming event" : "Import: event standings from Limitless",
      data: { ...(existing ?? {}), id: eventId, game_id: g, slug: existing?.slug ?? uniqueSlug(slugify(name), eventSlugs), name: existing?.name ?? name, tier, format: site.format(t.format), season: year,
        start_date: t.date, end_date: null, city: tier === "world_championship" ? null : city, country: /^[A-Z]{2}$/.test(t.country ?? "") ? t.country : null, player_count: t.players,
        is_online: tier === "online", coverage_url: url, source_key: key, deleted_at: null } });
    eventSlugs.add(revs.event.at(-1)!.data.slug as string);

    const seen = new Set<string>();   // a player listed twice in one event keeps their best (first) finish
    for (const s of t.standings) {
      // deck: keyed by Limitless deck id, falling back to name
      let archetypeId: string | null = null;
      if (s.deck) {
        const dk = s.deckId ? `${s.deckId}` : `name:${s.deck.toLowerCase()}`;
        archetypeId = deckByKey.get(dk) ?? deckByKey.get(`name:${s.deck.toLowerCase()}`) ?? null;
        if (!archetypeId) {
          archetypeId = randomUUID();
          const slug = uniqueSlug(slugify(s.deck), deckSlugs); deckSlugs.add(slug);
          revs.archetype.push({ kind: "archetype", id: archetypeId, source: s.deckId ? `https://${host}/decks/${s.deckId}` : url, summary: "Import: deck archetype from Limitless",
            data: { id: archetypeId, game_id: g, slug, name: s.deck, card_id: null, attributes: { limitless_id: s.deckId, icons: s.icons }, deleted_at: null } });
          deckByKey.set(dk, archetypeId); deckByKey.set(`name:${s.deck.toLowerCase()}`, archetypeId);
        }
      }
      const pk = s.playerId ? `limitless:${host}:player:${s.playerId}` : `limitless:${host}:name:${s.name.toLowerCase()}`;
      let playerId = playerByKey.get(pk);
      if (!playerId) {
        playerId = randomUUID();
        const slug = uniqueSlug(slugify(s.name), playerSlugs); playerSlugs.add(slug);
        revs.player.push({ kind: "player", id: playerId, source: s.playerId ? `https://${host}/players/${s.playerId}` : url, summary: "Import: player from Limitless standings",
          data: { id: playerId, slug, name: s.name, country: /^[A-Z]{2}$/.test(s.country ?? "") ? s.country : null, source_key: pk, deleted_at: null } });
        playerByKey.set(pk, playerId);
      }
      if (seen.has(playerId)) continue;
      seen.add(playerId);
      const rk = `${key}:${s.rank}:${s.playerId ?? s.name}`;
      if (resultKeys.has(rk)) continue;
      const id = randomUUID();
      revs.result.push({ kind: "result", id, source: url, summary: "Import: standings from Limitless",
        data: { id, event_id: eventId, player_id: playerId, archetype_id: archetypeId, placement: s.rank, placement_label: null,
          decklist_url: s.listId ? `https://${host}/decks/list/${s.listId}` : null, source_key: rk, deleted_at: null } });
    }
  }
  // order matters: events, decks and players must exist before results reference them
  sqlFiles(outDir, "1-events", revs.event);
  sqlFiles(outDir, "2-archetypes", revs.archetype);
  sqlFiles(outDir, "3-players", revs.player);
  sqlFiles(outDir, "4-results", revs.result);
  console.log({ events: revs.event.length, archetypes: revs.archetype.length, players: revs.player.length, results: revs.result.length, tiers });
}
// Upcoming events: create them with date, place and the official info link. The standings import
// later fills the same rows (matched by source_key).
async function upcoming(host: string, outDir: string) {
  const site = SITES[host];
  mkdirSync(outDir, { recursive: true });
  const list: { id: string; date: string; country: string | null; name: string; format: string | null; info: string | null }[] =
    JSON.parse(readFileSync(`.scrape/limitless-web/${host}/upcoming.json`, "utf8"));
  const events = await api<Record<string, any>>(`events?select=*&game_id=eq.${site.game}`);
  const byKey = new Map(events.filter((e) => e.source_key).map((e) => [e.source_key, e]));
  const slugs = new Set(events.map((e) => e.slug));
  const revs: Rev[] = [];
  for (const t of list) {
    const key = `limitless:${host}:${t.id}`, url = `https://${host}/tournaments/${t.id}`;
    const old = byKey.get(key);
    const year = t.date.slice(0, 4);
    const name = t.name.includes(year) ? t.name : `${t.name} ${year}`;
    const tier = site.tier(t.name);
    const city = t.name.replace(/^(regional|international|special event|world championships?)\s*/i, "").replace(/\s*(championship|regional)s?$/i, "").trim() || null;
    const row = { ...(old ?? {}), id: old?.id ?? randomUUID(), game_id: site.game, slug: old?.slug ?? uniqueSlug(slugify(name), slugs), name: old?.name ?? name,
      tier, format: site.format(t.format), season: year, start_date: t.date, city: tier === "world_championship" ? null : city,
      country: /^[A-Z]{2}$/.test(t.country ?? "") ? t.country : null, is_online: tier === "online", info_url: t.info, coverage_url: url, source_key: key, deleted_at: null };
    if (old && old.start_date === row.start_date && old.info_url === row.info_url) continue;
    delete (row as any).created_at; delete (row as any).updated_at;
    revs.push({ kind: "event", id: row.id, source: url, summary: old ? "Import: upcoming event details changed" : "Import: upcoming event", data: row });
  }
  sqlFiles(outDir, "0-upcoming", revs);
  console.log({ upcoming: revs.length });
}

main().catch((e) => { console.error(e); process.exit(1); });
