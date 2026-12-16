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

// first match wins, so the most specific names come first
const TIERS: [RegExp, string][] = [
  [/world championship/i, "world_championship"],
  [/pro tour/i, "pro_tour"],
  [/national championship|nationals|national champs|regional championship/i, "nationals"],
  [/battle hardened/i, "battle_hardened"],
  [/calling/i, "calling"],
  [/showdown/i, "showdown"],
  [/road to nationals/i, "road_to_nationals"],
  [/pro ?quest|プロクエスト/i, "proquest"],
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
  const events = await api<{ id: string; slug: string; source_key: string | null }>("events?select=id,slug,source_key&game_id=eq.fab");
  const results = await api<{ id: string; event_id: string; player_id: string }>("results?select=id,event_id,player_id");

  const report = { rows: raw.length, skipped_no_rank: 0, unmatched_heroes: {} as Record<string, number>,
    unknown_countries: {} as Record<string, number>, bad_dates: [] as string[], possible_duplicates: [] as string[],
    duplicate_entries: 0 };

  // ---------- events ----------
  type Ev = { key: string; id: string; name: string; url: string | null; dates: string[]; formats: Map<string, number>; isNew: boolean; slug: string };
  const evByKey = new Map<string, Ev>();
  const evSlugs = new Set(events.map((e) => e.slug));
  const existingEv = new Map(events.filter((e) => e.source_key).map((e) => [e.source_key!, e]));

  const usable = raw.filter((r) => {
    if (!r.rank) { report.skipped_no_rank++; return false; } // featured decks, not placings
    return true;
  });

  for (const r of usable) {
    const key = `fabtcg:event:${slugify(r.event)}`;
    let ev = evByKey.get(key);
    if (!ev) {
      const found = existingEv.get(key);
      ev = { key, id: found?.id ?? randomUUID(), name: r.event, url: r.event_url, dates: [], formats: new Map(),
        isNew: !found, slug: found?.slug ?? uniqueSlug(slugify(r.event), evSlugs) };
      evByKey.set(key, ev);
    }
    const d = isoDate(r.date);
    if (d) ev.dates.push(d); else report.bad_dates.push(r.date);
    const f = FORMAT[r.format.toLowerCase()];
    if (f) ev.formats.set(f, (ev.formats.get(f) ?? 0) + 1);
    if (!ev.url && r.event_url) ev.url = r.event_url;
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
        source_key: ev.key, coverage_url: ev.url?.includes("/organised-play/") || ev.url?.includes("/coverage/") ? ev.url : null,
      },
    };
  });

  // ---------- players and results ----------
  const pool: PlayerRow[] = players.map((p) => ({ ...p }));
  const pSlugs = new Set(players.map((p) => p.slug));
  const playerRevs: Rev[] = [];
  const resultRevs: Rev[] = [];
  const existingRes = new Map(results.map((r) => [`${r.event_id}:${r.player_id}`, r.id]));
  const seen = new Map<string, number>(); // event:player -> index in resultRevs

  for (const r of usable) {
    const hero = matchHero(r.hero, heroes);
    if (!hero) { report.unmatched_heroes[r.hero] = (report.unmatched_heroes[r.hero] ?? 0) + 1; continue; }

    const country = r.country ? COUNTRY[normalise(r.country)] ?? null : null;
    if (r.country && !country) report.unknown_countries[r.country] = (report.unknown_countries[r.country] ?? 0) + 1;

    const name = r.title.split(" – ")[0].trim();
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
        data: { id: playerId, slug, name, country, source_key: `fabtcg:player:${slug}` },
      });
    }

    const ev = evByKey.get(`fabtcg:event:${slugify(r.event)}`)!;
    const pk = `${ev.id}:${playerId}`;
    const { placement, label } = parsePlacement(r.rank);
    const resultId = existingRes.get(pk) ?? randomUUID();
    const rev: Rev = {
      kind: "result", id: resultId, source: r.deck_url, summary: `Import: ${name} on ${hero.name}`,
      data: {
        id: resultId, event_id: ev.id, player_id: playerId, archetype_id: hero.id,
        placement, placement_label: label, decklist_url: r.deck_url,
        source_key: r.deck_url ? `fabtcg:deck:${new URL(r.deck_url).pathname.replace(/^\/decklists\/|\/$/g, "")}` : null,
      },
    };
    const prev = seen.get(pk);
    if (prev != null) {
      report.duplicate_entries++;
      const old = resultRevs[prev].data.placement as number | null;
      if (placement != null && (old == null || placement < old)) resultRevs[prev] = rev; // keep the best finish
      continue;
    }
    seen.set(pk, resultRevs.length);
    resultRevs.push(rev);
  }

  // only send players we created; existing ones are untouched
  writeFileSync(`${outDir}/01-events.sql`, sqlFile(eventRevs));
  writeFileSync(`${outDir}/02-players.sql`, sqlFile(playerRevs));
  writeFileSync(`${outDir}/03-results.sql`, sqlFile(resultRevs));
  writeFileSync(`${outDir}/report.json`, JSON.stringify({
    ...report, events: eventRevs.length, new_events: [...evByKey.values()].filter((e) => e.isNew).length,
    new_players: playerRevs.length, results: resultRevs.length,
    tiers: eventRevs.reduce((acc: Record<string, number>, e) => ((acc[e.data.tier as string] = (acc[e.data.tier as string] ?? 0) + 1), acc), {}),
  }, null, 2));
  console.log(`events ${eventRevs.length}, new players ${playerRevs.length}, results ${resultRevs.length}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
