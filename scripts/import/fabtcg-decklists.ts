// Turn rows from the official decklist archive (fabtcg.com/decklists) into SQL that inserts
// revisions as endstep-bot: events, then players, then results. Idempotent via source_key.
//
//   node --experimental-strip-types scripts/import/fabtcg-decklists.ts <rows.jsonl> <out-dir>
//
// Reads existing heroes, players and events through the public API, so re-runs update rows
// instead of duplicating them. Writes 01-events.sql, 02-players.sql, 03-results.sql and
// report.json (unmatched heroes, unknown countries, possible duplicate players).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { matchHero, matchPlayer, normalise, slugify, uniqueSlug, parsePlacement, type PlayerRow } from "../../lib/import/core.ts";
import { COUNTRY } from "./countries.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";

type Row = {
  country: string; date: string; title: string; deck_url: string | null;
  event: string; event_url: string | null; format: string; hero: string; rank: string;
};

const FORMAT: Record<string, string> = {
  "classic constructed": "cc", "blitz": "blitz", "silver age": "silver_age", "living legend": "ll",
  "commoner": "commoner", "ultimate pit fight": "upf", "booster draft": "draft", "draft": "draft", "sealed": "sealed",
};

const FORMAT_LABEL: Record<string, string> = {
  cc: "Classic Constructed", blitz: "Blitz", silver_age: "Silver Age", ll: "Living Legend",
  commoner: "Commoner", upf: "Ultimate Pit Fight", draft: "Draft", sealed: "Sealed",
};

// class and talent words older titles use in place of a hero: "Henry Moore Light Warrior Deck"
const CLASS_WORDS = new Set(("warrior brute guardian ninja wizard mechanologist ranger runeblade illusionist assassin bard " +
  "merchant shapeshifter necromancer thief pirate light shadow elemental ice lightning earth draconic royal mystic " +
  "revered reviled young adult generic").split(" "));
const DATE_TAIL = /(^|\s+)\d{1,2}[./-]\d{1,2}([./-]\d{2,4})?\.?$/;

// "Aaron Shantz Viserai Deck – Calling X 01.02.22" -> player "Aaron Shantz", event "Calling X"
export function splitTitle(title: string, heroWords: Set<string>): { player: string; event: string } {
  const [head, ...rest] = title.split(" – ");
  const m = head.match(/^(.*?)\s+deck(list)?\b(.*)$/i);
  if (!m) return { player: head.trim(), event: rest.join(" – ").replace(DATE_TAIL, "").trim() };
  const words = m[1].trim().split(/\s+/);
  while (words.length > 2 && (heroWords.has(normalise(words.at(-1)!)) || CLASS_WORDS.has(normalise(words.at(-1)!)))) words.pop();
  const event = (rest.length ? rest[0] : m[3]).replace(DATE_TAIL, "").replace(DATE_TAIL, "").trim();
  return { player: words.join(" "), event };
}

// first match wins, so the most specific names come first
const TIERS: [RegExp, string][] = [
  [/qualified players/i, "other"], // lists of qualifiers, not a tournament
  [/world championship qualifier|pro ?quest|プロクエスト/i, "proquest"],
  [/world championship/i, "world_championship"],
  [/pro tour/i, "pro_tour"],
  [/national championship|nationals|national champs|regional championship/i, "nationals"],
  [/battle hardened/i, "battle_hardened"],
  [/calling/i, "calling"],
  [/showdown/i, "showdown"],
  [/road to nationals/i, "road_to_nationals"],
  [/skirmish|스커미시|battle ?grounds/i, "skirmish"],
];

const MONTHS: Record<string, string> = {
  jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06",
  jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12",
};

function isoDate(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2}) (\w{3})\w* (\d{4})$/);
  return m && MONTHS[m[2].toLowerCase()] ? `${m[3]}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}` : null;
}

async function api<T>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${SUPABASE}/rest/v1/${path}`, {
      headers: { apikey: ANON, Range: `${from}-${from + 999}` },
    });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const page = (await r.json()) as T[];
    out.push(...page);
    if (page.length < 1000) return out;
  }
}

type Rev = { kind: string; id: string; data: Record<string, unknown>; summary: string; source: string | null };

const lit = (v: unknown) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
const str = (v: string | null) => (v == null ? "null" : `'${v.replace(/'/g, "''")}'`);

function sqlFile(rows: Rev[]) {
  if (!rows.length) return "-- nothing to insert\n";
  const values = rows.map((r) =>
    `('${r.kind}', '${r.id}', ${lit(r.data)}, ${str(r.summary)}, ${str(r.source)}, '${BOT}')`).join(",\n");
  return `begin;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values
${values};
commit;
`;
}

