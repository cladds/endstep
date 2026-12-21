// Merge duplicate and junk FaB events, plus a few one-off event fixes, as endstep-bot revisions.
//
//   node --experimental-strip-types scripts/import/merge-duplicate-events.ts <out-dir> [.scrape dir]
//
// Duplicates: events whose names match once hero prefixes ("Kassai of the Golden Sand – Calling Los Angeles
// 2024"), "The", colons and typos are stripped, and whose start dates are within 2 days. Each group keeps one
// event (has coverage, then most results, then a clean slug); results, matches and links move to it.
// A player with a result in both keeps one row (the keeper's row, filled from the richer one), the other is
// soft deleted. Duplicate events are soft deleted; their slugs go in the keeper's revision summary
// (events has no alternate slug column). Groups with generic names, mixed formats or matches on both
// sides go to needs_review instead.
//
// Output (apply in order; later files snapshot the state after earlier ones):
//   01-results.sql  02-matches-links.sql  03-events.sql (merges)  04-formats.sql  05-event-fixes.sql
//   06-videos.sql (plain update, videos are not revisioned)  07-archetypes.sql  report.json  event-state.json
// event-state.json holds the final rows of every event touched here; fab-event-locations.ts reads it so
// its snapshots don't undo this.
import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { normalise, slugify } from "../../lib/import/core.ts";

const SUPABASE = "https://obvrbaratzkcctwjnoop.supabase.co";
const ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp"; // public key, read only
const BOT = "b0000000-0000-4000-8000-000000000001";
type Row = Record<string, any>;
async function api<T = Row>(path: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    // stable order, or Range paging can skip and repeat rows
    const r = await fetch(`${SUPABASE}/rest/v1/${path}${/[?&]order=/.test(path) ? "" : "&order=id"}`, { headers: { apikey: ANON, Range: `${from}-${from + 999}` } });
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    const page = (await r.json()) as T[]; out.push(...page);
    if (page.length < 1000) return out;
  }
}
const strip = ({ created_at: _c, updated_at: _u, ...row }: Row) => row;
type Rev = { kind: string; id: string; data: Row; summary: string; source?: string | null };
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const sql = (rows: Rev[]) => {
  if (!rows.length) return "-- nothing\n";
  const chunks: string[] = [];
  for (let i = 0; i < rows.length; i += 500) chunks.push(`insert into revisions (entity_kind, entity_id, data, summary, source_url, author_id) values\n` +
    rows.slice(i, i + 500).map((r) => `('${r.kind}', '${r.id}', ${q(JSON.stringify(r.data))}::jsonb, ${q(r.summary)}, ${r.source ? q(r.source) : "null"}, '${BOT}')`).join(",\n") + ";");
  return `begin;\nselect set_config('request.jwt.claims', '{"role": "service_role"}', true);\n${chunks.join("\n")}\ncommit;\n`;
};

const out = process.argv[2];
const scrape = process.argv[3] ?? ".scrape";
if (!out) throw new Error("usage: merge-duplicate-events.ts <out-dir> [.scrape dir]");
mkdirSync(out, { recursive: true });
const NOW = new Date().toISOString();

// ---------------------------------------------------------------- load
const all = await api("events?select=*&game_id=eq.fab");
const takenSlugs = new Set(all.map((e) => e.slug as string));
const events = all.filter((e) => !e.deleted_at);
const byId = new Map(all.map((e) => [e.id as string, e]));
// soft-deleted events by slug: the 2026-12-16 decklist re-import deleted clean-named events
// ("Calling Los Angeles 2024") and recreated them split by hero; those get restored as keepers
const deletedBySlug = new Map(all.filter((e) => e.deleted_at).map((e) => [e.slug as string, e]));
const bySlug = new Map(events.map((e) => [e.slug as string, e]));
const heroes = await api<{ name: string }>("archetypes?select=name&game_id=eq.fab&deleted_at=is.null");

// current state of every event row we touch; each revision snapshots this, so files stack
const state = new Map<string, Row>();
const cur = (id: string) => state.get(id) ?? strip(byId.get(id)!);
const patch = (id: string, p: Row) => { const r = { ...cur(id), ...p }; state.set(id, r); return r; };

