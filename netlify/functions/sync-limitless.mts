import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { LIMITLESS_SITES, LIMITLESS_UA, country2, eventNaming, parseList, parseStandings, parseUpcoming } from "../../lib/import/limitless.ts";
import { slugify } from "../../lib/import/core.ts";
import { logged } from "../lib/sync-log.mts";

// Every 6 hours (was hourly; cut to save Netlify credits): keep Pokémon events current from limitlesstcg.com (robots.txt allows crawling; honest UA,
// a few requests per run). Each run:
//   1. refreshes upcoming events (new ones, changed dates, info links)
//   2. imports standings for at most one finished event we don't have results for yet
// Everything is written as endstep-bot revisions with the Limitless page as source, so it goes live.
const HOST = "limitlesstcg.com";
const SITE = LIMITLESS_SITES[HOST];
const BOT = "b0000000-0000-4000-8000-000000000001";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Rev = { entity_kind: string; entity_id: string; data: Record<string, unknown>; summary: string; source_url: string; author_id: string };
const rev = (kind: string, data: Record<string, unknown>, summary: string, source: string): Rev =>
  ({ entity_kind: kind, entity_id: data.id as string, data, summary, source_url: source, author_id: BOT });
const strip = (row: Record<string, any>) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== "created_at" && k !== "updated_at"));

async function page(path: string) {
  const r = await fetch(`https://${HOST}${path}`, { headers: { "user-agent": LIMITLESS_UA } });
  if (!r.ok) throw new Error(`${HOST}${path}: ${r.status}`);
  return r.text();
}

/** Slugs already used, for a set of candidate bases (base and base-N). */
async function takenSlugs(supabase: SupabaseClient, table: string, bases: string[]) {
  const taken = new Set<string>();
  for (let i = 0; i < bases.length; i += 100) {
    const chunk = bases.slice(i, i + 100);
    const { data } = await supabase.from(table).select("slug").in("slug", chunk);
    for (const r of data ?? []) taken.add(r.slug);
  }
  for (const b of [...new Set(bases)].filter((b) => taken.has(b))) {
    const { data } = await supabase.from(table).select("slug").like("slug", `${b}-%`);
    for (const r of data ?? []) taken.add(r.slug);
  }
  return taken;
}
function claim(base: string, taken: Set<string>) {
  let s = base || "x";
  for (let n = 2; taken.has(s); n++) s = `${base}-${n}`;
  taken.add(s);
  return s;
}

async function insert(supabase: SupabaseClient, revs: Rev[]) {
  for (let i = 0; i < revs.length; i += 400) {
    const { error } = await supabase.from("revisions").insert(revs.slice(i, i + 400));
    if (error) throw new Error(`revisions: ${error.message}`);
  }
}

async function upcoming(supabase: SupabaseClient) {
  const list = parseUpcoming(await page("/tournaments/upcoming"));
  const keys = list.map((t) => `limitless:${HOST}:${t.id}`);
  const { data: have } = await supabase.from("events").select("*").in("source_key", keys);
  const byKey = new Map((have ?? []).map((e) => [e.source_key, e]));
  const fresh = list.filter((t) => !byKey.has(`limitless:${HOST}:${t.id}`));
  const taken = await takenSlugs(supabase, "events", fresh.map((t) => slugify(eventNaming(t.name, t.date).name)));
  const revs: Rev[] = [];
  for (const t of list) {
    const key = `limitless:${HOST}:${t.id}`, url = `https://${HOST}/tournaments/${t.id}`;
    const old = byKey.get(key);
    if (old && old.start_date === t.date && (old.info_url ?? null) === t.info) continue;
    const n = eventNaming(t.name, t.date), tier = SITE.tier(t.name);
    revs.push(rev("event", {
      ...(old ? strip(old) : {}), id: old?.id ?? randomUUID(), game_id: SITE.game, slug: old?.slug ?? claim(slugify(n.name), taken), name: old?.name ?? n.name,
      tier, format: SITE.format(t.format), season: n.year, start_date: t.date, city: tier === "world_championship" || tier === "national" ? null : n.city,
      country: country2(t.country), is_online: tier === "online", info_url: t.info, coverage_url: url, source_key: key, deleted_at: null,
    }, old ? "Sync: upcoming event changed" : "Sync: upcoming event", url));
  }
  await insert(supabase, revs);
  return revs.length;
}

