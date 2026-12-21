// Finished ONLINE tournaments from the Limitless play API (play.limitlesstcg.com) as endstep-bot
// revisions: events (is_online, tier 'online'), decks, players, results and round-by-round matches.
//
//   node --experimental-strip-types scripts/import/limitless-online.ts <ptcg|op> <out-dir> [--since YYYY-MM-DD] [--limit N] [--min-players 32] [--refresh]
//
// Requests go through sources/limitless.ts (paced for the anonymous limit, cached in .scrape/limitless/,
// optional LIMITLESS_API_KEY). Writes SQL files only; nothing touches the database.
//
// Keys (all ids are derived from them, so reruns hit the same rows):
//   event   limitless:play:<tournament>
//   player  limitless:play:player:<username>      (usernames are stable on Limitless, display names are not)
//   result  limitless:play:<tournament>:result:<username>
//   match   limitless:play:<tournament>:match:<phase>:<round>:<player1>
//   deck    archetypes.attributes.source_key = limitless:play:deck:<GAME>:<deck id> (archetypes has no source_key column)
// Online events are kept apart from paper by events.is_online = true and tier 'online'. Players are
// not merged by name with paper players: that needs a human (or a claim) to confirm.
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { normalise, slugify, uniqueSlug } from "../../lib/import/core.ts";
import { country2 } from "../../lib/import/limitless.ts";
import { get, stats, type LPairing, type LStanding, type LTournament } from "./sources/limitless.ts";
import { leaderArchetypeId } from "../../lib/import/op-leaders.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
const PLAY = "https://play.limitlesstcg.com";

const GAMES: Record<string, { api: string; format: (f: string) => string }> = {
  ptcg: { api: "PTCG", format: (f) => ({ STANDARD: "standard", EXPANDED: "expanded", GLC: "glc" })[f] ?? "other" },
  op: { api: "OP", format: (f) => ({ STANDARD: "standard", EXTRA: "extra" })[f] ?? "other" },
};

type Rev = { kind: string; id: string; data: Record<string, unknown>; summary: string; source: string };
type Details = { id: string; name: string; date: string; format: string; players: number; organizer?: { id: number; name: string };
  platform?: string; decklists?: boolean; multideck?: boolean; isOnline?: boolean; phases?: { phase: number; type: string; rounds: number; mode: string }[] };

async function api<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    // stable order, or Range paging can skip and repeat rows between pages
    const p = /[?&]order=/.test(path) ? path : path + (path.includes("?") ? "&" : "?") + "order=id";
    const r = await fetch(`${SUPABASE}/rest/v1/${p}`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const page = (await r.json()) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

/** stable uuid from a source key (same scheme as fabtcg-matches.ts) */
function keyId(key: string) {
  const h = createHash("md5").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h[16], 16) & 3) | 8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function sqlFiles(dir: string, name: string, rows: Rev[], per = 400) {
  if (!rows.length) return 0;
  let n = 0;
  for (let i = 0; i < rows.length; i += per) {
    const body = rows.slice(i, i + per).map((r) =>
      `('${r.kind}', '${r.id}', '${JSON.stringify(r.data).replace(/'/g, "''")}'::jsonb, '${r.summary.replace(/'/g, "''")}', '${r.source.replace(/'/g, "''")}', '${BOT}')`).join(",\n");
    writeFileSync(`${dir}/${name}-${String(++n).padStart(3, "0")}.sql`,
      `begin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\ninsert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n${body};\ncommit;\n`);
  }
  return n;
}

const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const SECTION: Record<string, string> = { pokemon: "Pokémon", trainer: "Trainer", energy: "Energy" };
/** Limitless decklist ({ pokemon: [...], trainer: [...] }) -> results.deck sections */
function deckSections(list: LStanding["decklist"]) {
  if (!list || typeof list !== "object") return null;
  const out = Object.entries(list).filter(([, cards]) => Array.isArray(cards) && cards.length).map(([k, cards]) => ({
    section: SECTION[k] ?? title(k),
    cards: cards.map((c) => ({ qty: c.count, name: c.name, card_id: null, printing: c.set && c.number ? `${c.set} ${c.number}` : null })),
  }));
  return out.length ? out : null;
}

