// Full standings and prize payouts from fabtcg.com coverage, as endstep-bot revisions.
//
//   node --experimental-strip-types scripts/import/fabtcg-coverage.ts <coverage.json> <out-dir>
//
// coverage.json (collected in the browser):
//   { events: [{ op, title, prizes: [{ heading, head, rows }], coverage: [slug] }],
//     coverage: { slug: { title, lastStand, standings: [[rank, flag, name, hero, wins, raw]], playoffs: [{ round, n, matches: [[p1, p2]] }] } } }
//   where p = [name, flag, hero, isWinner]
//
// Placement: top cut from playoff results (final loser 2nd, semi losers 3rd, quarter losers 5th ...),
// everyone else by Swiss rank. Existing results (from decklists) keep their placement and gain a record.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { matchHero, matchPlayer, normalise, slugify, uniqueSlug, type PlayerRow } from "../../lib/import/core.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
const FLAG_FIX: Record<string, string> = { uk: "GB", en: "GB", sc: "GB", wa: "GB" };

type Side = [string, string | null, string, boolean] | null;
type Cov = { title: string; lastStand: number; standings: [string, string | null, string, string, string, string][]; playoffs: { round: string; n: number; matches: [Side, Side][] }[] };
type Input = { events: { op: string; title: string; prizes: { heading: string; head: string[]; rows: string[][] }[]; coverage: string[] }[]; coverage: Record<string, Cov> };
type Rev = { kind: string; id: string; data: Record<string, unknown>; summary: string; source: string | null };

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

const country = (flag: string | null) => (flag ? FLAG_FIX[flag.toLowerCase()] ?? (/^[a-z]{2}$/i.test(flag) ? flag.toUpperCase() : null) : null);
const STOP = new Set(["the", "of", "and", "calling", "battle", "hardened", "championship", "national", "nationals", "event", "tcg", "flesh", "blood"]);
const tokens = (s: string) => new Set(normalise(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t) && !/^20\d\d$/.test(t)));
function similarity(a: string, b: string) {
  const A = tokens(a), B = tokens(b);
  let n = 0; for (const t of A) if (B.has(t)) n++;
  return n / Math.max(1, Math.min(A.size, B.size));
}

/** "1st" -> [1,1], "3rd-4th" / "3-4" -> [3,4], "Top 8" -> [1,8], "9th - 16th" -> [9,16] */
function band(place: string): [number, number] | null {
  const nums = place.match(/\d+/g)?.map(Number) ?? [];
  if (/top\s*\d+/i.test(place) && nums.length === 1) return [1, nums[0]];
  if (nums.length === 1) return [nums[0], nums[0]];
  if (nums.length >= 2) return [nums[0], nums[1]];
  return null;
}
// tier from a coverage title or slug; null when it isn't a ranked event we track
function tierOf(t: string): string | null {
  const x = t.toLowerCase();
  if (/world[- ]champ/.test(x)) return "world_championship";
  if (/pro[- ]tour/.test(x)) return "pro_tour";
  if (/national/.test(x)) return "nationals";
  if (/battle[- ]hardened/.test(x)) return "battle_hardened";
  if (/showdown/.test(x)) return "showdown";
  // before "calling": "Calling Portland: Friday 5K" is a side event, not the Calling itself
  if (/premiere|\d+k\b|\b\d{3}\b/.test(x)) return "other";
  if (/calling/.test(x)) return "calling";
  return null;
}
const TIER_RANK = ["world_championship", "pro_tour", "nationals", "calling", "battle_hardened", "showdown", "proquest", "skirmish", "other"];
const usd = (s: string) => { const m = s.replace(/,/g, "").match(/\$\s*([\d.]+)\s*(k)?/i); return m ? Number(m[1]) * (m[2] ? 1000 : 1) : null; };