async function oneFinished(supabase: SupabaseClient) {
  const today = new Date().toISOString().slice(0, 10);
  // last 60 days only; older backfills go through the local crawl script
  const since = new Date(Date.now() - 60 * 864e5).toISOString().slice(0, 10);
  const list = parseList(await page("/tournaments")).filter((t) => t.date < today && t.date >= since);
  if (!list.length) return null;
  const keys = list.map((t) => `limitless:${HOST}:${t.id}`);
  const { data: have } = await supabase.from("events").select("*").in("source_key", keys);
  const byKey = new Map((have ?? []).map((e) => [e.source_key, e]));
  // oldest first, so a backlog clears in order; an event counts as done once it has any result
  const todo: typeof list = [];
  for (const t of [...list].reverse()) {
    const e = byKey.get(`limitless:${HOST}:${t.id}`);
    if (e) {
      const { count } = await supabase.from("results").select("id", { count: "exact", head: true }).eq("event_id", e.id);
      if (count) continue;
    }
    todo.push(t);
  }
  const t = todo[0];
  if (!t) return null;

  await sleep(2000);
  const standings = parseStandings(await page(`/tournaments/${t.id}`));
  if (!standings.length) return { name: t.name, results: 0 };
  const key = `limitless:${HOST}:${t.id}`, url = `https://${HOST}/tournaments/${t.id}`;
  const old = byKey.get(key);
  const n = eventNaming(t.name, t.date), tier = SITE.tier(t.name);
  const eventId = old?.id ?? randomUUID();
  const revs: Rev[] = [];
  const evTaken = old ? new Set<string>() : await takenSlugs(supabase, "events", [slugify(n.name)]);
  revs.push(rev("event", {
    ...(old ? strip(old) : {}), id: eventId, game_id: SITE.game, slug: old?.slug ?? claim(slugify(n.name), evTaken), name: old?.name ?? n.name,
    tier, format: SITE.format(t.format), season: n.year, start_date: t.date, city: tier === "world_championship" || tier === "national" ? null : n.city,
    country: country2(t.country), player_count: t.players, is_online: tier === "online", coverage_url: url, source_key: key, deleted_at: null,
  }, old ? "Sync: standings for an upcoming event" : "Sync: event standings", url));

  // decks: by Limitless deck id, then by name
  const { data: decks } = await supabase.from("archetypes").select("id, slug, name, attributes").eq("game_id", SITE.game);
  const deckBy = new Map<string, string>();
  for (const d of decks ?? []) { if (d.attributes?.limitless_id) deckBy.set(`id:${d.attributes.limitless_id}`, d.id); deckBy.set(`name:${d.name.toLowerCase()}`, d.id); }
  const deckSlugs = new Set((decks ?? []).map((d) => d.slug));

  // players: by Limitless player key
  const pkey = (s: (typeof standings)[number]) => (s.playerId ? `limitless:${HOST}:player:${s.playerId}` : `limitless:${HOST}:name:${s.name.toLowerCase()}`);
  const pkeys = [...new Set(standings.map(pkey))];
  const playerBy = new Map<string, string>();
  for (let i = 0; i < pkeys.length; i += 150) {
    const { data } = await supabase.from("players").select("id, source_key").in("source_key", pkeys.slice(i, i + 150));
    for (const p of data ?? []) playerBy.set(p.source_key, p.id);
  }
  const newPlayers = standings.filter((s) => !playerBy.has(pkey(s)));
  const playerSlugs = await takenSlugs(supabase, "players", newPlayers.map((s) => slugify(s.name)));

  const archRevs: Rev[] = [], playerRevs: Rev[] = [], resultRevs: Rev[] = [];
  const seen = new Set<string>();
  for (const s of standings) {
    let archetypeId: string | null = null;
    if (s.deck) {
      archetypeId = (s.deckId && deckBy.get(`id:${s.deckId}`)) || deckBy.get(`name:${s.deck.toLowerCase()}`) || null;
      if (!archetypeId) {
        archetypeId = randomUUID();
        archRevs.push(rev("archetype", { id: archetypeId, game_id: SITE.game, slug: claim(slugify(s.deck), deckSlugs), name: s.deck, card_id: null,
          attributes: { limitless_id: s.deckId, icons: s.icons }, deleted_at: null }, "Sync: deck archetype", s.deckId ? `https://${HOST}/decks/${s.deckId}` : url));
        if (s.deckId) deckBy.set(`id:${s.deckId}`, archetypeId);
        deckBy.set(`name:${s.deck.toLowerCase()}`, archetypeId);
      }
    }
    const pk = pkey(s);
    let playerId = playerBy.get(pk);
    if (!playerId) {
      playerId = randomUUID();
      playerRevs.push(rev("player", { id: playerId, slug: claim(slugify(s.name), playerSlugs), name: s.name, country: country2(s.country), source_key: pk, deleted_at: null },
        "Sync: player from standings", s.playerId ? `https://${HOST}/players/${s.playerId}` : url));
      playerBy.set(pk, playerId);
    }
    if (seen.has(playerId)) continue;
    seen.add(playerId);
    const id = randomUUID();
    resultRevs.push(rev("result", { id, event_id: eventId, player_id: playerId, archetype_id: archetypeId, placement: s.rank, placement_label: null,
      decklist_url: s.listId ? `https://${HOST}/decks/list/${s.listId}` : null, source_key: `${key}:${s.rank}:${s.playerId ?? s.name}`, deleted_at: null },
      "Sync: standings", url));
  }
  await insert(supabase, [...revs, ...archRevs, ...playerRevs, ...resultRevs]);
  return { name: n.name, results: resultRevs.length, players: playerRevs.length, decks: archRevs.length, backlog: todo.length - 1 };
}

// Runs from GitHub Actions (scripts/sync/run.ts calls this with no request). Netlify no longer
// schedules it, so refuse web requests: otherwise anyone could start a sync by URL.
export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "sync-limitless", async () => {
    const up = await upcoming(supabase);
    await sleep(2000);
    const done = await oneFinished(supabase);
    return {
      summary: `${up} upcoming changes; ${done ? `${done.name}: ${done.results} results` : "no finished events to import"}`,
      stats: { upcoming: up, ...(done ?? {}) },
    };
  });
};