async function main() {
  const [game, outDir, ...rest] = process.argv.slice(2);
  const g = GAMES[game];
  if (!g || !outDir) throw new Error(`usage: limitless-online.ts <${Object.keys(GAMES).join("|")}> <out-dir> [--since YYYY-MM-DD] [--limit N] [--min-players 32] [--refresh]`);
  const opt = (k: string) => { const i = rest.indexOf(k); return i >= 0 ? rest[i + 1] : undefined; };
  const since = opt("--since") ?? new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const limit = Number(opt("--limit") ?? Infinity);
  const minPlayers = Number(opt("--min-players") ?? 32);
  const refresh = rest.includes("--refresh");
  // a tournament counts as finished a day after its start; standings must also be fully placed
  const cutoff = new Date(Date.now() - 864e5).toISOString();
  mkdirSync(outDir, { recursive: true });
  const t0 = Date.now();

  // 1. candidates from the list, newest first, until we pass --since (list pages cached per day)
  const today = new Date().toISOString().slice(0, 10);
  const candidates: LTournament[] = [];
  for (let page = 1; ; page++) {
    const list = await get<LTournament[]>(`/tournaments?game=${g.api}&limit=50&page=${page}`, `list-${g.api}-p${page}-${today}`);
    for (const t of list) if (t.date.slice(0, 10) >= since && t.date < cutoff && t.players >= minPlayers) candidates.push(t);
    if (!list.length || list.at(-1)!.date.slice(0, 10) < since) break;
  }
  candidates.reverse(); // oldest first, so a limited run works through a backlog in order
  const listRequests = stats.requests;

  // 2. what we already have
  const events = await api<Record<string, any>>(`events?select=id,slug,name,start_date,is_online,source_key&game_id=eq.${game}`);
  const eventByKey = new Map(events.filter((e) => e.source_key).map((e) => [e.source_key, e]));
  const eventSlugs = new Set(events.map((e) => e.slug));
  const decks = await api<{ id: string; slug: string; name: string; attributes: any }>(`archetypes?select=id,slug,name,attributes&game_id=eq.${game}`);
  const deckSlugs = new Set(decks.map((d) => d.slug));
  const deckBy = new Map<string, string>();
  for (const d of decks) {
    if (d.attributes?.limitless_play_id) deckBy.set(`id:${d.attributes.limitless_play_id}`, d.id);
    if (!deckBy.has(`name:${normalise(d.name)}`)) deckBy.set(`name:${normalise(d.name)}`, d.id);
  }
  const players = await api<{ id: string; slug: string; source_key: string | null }>("players?select=id,slug,source_key");
  const playerSlugs = new Set(players.map((p) => p.slug));
  const playerByKey = new Map(players.filter((p) => p.source_key).map((p) => [p.source_key!, p.id]));

  const revs = { event: [] as Rev[], archetype: [] as Rev[], player: [] as Rev[], result: [] as Rev[], match: [] as Rev[] };
  const report = {
    game, since, listed: candidates.length, imported: [] as any[], skipped: [] as { id: string; name: string; why: string }[],
    counts: {} as Record<string, number>, unmapped_pairing_players: 0, new_decks: [] as string[],
  };

  let done = 0;
  for (const t of candidates) {
    if (done >= limit) break;
    const key = `limitless:play:${t.id}`;
    const url = `${PLAY}/tournament/${t.id}/standings`;
    if (eventByKey.has(key) && !refresh) { report.skipped.push({ id: t.id, name: t.name, why: "already imported" }); continue; }
    const start = Date.now(), before = stats.requests;
    const d = await get<Details>(`/tournaments/${t.id}/details`, `${t.id}-details`);
    if (!d.isOnline) { report.skipped.push({ id: t.id, name: t.name, why: "not online" }); continue; }
    // the main limitlesstcg.com site also lists the biggest online events (imported by limitless-web-import)
    const name = t.name.replace(/\s+/g, " ").trim();
    const date = t.date.slice(0, 10);
    const dupe = events.find((e) => e.start_date === date && e.source_key?.startsWith("limitless:limitlesstcg.com:") &&
      (normalise(e.name).startsWith(normalise(name)) || normalise(name).startsWith(normalise(e.name))));
    if (dupe) { report.skipped.push({ id: t.id, name, why: `same event as ${dupe.slug} (limitlesstcg.com)` }); continue; }
    const standings = await get<LStanding[]>(`/tournaments/${t.id}/standings`, `${t.id}-standings`);
    // finished events place everyone, dropped players included; unplaced rows mean it is still running or was abandoned
    const unplaced = standings.filter((s) => s.placing == null).length;
    if (!standings.length || unplaced) { report.skipped.push({ id: t.id, name, why: `unfinished or abandoned (${unplaced} of ${standings.length} unplaced)` }); continue; }
    const pairings = await get<LPairing[]>(`/tournaments/${t.id}/pairings`, `${t.id}-pairings`);
    done++;

    const eventId = eventByKey.get(key)?.id ?? keyId(key);
    const slug = eventByKey.get(key)?.slug ?? uniqueSlug(slugify(name.includes(date.slice(0, 4)) ? name : `${name} ${date.slice(0, 4)}`) || `limitless-${t.id}`, eventSlugs);
    revs.event.push({ kind: "event", id: eventId, source: url, summary: "Import: online tournament from Limitless",
      data: { id: eventId, game_id: game, slug, name, tier: "online", format: g.format(d.format), season: date.slice(0, 4), start_date: date, end_date: null,
        city: null, country: null, organiser: d.organizer?.name ?? null, player_count: standings.length, is_online: true, coverage_url: url, source_key: key, deleted_at: null } });

    const archetypeOf = new Map<string, string | null>();   // username -> archetype id
    const playerOf = new Map<string, string>();             // username -> player id
    let results = 0;
    for (const s of standings) {
      let archetypeId: string | null = null;
      // "other" is Limitless's bucket for unclassified lists, not a deck
      if (s.deck?.name && s.deck.id !== "other" && !d.multideck) {
        // One Piece: Limitless deck ids are leader card ids (e.g. OP18-021), so use the leader archetype
        // created from the card data (scripts/import/op-cards.ts writes op-leaders.sql; apply that first).
        if (game === "op" && /^[A-Z]{2,4}\d{0,2}-\d{3}$/i.test(s.deck.id)) archetypeId = leaderArchetypeId(s.deck.id);
        archetypeId ??= deckBy.get(`id:${s.deck.id}`) ?? deckBy.get(`name:${normalise(s.deck.name)}`) ?? null;
        if (!archetypeId) {
          const dk = `limitless:play:deck:${g.api}:${s.deck.id}`;
          archetypeId = keyId(dk);
          revs.archetype.push({ kind: "archetype", id: archetypeId, source: `${PLAY}/decks/${s.deck.id}?game=${g.api}`, summary: "Import: deck archetype from Limitless",
            data: { id: archetypeId, game_id: game, slug: uniqueSlug(slugify(s.deck.name), deckSlugs), name: s.deck.name, card_id: null,
              attributes: { limitless_play_id: s.deck.id, icons: s.deck.icons ?? [], source_key: dk }, deleted_at: null } });
          report.new_decks.push(s.deck.name);
          deckBy.set(`id:${s.deck.id}`, archetypeId); deckBy.set(`name:${normalise(s.deck.name)}`, archetypeId);
        }
      }
      archetypeOf.set(s.player, archetypeId);

      const pk = `limitless:play:player:${s.player}`;
      let playerId = playerByKey.get(pk);
      if (!playerId) {
        playerId = keyId(pk);
        const pname = (s.name || s.player).replace(/\s+/g, " ").trim();
        revs.player.push({ kind: "player", id: playerId, source: `${PLAY}/player/${encodeURIComponent(s.player)}`, summary: "Import: online player from Limitless",
          data: { id: playerId, slug: uniqueSlug(slugify(pname) || slugify(s.player) || "player", playerSlugs), name: pname, country: country2(s.country), source_key: pk, deleted_at: null } });
        playerByKey.set(pk, playerId);
      }
      playerOf.set(s.player, playerId);

      const rk = `${key}:result:${s.player}`, rid = keyId(rk);
      const deck = deckSections(s.decklist);
      revs.result.push({ kind: "result", id: rid, source: url, summary: "Import: online standings from Limitless",
        data: { id: rid, event_id: eventId, player_id: playerId, archetype_id: archetypeId, placement: s.placing, placement_label: null,
          wins: s.record?.wins ?? null, losses: s.record?.losses ?? null, draws: s.record?.ties ?? null,
          decklist_url: deck ? `${PLAY}/tournament/${t.id}/player/${encodeURIComponent(s.player)}/decklist` : null, deck, source_key: rk, deleted_at: null } });
      results++;
    }

    // pairings: winner = username, 0 = tie, -1 = double loss. No player2: a bye when player1 won,
    // otherwise an automatic loss for tardiness (not a played match, so skipped).
    const phaseType = new Map((d.phases ?? []).map((p) => [p.phase, p.type]));
    const m = { matches: 0, byes: 0, draws: 0, double_losses: 0, tardy_losses: 0, top_cut: 0 };
    for (const p of pairings) {
      if (!p.player2) {
        if (p.winner !== p.player1) { m.tardy_losses++; continue; }
      }
      const a = playerOf.get(p.player1), b = p.player2 ? playerOf.get(p.player2) : null;
      if (!a || (p.player2 && !b)) { report.unmapped_pairing_players++; continue; }
      const result = !p.player2 ? "bye" : p.winner === p.player1 ? "a" : p.winner === p.player2 ? "b" : p.winner === 0 ? "draw" : null;
      const mk = `${key}:match:${p.phase}:${p.round}:${p.player1}`, mid = keyId(mk);
      const swiss = (phaseType.get(p.phase) ?? "SWISS") === "SWISS";
      revs.match.push({ kind: "match", id: mid, source: `${PLAY}/tournament/${t.id}/pairings`, summary: "Import: online round result from Limitless",
        data: { id: mid, event_id: eventId, stage: swiss ? "swiss" : "top_cut", round: p.round, table_no: p.table ?? null,
          player_a: a, player_b: b ?? null, archetype_a: archetypeOf.get(p.player1) ?? null, archetype_b: p.player2 ? archetypeOf.get(p.player2) ?? null : null,
          winner: result === "a" ? a : result === "b" ? b : null, result,
          // result has no value for a double loss; mark it so stats can leave it out instead of counting a draw
          score: result === null ? "double loss" : null, source_key: mk, deleted_at: null } });
      m.matches++;
      if (result === "bye") m.byes++;
      if (result === "draw") m.draws++;
      if (result === null) m.double_losses++;
      if (!swiss) m.top_cut++;
    }
    const secs = (Date.now() - start) / 1000;
    report.imported.push({ id: t.id, name, date, players: standings.length, format: d.format, platform: d.platform, organiser: d.organizer?.name,
      results, ...m, requests: stats.requests - before, seconds: Math.round(secs * 10) / 10 });
    console.log(`${date} ${name}: ${results} results, ${m.matches} matches (${stats.requests - before} requests, ${secs.toFixed(1)}s)`);
  }

  // order matters: events, decks and players before results and matches
  const files = {
    events: sqlFiles(outDir, "1-events", revs.event), archetypes: sqlFiles(outDir, "2-archetypes", revs.archetype),
    players: sqlFiles(outDir, "3-players", revs.player), results: sqlFiles(outDir, "4-results", revs.result), matches: sqlFiles(outDir, "5-matches", revs.match),
  };
  report.counts = { events: revs.event.length, archetypes: revs.archetype.length, players: revs.player.length, results: revs.result.length, matches: revs.match.length,
    list_requests: listRequests, requests: stats.requests, cached: stats.cached, seconds: Math.round((Date.now() - t0) / 1000), sql_files: Object.values(files).reduce((a, b) => a + b, 0) };
  writeFileSync(`${outDir}/report.json`, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report.counts, skipped: report.skipped.length, new_decks: report.new_decks.length, unmapped_pairing_players: report.unmapped_pairing_players }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
