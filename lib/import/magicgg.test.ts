// Run: npm test. Fixtures are excerpts of magic.gg pages cached in .scrape/mtg (lib/import/fixtures/magicgg).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  buildRevisions, cardIndex, coverageLinks, differs, inWindow, isLive, keyId, mergeDiscovered, nuxtData, parseArchive, parseDates,
  parseDecklists, parseEventsPage, parseRound, parseStandings, tierOf, type DbState, type EventPages,
} from "./magicgg.ts";

const fx = (name: string) => readFileSync(new URL(`./fixtures/magicgg/${name}`, import.meta.url), "utf8");

test("nuxt state is read without running it", () => {
  const d = nuxtData(`<script>window.__NUXT__=(function(a,b,c){x.tags=[];return {s:a,n:b,u:c,arr:[1,-2.5,"q\\u002Fr"],o:Object.create(null,{"k":{writable:true,value:{v:a}}})}}("A",3,void 0));</script>`);
  assert.deepEqual(d, { s: "A", n: 3, u: undefined, arr: [1, -2.5, "q/r"], o: { k: { v: "A" } } });
});

test("discovery: event archive and events page", () => {
  const archive = parseArchive(fx("archive.html"));
  assert.deepEqual(archive.map((d) => [d.slug, d.tier, d.start, d.end]), [
    ["magic-world-championship-32", "world_championship", "2026-11-13", "2026-11-15"],
    ["magic-spotlight-fracture-hartford-2026", "spotlight", "2026-10-23", "2026-10-25"],
    ["arena-championship-13", "arena_championship", "2026-10-24", "2026-10-25"],
    ["south-america-regional-championship-buenos-aires-october-2026", "regional_championship", "2026-10-24", "2026-10-25"],
    ["2026-magic-online-champions-showcase-season-2", null, "2026-09-20", "2026-09-20"],
    ["pro-tour-magic-the-gathering-marvel-super-heroes", "pro_tour", "2026-07-17", "2026-07-19"],
  ]); // the 2005 Worlds lives on magic.wizards.com and is left out
  assert.equal(archive[5].title, "Pro Tour Magic: The Gathering | Marvel Super Heroes");

  const events = parseEventsPage(fx("events.html"));
  assert.deepEqual(events.map((d) => [d.slug, d.tier, d.start]), [
    ["magic-world-championship-32", "world_championship", "2026-11-13"],
    ["arena-limited-championship-qualifier", null, "2027-01-16"],
    ["pro-tour-nauctis", "pro_tour", "2027-02-05"],
  ]);

  const all = mergeDiscovered(archive, events);
  assert.equal(all.find((d) => d.slug === "magic-world-championship-32")!.type, "World Championships");
  // started in the last 120 days, premier only, oldest first; Pro Tour Nauctis hasn't started
  assert.deepEqual(inWindow(all, "2026-12-21", 120).map((d) => d.slug), [
    "magic-spotlight-fracture-hartford-2026", "arena-championship-13", "south-america-regional-championship-buenos-aires-october-2026", "magic-world-championship-32",
  ]);
  assert.equal(isLive({ start: "2026-11-13", end: "2026-11-15" }, "2026-11-18"), true);
  assert.equal(isLive({ start: "2026-11-13", end: "2026-11-15" }, "2026-11-19"), false);
  assert.equal(tierOf("Championships", "arena-limited-championship-qualifier", "Arena Limited Championship Qualifier"), null);
});

test("dates", () => {
  assert.deepEqual(parseDates("October 31-November 1, 2026", null), ["2026-10-31", "2026-11-01"]);
  assert.deepEqual(parseDates(" May 29–31, 2026", null), ["2026-05-29", "2026-05-31"]);
  assert.deepEqual(parseDates("September 20, 2026", null), ["2026-09-20", "2026-09-20"]);
  assert.deepEqual(parseDates("November 13–15, 2026", "2026-11-13T10:00-08:00"), ["2026-11-13", "2026-11-15"]);
});