const report = {
  merged_groups: [] as Row[], hero_prefixed_singletons: [] as string[], needs_review: [] as Row[], not_merged_same_name: [] as Row[],
  coverage_checks: [] as Row[], formats: [] as Row[], formats_unresolved: [] as Row[], fixes: [] as Row[], counts: {} as Row,
};

// ---------------------------------------------------------------- names
const clean = (s: string) => normalise(s).replace(/[^\p{L}\p{N} ]+/gu, " ").replace(/\s+/g, " ").trim();
const heroFull = new Set(heroes.map((h) => clean(h.name)));
const heroFirst = new Set(heroes.map((h) => clean(h.name).split(" ")[0]).filter((w) => w.length > 2));
const isHero = (p: string) => { const c = clean(p).replace(/ deck$/, ""); if (c.length < 3 || c === "the") return false; return heroFull.has(c) || [...heroFull].some((h) => h.startsWith(c + " ") || (c.includes(" ") && h.endsWith(" " + c))); };
const TIER_WORD = /^(the )?(calling|battle hardened|batle hardened|proquest|pro quest|skirmish|scgcon|scg con|world tour|realm rumble|metropole)/i;

/** Strip a hero prefix: "Kano Dracai of Aether – Calling Los Angeles 2024", "Briar Battle Hardened Singapore 2022". */
function base(name: string): { base: string; hero: string | null } {
  const n = name.replace(/\s+/g, " ").trim();
  const dash = n.match(/^(.+?)\s*[–—-]\s*(.+)$/);
  if (dash && isHero(dash[1]) && /\b(20\d\d)$/.test(dash[2])) return { base: dash[2].trim(), hero: dash[1].trim() };
  const words = n.split(" ");
  for (let k = 1; k <= 4 && k < words.length; k++) {
    const pre = words.slice(0, k).join(" "), rest = words.slice(k).join(" ");
    if (isHero(pre) && TIER_WORD.test(rest) && heroFirst.has(clean(words[0]))) return { base: rest, hero: pre };
  }
  return { base: n, hero: null };
}
const key = (b: string) => clean(b).replace(/\bbatle\b/g, "battle").replace(/^the /, "").replace(/\bthe calling\b/g, "calling")
  .replace(/\bscg con\b/g, "scgcon").replace(/\bpro quest\b/g, "proquest").replace(/\bjaniero\b/g, "janeiro");
// a name that says nothing about where: "Skirmish Season 10 2024", "Commoner Gold Foil 2025", "Pro Quest 2026"
const GENERIC = new Set(["calling", "battle", "hardened", "proquest", "skirmish", "season", "sunday", "showdown", "road", "to", "nationals", "commoner", "gold", "foil", "living", "legend", "pro", "quest", "tour", "silver", "age", "temporada", "draft", "blitz"]);
const isGeneric = (k: string) => k.split(" ").filter((t) => !GENERIC.has(t) && !/^\d+$/.test(t) && !/^s\d+$/.test(t)).length === 0;
const junkSlug = (s: string, hero: string | null) => !!hero || /-\d{1,2}$/.test(s) || /^https-/.test(s) || /^[\d-]+$/.test(s);
const days = (a: string | null, b: string | null) => (a && b ? Math.abs(Date.parse(a) - Date.parse(b)) / 864e5 : Infinity);

// ---------------------------------------------------------------- groups
const info = events.map((e) => { const b = base(e.name); return { e, ...b, key: key(b.base) }; });
const byKey = new Map<string, typeof info>();
for (const i of info) byKey.set(i.key, [...(byKey.get(i.key) ?? []), i]);