async function main() {
  const [input, outDir] = process.argv.slice(2);
  if (!input || !outDir) throw new Error("usage: fabtcg-decklists.ts <rows.jsonl> <out-dir>");
  mkdirSync(outDir, { recursive: true });

  const raw: Row[] = readFileSync(input, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const heroes = await api<{ id: string; name: string; slug: string }>("archetypes?select=id,name,slug&game_id=eq.fab&deleted_at=is.null");
  const players = await api<PlayerRow & { source_key: string | null }>("players?select=id,name,slug,country,source_key&deleted_at=is.null");
  const events = await api<{ id: string; slug: string; source_key: string | null; start_date: string | null }>("events?select=id,slug,source_key,start_date&game_id=eq.fab");
  const results = await api<{ id: string; event_id: string; player_id: string; source_key: string | null }>("results?select=id,event_id,player_id,source_key");

  const report = { rows: raw.length, skipped_no_rank: 0, unmatched_heroes: {} as Record<string, number>,
    unknown_countries: {} as Record<string, number>, bad_dates: [] as string[], possible_duplicates: [] as string[],
    duplicate_entries: 0, skipped_no_event: 0, removed_events: 0, removed_results: 0 };

  // ---------- events ----------
  type Ev = { key: string; id: string; name: string; url: string | null; dates: string[]; formats: Map<string, number>; isNew: boolean; slug: string };
  const evByKey = new Map<string, Ev>();
  const evSlugs = new Set(events.map((e) => e.slug));
  const existingEv = new Map(events.filter((e) => e.source_key).map((e) => [e.source_key!, e]));

  const heroWords = new Set(heroes.flatMap((h) => normalise(h.name).split(/[^a-z0-9]+/)).filter((w) => w.length > 2));
  const usable = raw.filter((r) => {
    if (!r.rank) { report.skipped_no_rank++; return false; } // featured decks, not placings
    // older decks only name the event in the title: "Player – Hero – Battle Hardened Warsaw 12.05.24"
    const t = splitTitle(r.title, heroWords);
    (r as Row & { player: string }).player = t.player;
    if (!r.event.trim()) r.event = t.event;
    if (!r.event.trim()) { report.skipped_no_event++; return false; }
    return true;
  });

  // fabtcg.com reuses names like "Battle Hardened: Portland" every year, so an event is a name
  // plus a run of dates. A gap of more than 7 days between decks starts a new event.
  const rowKey = new Map<Row, string>();
  const byName = new Map<string, Row[]>();
  for (const r of usable) {
    const d = isoDate(r.date);
    if (!d) { report.bad_dates.push(r.date); continue; }
    const k = slugify(r.event);
    byName.set(k, [...(byName.get(k) ?? []), r]);
  }
  // events from the first run were keyed by name only; their slugs get recomputed
  const legacy = new Map(events.filter((e) => e.source_key && !e.source_key.slice("fabtcg:event:".length).includes(":")).map((e) => [e.source_key!, e]));
  for (const e of legacy.values()) evSlugs.delete(e.slug);
  const day = (d: string) => Date.parse(d) / 86400000;

  for (const [nameSlug, rows] of byName) {
    rows.sort((a, b) => isoDate(a.date)!.localeCompare(isoDate(b.date)!));
    let cluster: Row[] = [];
    const makeEvent = (rows: Row[], key: string, name: string, start: string, legacyKey: string | null) => {
      const old = existingEv.get(key) ?? (() => {
        const l = legacyKey ? legacy.get(legacyKey) : undefined;
        return l && l.start_date === start ? l : undefined;
      })();
      const ev: Ev = { key, id: old?.id ?? randomUUID(), name, url: null, dates: [], formats: new Map(), isNew: !old,
        slug: existingEv.get(key)?.slug ?? uniqueSlug(slugify(name), evSlugs) };
      for (const r of rows) {
        ev.dates.push(isoDate(r.date)!);
        const f = FORMAT[r.format.toLowerCase()];
        if (f) ev.formats.set(f, (ev.formats.get(f) ?? 0) + 1);
        if (!ev.url && r.event_url) ev.url = r.event_url;
        rowKey.set(r, key);
      }
      evByKey.set(key, ev);
    };
    // decks in a different format from most of the event come from side events, which get their own page
    const flush = () => {
      if (!cluster.length) return;
      const start = isoDate(cluster[0].date)!;
      const base = /\b(19|20)\d\d\b/.test(cluster[0].event) ? cluster[0].event : `${cluster[0].event} ${start.slice(0, 4)}`;
      const byFormat = new Map<string, Row[]>();
      for (const r of cluster) {
        const f = FORMAT[r.format.toLowerCase()] ?? "";
        byFormat.set(f, [...(byFormat.get(f) ?? []), r]);
      }
      // Classic Constructed is the main event wherever it's played; otherwise the format with the most decks
      const main = byFormat.has("cc") ? "cc" : [...byFormat.entries()].filter(([f]) => f).sort((a, b) => b[1].length - a[1].length)[0]?.[0] ?? "";
      const mainRows = [...(byFormat.get(main) ?? []), ...(main ? byFormat.get("") ?? [] : [])];
      makeEvent(mainRows, `fabtcg:event:${nameSlug}:${start}`, base, start, `fabtcg:event:${nameSlug}`);
      for (const [f, rows] of byFormat) {
        if (f === main || !f) continue;
        const s = isoDate(rows[0].date)!;
        makeEvent(rows, `fabtcg:event:${nameSlug}:${start}:${f}`, `${base} (${FORMAT_LABEL[f]})`, s, null);
      }
      cluster = [];
    };
    for (const r of rows) {
      const last = cluster.at(-1);
      if (last && day(isoDate(r.date)!) - day(isoDate(last.date)!) > 7) flush();
      cluster.push(r);
    }
    flush();
  }

  const eventRevs: Rev[] = [...evByKey.values()].map((ev) => {
    const dates = ev.dates.sort();
    const format = [...ev.formats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    const tier = TIERS.find(([re]) => re.test(ev.name))?.[1] ?? "other";
    return {
      kind: "event", id: ev.id, summary: "Import: official decklist archive", source: ev.url,
      data: {
        id: ev.id, game_id: "fab", slug: ev.slug, name: ev.name, tier, format,
        season: dates[0]?.slice(0, 4) ?? null, start_date: dates[0] ?? null, end_date: dates.at(-1) ?? null,
        source_key: ev.key, deleted_at: null, coverage_url: ev.url?.includes("/organised-play/") || ev.url?.includes("/coverage/") ? ev.url : null,
      },
    };
  });

  // ---------- players and results ----------
  const pool: PlayerRow[] = players.map((p) => ({ ...p }));
  const pSlugs = new Set(players.map((p) => p.slug));
  const playerRevs: Rev[] = [];
  const resultRevs: Rev[] = [];
  const resByKey = new Map(results.filter((r) => r.source_key).map((r) => [r.source_key!, r.id]));
  const existingIds = new Set(results.map((r) => r.id));
  const seen = new Map<string, number>(); // event:player -> index in resultRevs

  for (const r of usable) {
    const hero = matchHero(r.hero, heroes);
    if (!hero) { report.unmatched_heroes[r.hero] = (report.unmatched_heroes[r.hero] ?? 0) + 1; continue; }

    const country = r.country ? COUNTRY[normalise(r.country)] ?? null : null;
    if (r.country && !country) report.unknown_countries[r.country] = (report.unknown_countries[r.country] ?? 0) + 1;

    const name = (r as Row & { player: string }).player;
    if (!name) continue;
    const m = matchPlayer(name, country, pool);
    let playerId: string;
    if (m.kind === "existing") {
      playerId = m.player.id;
      if (!m.player.country && country) m.player.country = country; // learn country within this run
    } else {
      playerId = randomUUID();
      const slug = uniqueSlug(slugify(name), pSlugs);
      pool.push({ id: playerId, name, slug, country });
      if (m.kind === "possible_duplicate")
        report.possible_duplicates.push(`${name} (${country ?? "?"}) vs ${m.candidates.map((c) => `${c.slug} (${c.country ?? "?"})`).join(", ")}`);
      playerRevs.push({
        kind: "player", id: playerId, source: r.deck_url,
        summary: m.kind === "possible_duplicate" ? `Import: new player, possible duplicate of ${m.candidates.map((c) => c.slug).join(", ")}` : "Import: new player",
        data: { id: playerId, slug, name, country, source_key: `fabtcg:player:${slug}`, deleted_at: null },
      });
    }

    const key = rowKey.get(r);
    if (!key) continue;
    const ev = evByKey.get(key)!;
    const pk = `${ev.id}:${playerId}`;
    const { placement, label } = parsePlacement(r.rank);
    const deckKey = r.deck_url ? `fabtcg:deck:${new URL(r.deck_url).pathname.replace(/^\/decklists\/|\/$/g, "")}` : null;
    const resultId = (deckKey && resByKey.get(deckKey)) || randomUUID();
    const rev: Rev = {
      kind: "result", id: resultId, source: r.deck_url, summary: `Import: ${name} on ${hero.name}`,
      data: {
        id: resultId, event_id: ev.id, player_id: playerId, archetype_id: hero.id,
        placement, placement_label: label, decklist_url: r.deck_url,
        source_key: deckKey, deleted_at: null,
      },
    };
    const prev = seen.get(pk);
    if (prev != null) {
      report.duplicate_entries++;
      const old = resultRevs[prev].data.placement as number | null;
      if (placement != null && (old == null || placement < old)) {
        // keep the best finish, on whichever row already exists
        const keepId = existingIds.has(resultRevs[prev].id) ? resultRevs[prev].id : rev.id;
        // the surviving row keeps its own decklist key; the other row is soft-deleted as stale
        const sk = keepId === rev.id ? rev.data.source_key : resultRevs[prev].data.source_key;
        resultRevs[prev] = { ...rev, id: keepId, data: { ...rev.data, id: keepId, source_key: sk } };
      } else if (existingIds.has(rev.id) && !existingIds.has(resultRevs[prev].id)) {
        const p = resultRevs[prev];
        resultRevs[prev] = { ...p, id: rev.id, data: { ...p.data, id: rev.id } };
      }
      continue;
    }
    seen.set(pk, resultRevs.length);
    resultRevs.push(rev);
  }

  // anything from an earlier run that this run no longer produces gets soft-deleted
  const now = new Date().toISOString();
  const keptResults = new Set(resultRevs.map((r) => r.id));
  const keptEvents = new Set(eventRevs.map((e) => e.id));
  const staleResults = (await api<Record<string, unknown>>("results?select=*&source_key=like.fabtcg:deck:*&deleted_at=is.null"))
    .filter((r) => !keptResults.has(r.id as string));
  const staleEvents = (await api<Record<string, unknown>>("events?select=*&source_key=like.fabtcg:event:*&deleted_at=is.null"))
    .filter((e) => !keptEvents.has(e.id as string));
  const removals: Rev[] = [
    ...staleResults.map((r) => ({ kind: "result", id: r.id as string, summary: "Import: no longer matches an event in the archive", source: null, data: { ...r, deleted_at: now } })),
    ...staleEvents.map((e) => ({ kind: "event", id: e.id as string, summary: "Import: replaced by events split by year", source: null, data: { ...e, deleted_at: now } })),
  ];
  const keptPlayers = new Set(resultRevs.map((r) => r.data.player_id as string));
  const stalePlayers = (await api<Record<string, unknown>>("players?select=*&source_key=like.fabtcg:player:*&deleted_at=is.null"))
    .filter((p) => !keptPlayers.has(p.id as string));
  removals.push(...stalePlayers.map((p) => ({ kind: "player", id: p.id as string, summary: "Import: merged into the player's clean name", source: null, data: { ...p, deleted_at: now } })));
  (report as any).removed_players = stalePlayers.length;
  report.removed_results = staleResults.length;
  report.removed_events = staleEvents.length;
  writeFileSync(`${outDir}/04-removals.sql`, sqlFile(removals));

  // only send players we created; existing ones are untouched
  // existing events that change address get a temporary one first, so new events can take theirs
  const oldSlug = new Map(events.map((e) => [e.id, e.slug]));
  const moving = eventRevs.filter((e) => oldSlug.has(e.id) && oldSlug.get(e.id) !== e.data.slug);
  const parking = moving.map((e) => ({ ...e, summary: "Import: temporary address while events are split by year",
    data: { ...e.data, slug: `${oldSlug.get(e.id)}-moving-${e.id.slice(0, 8)}` } }));
  writeFileSync(`${outDir}/01-events.sql`, sqlFile([...parking, ...eventRevs]));
  writeFileSync(`${outDir}/02-players.sql`, sqlFile(playerRevs));
  // rows that already exist go first: some move to a split-off event, freeing (event, player) for new rows
  resultRevs.sort((a, b) => Number(existingIds.has(b.id)) - Number(existingIds.has(a.id)));
  writeFileSync(`${outDir}/03-results.sql`, sqlFile(resultRevs));
  writeFileSync(`${outDir}/report.json`, JSON.stringify({
    ...report, events: eventRevs.length, new_events: [...evByKey.values()].filter((e) => e.isNew).length,
    new_players: playerRevs.length, results: resultRevs.length,
    tiers: eventRevs.reduce((acc: Record<string, number>, e) => ((acc[e.data.tier as string] = (acc[e.data.tier as string] ?? 0) + 1), acc), {}),
  }, null, 2));
  console.log(`events ${eventRevs.length}, new players ${playerRevs.length}, results ${resultRevs.length}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