test("event page coverage links", () => {
  const c = coverageLinks(fx("event.html"), "magic-world-championship-32");
  assert.equal(c.finalPath, "news/magic-world-championship-32-final-standings");
  assert.deepEqual(c.roundResults.map(c.roundNo), [1, 2, 10]);
  assert.deepEqual(c.roundStandings, ["news/magic-world-championship-32-round-2-standings"]);
  assert.deepEqual(c.deckArticles, ["news/magic-world-championship-32-standard-decklists"]);
});

test("standings, round results, decklists", () => {
  const s = parseStandings(fx("standings.html"));
  assert.equal(s.length, 10);
  assert.deepEqual(s[0], { rank: 1, points: 33, first: "Stefan", last: "Schütz", name: "Stefan Schütz", prize: 100000 });

  const m = parseRound(fx("round.html"), 3, "https://magic.gg/news/x");
  assert.deepEqual(m.map((x) => [x.a, x.b, x.result, x.score]), [
    ["Arch Dota", "Nam Dang", "a", "2-0-0"],
    ["Alex Kans", "Eli Kassis", "a", "2-1-0"], // "Kans, Alexander won"
    ["Toru Horie", "Vinnie Fino", null, "2-1-0"], // "Toru, Horie won": unreadable here, inferred later from standings points
    ["Julio Bejarano Espejo", "Antonín Branis", "b", "2-1-0"], // "Braniš, Antonín won"
    ["Yuya Tase", null, "bye", null],
    ["Arne Huschenbeth", "Shuhei Nakamura", "draw", "1-1-0"],
  ]);

  const cards = cardIndex([
    { id: "11111111-1111-4111-8111-111111111111", name: "Swamp", type_text: "Basic Land — Swamp", cost: "", produced_mana: ["B"] },
    { id: "22222222-2222-4222-8222-222222222222", name: "Consult the Star Charts", type_text: "Instant", cost: "{1}{U}", cmc: 2, colors: ["U"] },
    { id: "33333333-3333-4333-8333-333333333333", name: "Watery Grave", type_text: "Land — Island Swamp", cost: "", produced_mana: ["U", "B"] },
    { id: "44444444-4444-4444-8444-444444444444", name: "Deadly Cover-Up", type_text: "Sorcery", cost: "{3}{B}{B}", cmc: 5, colors: ["B"] },
  ]);
  const [d] = parseDecklists(fx("decklist.html"), "https://magic.gg/decklists/x", cards.id);
  assert.equal(d.player, "January Adams");
  assert.equal(d.archetype, "Dimir Control");
  assert.equal(d.format, "standard");
  assert.deepEqual(d.sections.map((x) => x.section), ["Main", "Sideboard"]);
  assert.equal(d.sections[0].cards.reduce((n, c) => n + c.qty, 0), 60);
  assert.equal(d.sections[0].cards.find((c) => c.name === "Watery Grave")!.card_id, "33333333-3333-4333-8333-333333333333");
  assert.equal(d.sections[0].cards.find((c) => c.name === "Island")!.card_id, null);
});

