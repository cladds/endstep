import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { writeFile } from "node:fs/promises";
import { eventFacts, gameFacts, gentleReader, heroFacts, loadGame, loadPeople, playerFacts, type Fact, type FactScope, type GameData } from "../../lib/facts.ts";
import { chunks, suffixKey } from "../../lib/facts-util.ts";
import { logged } from "../lib/sync-log.mts";

// Rebuilds the facts table ("Did you know" on game, player, hero and event pages, and /<game>/facts).
// Each active game is read once, a page of 1000 rows at a time, and every fact is worked out from
// that in memory. Rows are upserted in batches of 500; after a game's rows for a scope are all in,
// that scope's older rows for the game are deleted. Run after imports:
//   node --experimental-strip-types scripts/sync/run.ts refresh-facts
// Dry run (public key, writes a JSON file instead of the table): scripts/facts-refresh.ts --dry-run
// No schedule, so Netlify would expose it over HTTP: refuse those calls.

// subjects with less than this on record get no facts worked out (they rarely have any)
const MIN_PLAYER_RESULTS = 3;
const MIN_HERO_RESULTS = 10;
const MIN_EVENT_RESULTS = 8;
const BATCH = 500;
const PAUSE_MS = 150;

export type FactRow = {
  scope: FactScope; subject_id: string; game_id: string; key: string; kind: string; category: string;
  weight: number; text: string; href: string; computed_at: string;
};
export type RefreshOpts = { db: SupabaseClient; games?: string[]; dryRun?: string; log?: (s: string) => void };
export type RefreshResult = { rows: FactRow[]; counts: Record<string, Record<FactScope, number>>; ms: number; failed: string[] };

const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** Players, heroes and events with enough on record to be worth working out. */
function subjects(d: GameData) {
  const f = d.full!;
  // enough results, or a top 8 at a major
  const players = [...f.resByPlayer].filter(([, rs]) => rs.length >= MIN_PLAYER_RESULTS || rs.some((r) => r.placement != null && r.placement <= 8 && d.major.has(r.event_id))).map(([id]) => id);
  const heroes = [...d.arch.keys()].filter((id) => (f.resByArch.get(id)?.length ?? 0) >= MIN_HERO_RESULTS);
  const events = d.events.filter((e) => (d.byEvent.get(e.id)?.length ?? 0) >= MIN_EVENT_RESULTS).map((e) => e.id);
  return { players, heroes, events };
}

export async function refreshFacts({ db, games, dryRun, log = console.log }: RefreshOpts): Promise<RefreshResult> {
  const t0 = Date.now();
  const at = new Date().toISOString();
  const read = gentleReader(PAUSE_MS);
  if (!games) {
    const { data, error } = await db.from("games").select("id").eq("is_active", true).order("id");
    if (error) throw new Error(`games: ${error.message}`);
    games = (data ?? []).map((g: { id: string }) => g.id);
  }
  const people = await loadPeople(db, read);
  log(`players: ${people.size} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);

  const byGame = new Map<string, FactRow[]>();
  const playerGames = new Map<string, number>();
  const failed: string[] = [];
  const row = (game: string, subject: string) => (f: Fact): FactRow => ({
    scope: f.scope, subject_id: subject, game_id: game, key: f.key, kind: f.kind, category: f.category, weight: f.weight, text: f.text, href: f.href, computed_at: at,
  });

  for (const game of games) {
    const t = Date.now();
    try {
      const d = await loadGame(db, game, { read, full: true, people });
      log(`${game}: loaded ${d.results.length} results, ${d.full!.mByEvent.size} events with matches (${((Date.now() - t) / 1000).toFixed(1)}s)`);
      const rows: FactRow[] = (await gameFacts(db, game, d)).map(row(game, game));
      const s = subjects(d);
      for (const id of s.heroes) rows.push(...(await heroFacts(db, id, d)).map(row(game, id)));
      for (const id of s.events) rows.push(...(await eventFacts(db, id, d)).map(row(game, id)));
      for (const id of s.players) rows.push(...(await playerFacts(db, id, d)).map(row(game, id)));
      // a player's facts carry the game in their keys when they have results in more than one game
      for (const id of d.full!.resByPlayer.keys()) playerGames.set(id, (playerGames.get(id) ?? 0) + 1);
      byGame.set(game, rows);
      log(`${game}: ${rows.length} facts for ${s.players.length} players, ${s.heroes.length} heroes, ${s.events.length} events (${((Date.now() - t) / 1000).toFixed(1)}s)`);
    } catch (e) {
      failed.push(game);
      log(`${game}: FAILED ${e instanceof Error ? e.message : e}`);
    }
  }

  const rows: FactRow[] = [];
  const counts: RefreshResult["counts"] = {};
  for (const [game, rs] of byGame) {
    counts[game] = { game: 0, player: 0, hero: 0, event: 0 };
    for (const r of rs) {
      if (r.scope === "player") r.key = suffixKey(r.key, game, (playerGames.get(r.subject_id) ?? 0) > 1);
      counts[game][r.scope]++;
      rows.push(r);
    }
  }

  if (dryRun) {
    await writeFile(dryRun, JSON.stringify({ computed_at: at, games, counts, failed, ms: Date.now() - t0, facts: rows }, null, 1));
    log(`dry run: wrote ${rows.length} facts to ${dryRun}`);
  } else {
    for (const [game, rs] of byGame) {
      for (const scope of ["game", "hero", "event", "player"] as FactScope[]) {
        const mine = rs.filter((r) => r.scope === scope);
        for (const batch of chunks(mine, BATCH)) {
          const { error } = await db.from("facts").upsert(batch, { onConflict: "scope,subject_id,key" });
          if (error) throw new Error(`facts upsert ${game} ${scope}: ${error.message}`);
          await sleep(PAUSE_MS);
        }
        // everything for this scope and game is in: drop what this run did not write
        const { error } = await db.from("facts").delete().eq("scope", scope).eq("game_id", game).lt("computed_at", at);
        if (error) throw new Error(`facts cleanup ${game} ${scope}: ${error.message}`);
      }
    }
  }
  const ms = Date.now() - t0;
  log(`facts: ${rows.length} rows in ${(ms / 1000).toFixed(1)}s${failed.length ? `, failed: ${failed.join(", ")}` : ""}`);
  return { rows, counts, ms, failed };
}

export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL ?? process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "refresh-facts", async () => {
    const r = await refreshFacts({ db: supabase });
    const summary = `${r.rows.length} facts in ${(r.ms / 1000).toFixed(1)}s`;
    // games that failed keep their old rows; report the run as failed so it shows in sync_runs
    if (r.failed.length) throw new Error(`${summary}; failed: ${r.failed.join(", ")}`);
    return { summary, stats: { rows: r.rows.length, ms: r.ms, counts: r.counts } };
  });
};