type Group = { members: Row[]; reason: string; key: string; forced?: boolean };
const groups: Group[] = [];
const singles: Row[] = []; // hero-prefixed events with no sibling: restored onto the old clean event if there is one
for (const [k, list] of byKey) {
  if (list.length < 2) { if (list[0].hero) singles.push(list[0].e); continue; }
  list.sort((a, b) => String(a.e.start_date).localeCompare(String(b.e.start_date)));
  // chain events whose dates are within 2 days
  const clusters: (typeof info)[] = [];
  for (const i of list) {
    const last = clusters.at(-1);
    if (last && days(last.at(-1)!.e.start_date, i.e.start_date) <= 2) last.push(i); else clusters.push([i]);
  }
  for (const c of clusters) if (c.length > 1) groups.push({ members: c.map((x) => x.e), key: k, reason: `same name "${c[0].base}" (hero prefixes / punctuation stripped), dates within 2 days` });
  for (const c of clusters) if (c.length === 1 && c[0].hero) singles.push(c[0].e);
  if (clusters.length > 1) report.not_merged_same_name.push({ key: k, events: list.map((x) => `${x.e.slug} (${x.e.start_date})`), why: "same name, dates more than 2 days apart: treated as separate events" });
}
for (const e of singles) groups.push({ members: [e], key: key(base(e.name).base), reason: "hero-prefixed name from the 2026-12-16 decklist re-import; the clean-named event it replaced is soft deleted" });
// hand-checked merges the date rule misses
const FORCED: { keep: string; dup: string; why: string }[] = [
  { keep: "calling-auckland-2023", dup: "calling-auckland-2023-2", why: "same coverage_url; its only decklist URL ends -calling-auckland-260223 (26 Feb 2023), so the 2023-03-26 date is a typo" },
];
report.needs_review.push({ group: "revered-world-tour-battle-hardened-philadelphia-2025 + reviled-world-tour-battle-hardened-philadelphia-2025",
  why: ["same event split by a deck-name prefix (Revered / Reviled are not heroes), both 2025-11-16; no clean event to merge into. Merge into one 'World Tour/Battle Hardened: Philadelphia 2025' by hand"] });
for (const f of FORCED) {
  const a = bySlug.get(f.keep), b = bySlug.get(f.dup);
  if (a && b) groups.push({ members: [a, b], key: key(a.name), reason: f.why, forced: true });
}

// ---------------------------------------------------------------- children of grouped events
const gIds = [...new Set(groups.flatMap((g) => g.members.map((m) => m.id)))];
const results: Row[] = [], matches: Row[] = [], links: Row[] = [], videos: Row[] = [];
for (let i = 0; i < gIds.length; i += 50) {
  const list = gIds.slice(i, i + 50).join(",");
  results.push(...await api(`results?select=*&deleted_at=is.null&event_id=in.(${list})`));
  matches.push(...await api(`matches?select=*&deleted_at=is.null&event_id=in.(${list})`));
  links.push(...await api(`links?select=*&deleted_at=is.null&entity_kind=eq.event&entity_id=in.(${list})`));
  videos.push(...await api(`videos?select=id,event_id&event_id=in.(${list})`));
}
const count = (rows: Row[], id: string, f = "event_id") => rows.filter((r) => r[f] === id).length;

const revs = { results: [] as Rev[], matchesLinks: [] as Rev[], events: [] as Rev[], fixes: [] as Rev[], formats: [] as Rev[], arche: [] as Rev[] };
const videoMoves: [string, string][] = [];
const RICH = ["archetype_id", "placement", "placement_label", "wins", "losses", "draws", "prize_usd", "decklist_url", "deck"];
const richness = (r: Row) => RICH.filter((f) => r[f] != null).length;