test("card index matches split and double-faced cards by front face, with sync-mtg-cards' oracle ids", () => {
  const cards = cardIndex([{ id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Bonecrusher Giant // Stomp", type_text: "Creature — Giant // Instant — Adventure", cost: "{2}{R} // {1}{R}" }]);
  assert.equal(cards.id("Bonecrusher Giant"), "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
  assert.equal(cards.id("Bonecrusher Giant / Stomp"), "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa");
});

const emptyDb = (): DbState => ({ players: [], aliases: [], mtgPlayerIds: new Set(), events: [], archetypes: [], results: new Map(), matches: new Map() });
const pages = (): EventPages => ({
  slug: "magic-world-championship-32", url: "https://magic.gg/events/magic-world-championship-32", html: fx("event.html"), live: false,
  meta: { slug: "magic-world-championship-32", title: "Magic World Championship 32", type: "World Championships", tier: "world_championship", start: "2026-11-13", end: "2026-11-15", location: "Atlanta, USA", format: "Draft/Standard", url: "", source: "archive" },
  standings: { path: "news/magic-world-championship-32-final-standings", html: fx("standings.html"), final: true, round: null },
  rounds: [{ round: 3, path: "news/magic-world-championship-32-round-3-results", html: fx("round.html") }],
  deckPages: [{ path: "decklists/magic-world-championship-32-standard-decklists-a-l", html: fx("decklist.html") }],
});

test("revisions: deterministic ids, magic.gg sources, nothing on an unchanged rerun", () => {
  const b = buildRevisions([pages()], emptyDb(), null);
  assert.equal(b.events.length, 1);
  const ev = b.events[0];
  assert.equal(ev.id, keyId("magicgg:event:magic-world-championship-32"));
  assert.equal(ev.source, "https://magic.gg/events/magic-world-championship-32");
  assert.equal(ev.data.coverage_url, "https://magic.gg/events/magic-world-championship-32");
  assert.deepEqual([ev.data.tier, ev.data.start_date, ev.data.end_date, ev.data.city, ev.data.country, ev.data.format], ["world_championship", "2026-11-13", "2026-11-15", "Atlanta", "US", "standard"]);
  assert.ok([...b.results, ...b.matches, ...b.players, ...b.archetypes].every((r) => r.source.startsWith("https://magic.gg/")));
  const winner = b.results.find((r) => r.data.placement === 1)!;
  assert.equal(winner.id, keyId("magicgg:magic-world-championship-32:standing:stefan schutz"));
  assert.equal(winner.data.prize_usd, 100000);
  // standings players plus round players not in this cut of the standings
  assert.equal(b.results.filter((r) => r.data.placement != null).length, 10);
  assert.equal(b.matches.length, 6);
  assert.equal(b.matches[0].id, keyId("magicgg:magic-world-championship-32:match:3:1"));

  // same pages again, with the database now holding what we wrote: no revisions
  const db = emptyDb();
  db.events = b.events.map((r) => ({ ...r.data, created_at: "x" }));
  db.players = b.players.map((r) => r.data as any);
  db.archetypes = b.archetypes.map((r) => r.data as any);
  for (const r of b.results) db.results.set(r.data.source_key as string, { ...r.data });
  for (const r of b.matches) db.matches.set(r.data.source_key as string, { ...r.data });
  const again = buildRevisions([pages()], db, null);
  assert.deepEqual([again.events.length, again.players.length, again.archetypes.length, again.results.length, again.matches.length], [0, 0, 0, 0, 0]);
});

test("revisions: a same-name player from another game is kept separate and listed for review", () => {
  const db = emptyDb();
  db.players = [{ id: "p-fab", name: "Stefan Schütz", slug: "stefan-schutz", source_key: "fabtcg:player:x" }];
  const b = buildRevisions([pages()], db, null);
  const p = b.players.find((r) => r.data.name === "Stefan Schütz")!;
  assert.equal(p.data.slug, "stefan-schutz-2");
  assert.deepEqual(b.report.review.map((r) => [r.name, r.action]), [["Stefan Schütz", "new"]]);
  // ...but the one namesake who already plays Magic is the same person
  db.mtgPlayerIds.add("p-fab");
  const linked = buildRevisions([pages()], db, null);
  assert.equal(linked.players.some((r) => r.data.name === "Stefan Schütz"), false);
  assert.equal(linked.results.find((r) => r.data.placement === 1)!.data.player_id, "p-fab");
});

test("revisions: an event in progress uses the latest round standings", () => {
  const p = pages();
  p.standings = { ...p.standings!, path: "news/magic-world-championship-32-round-2-standings", final: false, round: 3 };
  const b = buildRevisions([p], emptyDb(), null);
  const r = b.results.find((x) => x.data.placement === 1)!;
  assert.match(r.summary, /after round 3 .*in progress/);
  assert.equal(r.source, "https://magic.gg/news/magic-world-championship-32-round-2-standings");
});

test("differs ignores jsonb key order", () => {
  assert.equal(differs({ a: 1, deck: [{ section: "Main", cards: [] }] }, { a: 1, deck: [{ cards: [], section: "Main" }], extra: 2 }), false);
  assert.equal(differs({ a: 1 }, { a: 2 }), true);
  assert.equal(differs({ a: 1 }, undefined), true);
});