function sqlFile(rows: Rev[]) {
  if (!rows.length) return "-- nothing to insert\n";
  const chunks: string[] = [];
  for (let i = 0; i < rows.length; i += 500) {
    chunks.push(`insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n` + rows.slice(i, i + 500).map((r) =>
      `('${r.kind}', '${r.id}', '${JSON.stringify(r.data).replace(/'/g, "''")}'::jsonb, '${r.summary.replace(/'/g, "''")}', ${r.source ? `'${r.source.replace(/'/g, "''")}'` : "null"}, '${BOT}')`).join(",\n") + ";");
  }
  return `begin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\n${chunks.join("\n")}\ncommit;\n`;
}

async function main() {
  const [input, outDir] = process.argv.slice(2);
  if (!input || !outDir) throw new Error("usage: fabtcg-coverage.ts <coverage.json> <out-dir>");
  mkdirSync(outDir, { recursive: true });
  const data: Input = JSON.parse(readFileSync(input, "utf8"));

  const heroes = await api<{ id: string; name: string; slug: string }>("archetypes?select=id,name,slug&game_id=eq.fab&deleted_at=is.null");
  const events = await api<Record<string, any>>("events?select=*&game_id=eq.fab&deleted_at=is.null&coverage_url=not.is.null");
  const players = await api<PlayerRow>("players?select=id,name,slug,country&deleted_at=is.null");
  const results = await api<Record<string, any>>("results?select=*&deleted_at=is.null");

  const eventsByOp = new Map<string, Record<string, any>[]>();
  for (const e of events) {
    const op = String(e.coverage_url).replace(/#.*$/, "");
    eventsByOp.set(op, [...(eventsByOp.get(op) ?? []), e]);
  }
  const resultByPair = new Map(results.map((r) => [`${r.event_id}:${r.player_id}`, r]));
  const pool: PlayerRow[] = players.map((p) => ({ ...p }));
  const resolved = new Map<string, string>(); // normalised name|country -> player id chosen this run
  const fabEventIds = new Set((await api<{ id: string }>("events?select=id&game_id=eq.fab")).map((e) => e.id));
  const fabPlayers = new Set(results.filter((r) => fabEventIds.has(r.event_id)).map((r) => r.player_id));
  // deleted (merged) players keep their slug, and slugs are unique across all rows
  const pSlugs = new Set([...players.map((p) => p.slug), ...(await api<{ slug: string }>("players?select=slug&deleted_at=not.is.null")).map((p) => p.slug)]);
  const eSlugs = new Set((await api<{ slug: string }>("events?select=slug&game_id=eq.fab")).map((e) => e.slug));

  const report = { new_events: 0, coverage_pages: 0, mapped: 0, unmapped: [] as string[], new_players: 0, new_results: 0, updated_results: 0,
    unmatched_heroes: {} as Record<string, number>, possible_duplicates: 0, events_with_prizes: 0, players_per_event: [] as [string, number][] };
  const eventRevs: Rev[] = [], playerRevs: Rev[] = [], resultRevs: Rev[] = [];

  for (const ev of data.events) {
    const ours = eventsByOp.get(ev.op) ?? [];
    if (!ours.length) continue;

    // ---------- prizes: cash tables only, matched to our event by heading ----------
    const cash = ev.prizes.filter((t) => t.rows.some((r) => r.some((c) => usd(c) != null)));
    const prizeFor = new Map<string, { from: number; to: number; usd: number }[]>();
    // headings on these pages are unreliable, so pair tables and events by size:
    // biggest first prize goes to the highest tier event on the page, main events before side events
    const tables = cash.map((t) => {
      const col = Math.max(0, t.head.findIndex((h) => /prize money|cash|usd|\$/i.test(h)));
      return t.rows.map((r) => { const b = band(r[0] ?? ""); const v = usd(r[col] ?? "") ?? usd(r.join(" ")); return b && v ? { from: b[0], to: b[1], usd: v } : null; }).filter(Boolean) as { from: number; to: number; usd: number }[];
    }).filter((p) => p.length).sort((a, b) => (b.find((x) => x.from === 1)?.usd ?? 0) - (a.find((x) => x.from === 1)?.usd ?? 0));
    const ranked = [...ours].sort((a, b) => TIER_RANK.indexOf(a.tier) - TIER_RANK.indexOf(b.tier) || Number(String(a.name).includes("(")) - Number(String(b.name).includes("(")));
    tables.forEach((payouts, i) => { if (ranked[i]) prizeFor.set(ranked[i].id, payouts); });
    for (const [id, payouts] of prizeFor) {
      const e = ours.find((x) => x.id === id)!;
      const { created_at: _c, updated_at: _u, ...row } = e;
      eventRevs.push({ kind: "event", id, summary: "Import: prize payouts from the official event page", source: ev.op,
        data: { ...row, prize_payouts: payouts, prize_pool: payouts.reduce((s, b) => s + b.usd * (b.to - b.from + 1), 0) } });
      report.events_with_prizes++;
    }

    // ---------- standings ----------
    // One coverage page per event. Pair pages and our events by tier first, then name similarity,
    // each used once. A page with no partner is a side event (Battle Hardened, Showdown ...) we don't
    // have yet: create it from the main event's date and place.
    const pages = ev.coverage.filter((slug) => data.coverage[slug]?.standings?.length);
    const pairs: [number, string, Record<string, any>][] = [];
    for (const slug of pages) for (const e of ours) {
      const label = data.coverage[slug].title || slug.replace(/-/g, " ");
      pairs.push([(tierOf(`${slug} ${label}`) === e.tier ? 10 : 0) + similarity(label, e.name), slug, e]);
    }
    pairs.sort((a, b) => b[0] - a[0]);
    const targetOf = new Map<string, Record<string, any>>(), used = new Set<string>();
    for (const [score, slug, e] of pairs) if (score > 0 && !targetOf.has(slug) && !used.has(e.id)) { targetOf.set(slug, e); used.add(e.id); }
    const parent = [...ours].sort((a, b) => TIER_RANK.indexOf(a.tier) - TIER_RANK.indexOf(b.tier))[0];
    for (const slug of pages) {
      if (targetOf.has(slug)) continue;
      const cov = data.coverage[slug];
      const tier = tierOf(`${slug} ${cov.title}`);
      if (!tier) { report.unmapped.push(`${slug} (${ev.op})`); continue; }
      const year = parent.start_date?.slice(0, 4) ?? "";
      const title = /\d{4}/.test(cov.title) || !year ? cov.title : `${cov.title} ${year}`;
      const id = randomUUID();
      const eslug = uniqueSlug(slugify(title), eSlugs);
      const row = { id, game_id: "fab", slug: eslug, name: title, tier, format: null, season: parent.season ?? null, start_date: parent.start_date, end_date: parent.end_date,
        city: parent.city, country: parent.country, venue: parent.venue, organiser: parent.organiser, is_verified: false, body_md: "", deleted_at: null,
        source_key: `fabtcg:coverage:${slug}`, coverage_url: ev.op, is_online: false };
      eventRevs.push({ kind: "event", id, summary: "Import: side event from official coverage", source: `https://fabtcg.com/coverage/${slug}/`, data: row });
      targetOf.set(slug, row);
      report.new_events++;
    }
    for (const slug of pages) {
      const cov = data.coverage[slug];
      const target = targetOf.get(slug);
      if (!target) continue;
      report.coverage_pages++;
      report.mapped++;
      report.players_per_event.push([target.name, cov.standings.length]);

      // final placement from the top cut
      const place = new Map<string, number>(); // normalised name -> placement
      const rounds = [...cov.playoffs].sort((a, b) => a.n - b.n);
      for (const r of rounds) {
        const m = r.matches.filter(([a, b]) => a && b);
        for (const [a, b] of m) {
          const loser = a![3] ? b : b![3] ? a : null;
          if (loser) place.set(normalise(loser[0]), m.length + 1);
        }
      }
      const final = rounds.at(-1)?.matches.find(([a, b]) => a && b);
      if (final) { const w = final[0]![3] ? final[0] : final[1]![3] ? final[1] : null; if (w) place.set(normalise(w[0]), 1); }

      for (const [rankS, flag, name, heroName, winsS] of cov.standings) {
        if (!name) continue;
        const rank = Number(rankS) || null;
        const c = country(flag);
        const hero = heroName ? matchHero(heroName, heroes) : null;
        if (heroName && !hero) report.unmatched_heroes[heroName] = (report.unmatched_heroes[heroName] ?? 0) + 1;

        // a namesake already resolved in this run (or a candidate with FaB results) wins, so one
        // ambiguous name doesn't spawn a new player on every row
        const nk = `${normalise(name)}|${c ?? ""}`;
        let m = resolved.has(nk) ? { kind: "existing" as const, player: pool.find((p) => p.id === resolved.get(nk))! } : matchPlayer(name, c, pool);
        if (m.kind === "possible_duplicate") {
          const fab = m.candidates.filter((p) => fabPlayers.has(p.id) && (!c || !p.country || p.country === c));
          if (fab.length === 1) m = { kind: "existing", player: fab[0] };
        }
        let playerId: string;
        if (m.kind === "existing") playerId = m.player.id;
        else {
          playerId = randomUUID();
          const pslug = uniqueSlug(slugify(name), pSlugs);
          pool.push({ id: playerId, name, slug: pslug, country: c });
          if (m.kind === "possible_duplicate") report.possible_duplicates++;
          playerRevs.push({ kind: "player", id: playerId, source: `https://fabtcg.com/coverage/${slug}/`,
            summary: m.kind === "possible_duplicate" ? `Import: new player, possible duplicate of ${m.candidates.map((x) => x.slug).join(", ")}` : "Import: new player from event standings",
            data: { id: playerId, slug: pslug, name, country: c, source_key: `fabtcg:player:${pslug}`, deleted_at: null } });
          report.new_players++;
        }

        resolved.set(nk, playerId);
        const wins = winsS !== "" && !Number.isNaN(Number(winsS)) ? Number(winsS) : null;
        const losses = wins != null && cov.lastStand ? Math.max(0, cov.lastStand - wins) : null;
        const placement = place.get(normalise(name)) ?? rank;
        const existing = resultByPair.get(`${target.id}:${playerId}`);
        if (existing) {
          const { created_at: _c, updated_at: _u, ...row } = existing;
          resultRevs.push({ kind: "result", id: existing.id, source: `https://fabtcg.com/coverage/${slug}/standings/${cov.lastStand}/`, summary: "Import: record from event standings",
            data: { ...row, wins: row.wins ?? wins, losses: row.losses ?? losses, placement: row.placement ?? placement, archetype_id: row.archetype_id ?? hero?.id ?? null } });
          report.updated_results++;
        } else {
          const id = randomUUID();
          resultRevs.push({ kind: "result", id, source: `https://fabtcg.com/coverage/${slug}/standings/${cov.lastStand}/`, summary: "Import: event standings",
            data: { id, event_id: target.id, player_id: playerId, archetype_id: hero?.id ?? null, placement, placement_label: null, wins, losses,
              source_key: `fabtcg:standing:${slug}:${normalise(name)}`, deleted_at: null } });
          resultByPair.set(`${target.id}:${playerId}`, { id });
          report.new_results++;
        }
      }
      // field size for the event
      const { created_at: _c, updated_at: _u, ...row } = target;
      const prev = eventRevs.find((r) => r.id === target.id);
      if (prev) prev.data.player_count = cov.standings.length;
      else eventRevs.push({ kind: "event", id: target.id, summary: "Import: field size from event standings", source: `https://fabtcg.com/coverage/${slug}/`, data: { ...row, player_count: cov.standings.length } });
    }
  }

  writeFileSync(`${outDir}/01-events.sql`, sqlFile(eventRevs));
  writeFileSync(`${outDir}/02-players.sql`, sqlFile(playerRevs));
  writeFileSync(`${outDir}/03-results.sql`, sqlFile(resultRevs));
  writeFileSync(`${outDir}/report.json`, JSON.stringify({ ...report, players_per_event: report.players_per_event.slice(0, 15) }, null, 2));
  console.log(JSON.stringify({ ...report, unmapped: report.unmapped.length, players_per_event: undefined, unmatched_heroes: Object.keys(report.unmatched_heroes).length }, null, 2));
}

main().catch((e) => { console.error(e); process.exit(1); });