for (const g of groups) {
  const ms = g.members;
  const nRes = (e: Row) => count(results, e.id);
  const sorted = [...ms].sort((a, b) => Number(!!b.coverage_url) - Number(!!a.coverage_url)
    || Number(junkSlug(a.slug, base(a.name).hero)) - Number(junkSlug(b.slug, base(b.name).hero)) || nRes(b) - nRes(a) || a.slug.length - b.slug.length);
  let keeper = g.forced ? ms[0] : sorted[0];
  let restored = false;
  const cleanName = (n: string) => base(n).base.replace(/\bBatle\b/, "Battle").replace(/\bJaniero\b/, "Janeiro");
  if (!g.forced && junkSlug(keeper.slug, base(keeper.name).hero)) {
    const old = deletedBySlug.get(slugify(cleanName(keeper.name)));
    if (old && days(old.start_date, keeper.start_date) <= 2) { keeper = old; restored = true; }
  }
  const dups = ms.filter((m) => m.id !== keeper.id);
  if (!dups.length) { report.hero_prefixed_singletons.push(`${keeper.slug} (${keeper.start_date}): no soft-deleted clean event to restore; left as is`); continue; }
  const summaryOf = () => `${keeper.slug} <- ${dups.map((d) => d.slug).join(", ")}`;

  // ---- review gates
  const why: string[] = [];
  if (isGeneric(g.key)) why.push(`generic name "${g.key}": several stores' events share it, can't tell if they are one event`);
  const formats = new Set(ms.map((m) => m.format).filter(Boolean));
  if (formats.size > 1) why.push(`formats differ: ${[...formats].join(", ")}`);
  const withMatches = ms.filter((m) => count(matches, m.id) > 0);
  if (withMatches.length > 1) why.push(`matches on more than one event: ${withMatches.map((m) => m.slug).join(", ")}`);
  const covs = new Set(ms.map((m) => m.coverage_url).filter(Boolean));
  if (covs.size > 1) why.push(`different coverage_url values: ${[...covs].join(" | ")}`);
  if (why.length) { report.needs_review.push({ group: summaryOf(), events: ms.map((m) => `${m.slug} ${m.start_date} ${m.tier}/${m.format} results=${nRes(m)}`), why }); continue; }

  // ---- results
  const kept = new Map<string, Row>(); // player_id -> the row that stays (keeper event)
  for (const r of results.filter((r) => r.event_id === keeper.id)) kept.set(r.player_id, strip(r));
  const touched = new Set<string>();
  let moved = 0, deduped = 0;
  for (const d of dups) for (const r of results.filter((x) => x.event_id === d.id)) {
    const k = kept.get(r.player_id);
    if (!k) { const row = { ...strip(r), event_id: keeper.id }; kept.set(r.player_id, row); touched.add(r.id); moved++; continue; }
    // same player on both: the keeper's row stays, values from the richer row win, gaps filled from the other
    const [hi, lo] = richness(r) > richness(k) ? [strip(r), k] : [k, strip(r)];
    for (const f of RICH) k[f] = hi[f] ?? lo[f] ?? null;
    touched.add(k.id); deduped++;
    revs.results.push({ kind: "result", id: r.id, summary: `Merge duplicate event ${d.slug} into ${keeper.slug}: same player already has a result there`, data: { ...strip(r), deleted_at: NOW } });
  }
  for (const row of kept.values()) if (touched.has(row.id)) revs.results.push({ kind: "result", id: row.id, summary: `Merge duplicate event into ${keeper.slug}`, data: row });

  // ---- matches, links, videos
  for (const d of dups) {
    for (const m of matches.filter((x) => x.event_id === d.id)) revs.matchesLinks.push({ kind: "match", id: m.id, summary: `Merge duplicate event ${d.slug} into ${keeper.slug}`, data: { ...strip(m), event_id: keeper.id } });
    for (const l of links.filter((x) => x.entity_id === d.id)) revs.matchesLinks.push({ kind: "link", id: l.id, summary: `Merge duplicate event ${d.slug} into ${keeper.slug}`, data: { ...strip(l), entity_id: keeper.id } });
    for (const v of videos.filter((x) => x.event_id === d.id)) videoMoves.push([v.id, keeper.id]);
  }

  // ---- events: keeper fills gaps from duplicates; an all-hero-prefixed group gets a clean name and slug
  const fill: Row = restored ? { deleted_at: null } : {};
  for (const f of ["coverage_url", "info_url", "format", "city", "country", "venue", "organiser", "player_count", "prize_pool", "prize_payouts", "end_date"])
    if (keeper[f] == null) { const v = dups.find((d) => d[f] != null)?.[f]; if (v != null) fill[f] = v; }
  if (keeper.tier === "other") { const t = dups.find((d) => d.tier !== "other")?.tier; if (t) fill.tier = t; }
  const kb = base(keeper.name);
  let renamed: string | null = null;
  if (kb.hero || /^https-/.test(keeper.slug)) {
    const clean = cleanName(keeper.name);
    const s = slugify(clean);
    fill.name = clean;
    if (!takenSlugs.has(s)) { fill.slug = s; takenSlugs.add(s); renamed = s; }
  }
  const slugsGone = [keeper.slug, ...dups.map((d) => d.slug)].filter((s) => s !== (fill.slug ?? keeper.slug));
  const kRow = patch(keeper.id, fill);
  revs.events.push({ kind: "event", id: keeper.id, summary: `${restored ? "Restore (deleted 2026-12-16 when the decklist import split it by hero) and m" : "M"}erge duplicate events: ${dups.map((d) => d.slug).join(", ")}${renamed ? `; renamed from ${keeper.slug}` : ""}. Old slugs: ${slugsGone.join(", ")}`, data: kRow });
  for (const d of dups) revs.events.push({ kind: "event", id: d.id, summary: `Merged into ${fill.slug ?? keeper.slug}`, data: patch(d.id, { deleted_at: NOW }) });

  report.merged_groups.push({
    keeper: `${keeper.slug}${renamed ? ` -> ${renamed}` : ""}`, name: kRow.name, duplicates: dups.map((d) => `${d.slug} (${d.start_date}, ${nRes(d)} results)`),
    keeper_results_before: nRes(keeper), moved_results: moved, deduped_results: deduped,
    matches_moved: dups.reduce((s, d) => s + count(matches, d.id), 0), links_moved: dups.reduce((s, d) => s + links.filter((l) => l.entity_id === d.id).length, 0),
    filled: Object.keys(fill), reason: g.reason,
    keeper_why: g.forced ? "hand-checked" : restored ? "restored the soft-deleted clean-slug event" : keeper.coverage_url ? "has coverage_url" : !junkSlug(keeper.slug, kb.hero) ? "clean slug" : "most results",
  });
}

// ---------------------------------------------------------------- coverage_url checks
// fabtcg.com event pages host several coverage slugs (Calling + side events), so a Calling pointing at a
// World Premiere / Worlds page is normal. What is wrong: a coverage slug picked up from another page's sidebar.
const covRows = existsSync(`${scrape}/coverage.jsonl`) ? readFileSync(`${scrape}/coverage.jsonl`, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
const covTitle = new Map(covRows.map((c: Row) => [c.data.slug, c.data]));
// ---------------------------------------------------------------- formats
// From coverage round names ("Round 1 - Sealed Deck") or the name. Mixed sealed + draft stays for review.
const FMT: Record<string, string> = { "Classic Constructed": "cc", "Silver Age": "silver_age", "Sealed Deck": "sealed", "Booster Draft": "draft", "Living Legend": "ll", "Blitz": "blitz" };
const roundFormats = (slug: string) => { const d = covTitle.get(slug) as Row | undefined; const f: Record<string, number> = {}; for (const r of d?.rounds ?? []) { const x = String(r.name).split(" - ")[1]?.trim(); if (x) f[x] = (f[x] ?? 0) + 1; } return f; };
// limited events without coverage rounds (Spencer, 2026-12-21: mixed or unknown sealed/draft = "limited")
const LIMITED: Record<string, string> = {
  "battle-hardened-prague-2025": "no coverage; top 8 is only HNT young heroes (Arakni Web of Deceit, Cindra, Fang)",
  "battle-hardened-christchurch-2025": "no coverage; top 8 is only HNT young heroes (Arakni Web of Deceit, Cindra, Fang)",
  "battle-hardened-taipei-2025-2": "decklists only; heroes are High Seas young heroes (Gravy Bones, Marlynn, Puffin)",
};
const covSlugOf = (e: Row) => String(e.source_key ?? "").startsWith("fabtcg:coverage:") ? String(e.source_key).slice("fabtcg:coverage:".length) : null;
const today = new Date().toISOString().slice(0, 10);
for (const e of events.filter((x) => !x.format && x.start_date && x.start_date <= today && !state.get(x.id)?.deleted_at)) {
  const cs = covSlugOf(e);
  const rf = cs ? roundFormats(cs) : {};
  const kinds = Object.keys(rf);
  let fmt: string | null = null, why = "";
  if (kinds.length === 1 && FMT[kinds[0]]) { fmt = FMT[kinds[0]]; why = `coverage ${cs}: ${rf[kinds[0]]} rounds of ${kinds[0]}`; }
  else if (kinds.length === 2 && kinds.every((k) => k === "Sealed Deck" || k === "Booster Draft")) {
    fmt = "limited"; why = `coverage ${cs}: Sealed Deck x${rf["Sealed Deck"]} + Booster Draft x${rf["Booster Draft"]}`;
  }
  else if (LIMITED[e.slug]) { fmt = "limited"; why = LIMITED[e.slug]; }
  else if (/classic constructed/i.test(e.name)) { fmt = "cc"; why = "name says Classic Constructed"; }
  if (fmt) {
    revs.formats.push({ kind: "event", id: e.id, summary: `Set format ${fmt}: ${why}`, data: patch(e.id, { format: fmt }) });
    report.formats.push({ slug: e.slug, format: fmt, why });
  } else report.formats_unresolved.push({ slug: e.slug, coverage: cs, rounds: rf, why: kinds.length > 1 ? "mixed formats in coverage" : "no coverage rounds" });
}
// notes for the unresolved ones we looked at by hand
const NOTE: Record<string, string> = {
  "calling-bilbao-2026": "coverage is Sealed Deck x8 + Booster Draft x6 (young heroes in top 8 = limited, not silver_age). Pick sealed or draft",
  "calling-auckland-2026": "Sealed Deck x8 + Booster Draft x6. Pick sealed or draft",
  "calling-prague-2026": "Sealed Deck x8 + Booster Draft x9. Pick sealed or draft",
  "calling-minneapolis-2026": "Sealed Deck x8 + Booster Draft x9. Pick sealed or draft",
  "battle-hardened-prague-2025": "no coverage; top 8 heroes are only Arakni Web of Deceit / Cindra / Fang (HNT young heroes) so limited, sealed vs draft unknown",
  "battle-hardened-christchurch-2025": "no coverage; top 8 heroes are only Arakni Web of Deceit / Cindra / Fang (HNT young heroes) so limited, sealed vs draft unknown",
  "battle-hardened-taipei-2025-2": "decklists only (coverage belongs to battle-hardened-taipei-2025); heroes Gravy Bones / Marlynn / Puffin (young, High Seas) so limited, sealed vs draft unknown",
};
for (const u of report.formats_unresolved) if (NOTE[u.slug]) u.why = NOTE[u.slug];

// ---------------------------------------------------------------- coverage_url checks (after formats: file order = snapshot order)
const CHECK: Record<string, { verdict: string; fix?: Row; why: string }> = {
  "calling-prague-2026": { verdict: "ok", why: "Calling Prague ran on the Omens of the Third Age World Premiere Prague weekend; that page lists calling-prague coverage, standings are DE/PL/GB/CZ heavy" },
  "calling-minneapolis-2026": { verdict: "ok", why: "US Nationals 2026 / Calling Minneapolis share one page; calling-minneapolis coverage is listed there, field is 98% US" },
  "friday-5k-classic-constructed-2026": { verdict: "ok", why: "Friday $5k is a side event on the Calling Shenzhen page (CN/HK field)" },
  "compendium-of-rathe-world-premiere-2026": { verdict: "ok", why: "World Premiere London page lists compendium-of-rathe-world-premiere coverage; field is 44% GB" },
  "calling-paris-2026": { verdict: "ok", why: "Calling Paris ran on the Worlds Paris weekend; the Worlds page lists calling-paris coverage" },
  "usurp-the-shadow-throne-world-premiere-seoul-2026": {
    verdict: "fixed", fix: { coverage_url: "https://fabtcg.com/coverage/usurp-the-shadow-throne-world-premiere-seoul/" },
    why: "coverage slug was picked up from a sidebar: the same slug is listed on the Calling Kyoto, Calling Atlanta, Calling Bilbao and PT London 2025 pages. Its standings are the Seoul WP (KR 106, JP 119, US 72, SG 69: an international field, while Calling Kyoto is 76% JP), so the results are on the right event but coverage_url pointed at Kyoto. Set to the coverage page itself. start_date 2026-10-16 was copied from Kyoto: needs a real date",
  },
};
for (const [slug, c] of Object.entries(CHECK)) {
  const e = bySlug.get(slug);
  if (!e) { report.coverage_checks.push({ slug, verdict: "missing" }); continue; }
  report.coverage_checks.push({ slug, coverage_url: e.coverage_url, results: undefined, ...c });
  if (c.fix) revs.fixes.push({ kind: "event", id: e.id, summary: `Fix coverage_url: ${c.why.split(":")[0]}`, data: patch(e.id, c.fix), source: c.fix.coverage_url });
}
if (bySlug.get("usurp-the-shadow-throne-world-premiere-seoul-2026")) report.needs_review.push({ group: "usurp-the-shadow-throne-world-premiere-seoul-2026", why: ["start_date 2026-10-16 is Calling Kyoto's date, not the Seoul WP's; city Seoul"] });

// ---------------------------------------------------------------- one-off fixes
const FIXES: { slug: string; p: Row; why: string }[] = [
  { slug: "pro-tour-yokohama-2025", p: { tier: "proquest", name: "Pro Quest: Yokohama 2025 (GEEX Hobby Store)", slug: "pro-quest-yokohama-2025-geex-hobby-store" },
    why: "not a Pro Tour: its one result's decklist is .../diego-souza-marlynn-treasure-hunter-pro-quest-yokohama-geex-hobby-store/ (a Pro Quest for PT Yokohama 2026). Kept separate from pro-quest-yokohama-2025 (Gemini Games, 2 days earlier)" },
  { slug: "2026", p: { slug: "heroes-scramble-osaka-2026" }, why: "slug was empty-after-slugify Japanese name ヒーローズスクランブル大阪 (Heroes Scramble Osaka)" },
  { slug: "2026-2", p: { slug: "pro-quest-london-2026-tanyo" }, why: "slug was empty-after-slugify Japanese name プロクエスト：ロンドン タンヨ玩具店 (Pro Quest: London, Tanyo toy shop)" },
  { slug: "16-2026", p: { slug: "jungmu-shop-skirmish-season-16-2026" }, why: "slug lost the Korean name 정무샵 스커미시 시즌16 (Jungmu Shop Skirmish Season 16)" },
];
for (const f of FIXES) {
  const e = bySlug.get(f.slug);
  if (!e || state.get(e.id)?.deleted_at) continue;
  if (f.p.slug && takenSlugs.has(f.p.slug)) { report.needs_review.push({ group: f.slug, why: [`wanted slug ${f.p.slug} is taken`] }); continue; }
  if (f.p.slug) takenSlugs.add(f.p.slug);
  revs.fixes.push({ kind: "event", id: e.id, summary: `${f.p.slug ? `Rename slug ${f.slug} -> ${f.p.slug}. ` : ""}${f.why}`, data: patch(e.id, f.p) });
  report.fixes.push({ slug: f.slug, ...f.p, why: f.why });
}

// ---------------------------------------------------------------- archetype: Viserai, Between Worlds is young
const vbw = (await api("archetypes?select=*&game_id=eq.fab&slug=eq.viserai-between-worlds"))[0];
if (vbw) {
  const a = strip(vbw);
  revs.arche.push({ kind: "archetype", id: a.id, summary: "Viserai, Between Worlds is a young hero (Silver Age); adult counterpart is Viserai, the Forsaken",
    data: { ...a, attributes: { ...a.attributes, is_young: true, subtypes: ["Young"] } } });
}

// ---------------------------------------------------------------- write
writeFileSync(`${out}/01-results.sql`, sql(revs.results));
writeFileSync(`${out}/02-matches-links.sql`, sql(revs.matchesLinks));
writeFileSync(`${out}/03-events.sql`, sql(revs.events));
writeFileSync(`${out}/04-formats.sql`, sql(revs.formats));
writeFileSync(`${out}/06-videos.sql`, videoMoves.length ? `begin;\n${videoMoves.map(([v, e]) => `update videos set event_id = '${e}' where id = ${q(v)};`).join("\n")}\ncommit;\n` : "-- nothing\n");
writeFileSync(`${out}/05-event-fixes.sql`, sql(revs.fixes));
writeFileSync(`${out}/07-archetypes.sql`, sql(revs.arche));
writeFileSync(`${out}/event-state.json`, JSON.stringify(Object.fromEntries(state), null, 1));
report.counts = {
  groups_merged: report.merged_groups.length, events_soft_deleted: revs.events.filter((r) => r.data.deleted_at).length,
  result_revisions: revs.results.length, results_soft_deleted: revs.results.filter((r) => r.data.deleted_at).length,
  match_link_revisions: revs.matchesLinks.length, video_moves: videoMoves.length, format_fills: revs.formats.length,
  event_fixes: revs.fixes.length, archetype_revisions: revs.arche.length, needs_review: report.needs_review.length,
};
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.counts, null, 2));
