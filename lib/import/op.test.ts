// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanCardName, colours, opCardRows, type OptcgCard } from "./op-cards.ts";
import { leaderArchetype, leaderArchetypeId, leaderDisplayName, leaderShortName, matchLeader } from "./op-leaders.ts";
import { _copies } from "./op-leaders.ts";
import * as core from "./core.ts";
import { isCardId } from "./op-cards.ts";
import { parseDateRange, parseSchedule, place } from "./op-official.ts";

const card = (o: Partial<OptcgCard>): OptcgCard => ({
  card_set_id: "OP12-061", card_image_id: "OP12-061", card_name: "Donquixote Rosinante", card_type: "Leader", card_color: "Yellow Purple",
  card_cost: null, card_power: "5000", counter_amount: 0, life: "4", attribute: "Wisdom", sub_types: "Donquixote Pirates", rarity: "L",
  set_id: "OP-12", set_name: "Legacy of the Master", card_text: "rules text", card_image: "https://example.com/x.jpg", ...o,
});

test("card names and colours", () => {
  assert.equal(cleanCardName("Monkey.D.Luffy (001) (Parallel)"), "Monkey.D.Luffy");
  assert.equal(cleanCardName("Dracule Mihawk - OP14-020"), "Dracule Mihawk");
  assert.deepEqual(colours("Blue Green"), ["Green", "Blue"]);
  assert.deepEqual(colours("Purple Red"), ["Red", "Purple"]);
});

test("opCardRows: one row per card id, printings merged, no text or images", () => {
  const { cards, sets } = opCardRows([
    card({}),
    card({ card_image_id: "OP12-061_p1", card_name: "Donquixote Rosinante (Parallel)" }),
    card({ card_image_id: "OP12-061_p1", card_name: "Donquixote Rosinante (Parallel)" }),   // the API repeats rows
    card({ card_set_id: "P-030_r1", card_image_id: "P-030_r1", card_name: "Luffy (Reprint)", card_type: "Character", set_id: "OP-12" }),
  ]);
  assert.equal(cards.length, 2);
  const c = cards.find((x) => x.id === "OP12-061")!;
  assert.equal(c.printings.length, 2);
  assert.equal(c.functional_text, null);
  assert.ok(!JSON.stringify(c).includes("example.com"));
  assert.deepEqual(c.attributes.colors, ["Purple", "Yellow"]);
  assert.ok(cards.some((x) => x.id === "P-030"));
  assert.deepEqual(sets.map((s) => s.id), ["OP12"]);
});

test("leader names read like players say them", () => {
  assert.equal(leaderShortName("Monkey.D.Luffy (001)"), "Luffy");
  assert.equal(leaderShortName('Eustass"Captain"Kid (099)'), "Kid");
  assert.equal(leaderShortName("Trafalgar Law - OP14-001"), "Law");
  assert.equal(leaderShortName("Tony Tony.Chopper (001)"), "Chopper");
  assert.equal(leaderShortName("Roronoa Zoro & Sanji"), "Zoro & Sanji");
  assert.equal(leaderShortName("Ms. All Sunday"), "Ms. All Sunday");
  assert.equal(leaderShortName("Saint Gunko (060)"), "Saint Gunko");
  assert.equal(leaderDisplayName("Monkey.D.Luffy", colours("Blue Green")), "Green/Blue Luffy");
});

test("leader archetypes are keyed by card id", () => {
  const a = leaderArchetype({ id: "OP12-061", name: "Donquixote Rosinante", attributes: { colors: ["Purple", "Yellow"] } });
  assert.equal(a.name, "Purple/Yellow Rosinante");
  assert.equal(a.slug, "purple-yellow-rosinante-op12-061");
  assert.equal(a.card_id, "OP12-061");
  assert.equal(a.id, leaderArchetypeId("op12-061"));
  assert.match(a.id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test("matchLeader: card id, display name in any colour order, unique bare name", () => {
  const leaders = [
    leaderArchetype({ id: "OP01-003", name: "Monkey.D.Luffy", attributes: { colors: ["Red", "Green"] } }),
    leaderArchetype({ id: "OP16-022", name: "Monkey.D.Luffy", attributes: { colors: ["Green", "Blue"] } }),
    leaderArchetype({ id: "OP18-021", name: "Franky", attributes: { colors: ["Green", "Purple"] } }),
  ];
  assert.equal(matchLeader("OP16-022", leaders)?.card_id, "OP16-022");
  assert.equal(matchLeader("Luffy (op01-003)", leaders)?.card_id, "OP01-003");
  assert.equal(matchLeader("Green/Blue Luffy", leaders)?.card_id, "OP16-022");
  assert.equal(matchLeader("Blue Green Monkey.D.Luffy", leaders)?.card_id, "OP16-022");
  assert.equal(matchLeader("Franky", leaders)?.card_id, "OP18-021");
  assert.equal(matchLeader("Luffy", leaders), null);   // two Luffys: ambiguous
  assert.equal(matchLeader("", leaders), null);
});

test("official schedule: dates, places and the event block", () => {
  assert.deepEqual(parseDateRange("March 21-22, 2026"), ["2026-03-21", "2026-03-22"]);
  assert.deepEqual(parseDateRange("August 15-16 2026"), ["2026-08-15", "2026-08-16"]);
  assert.deepEqual(parseDateRange("July 30 - August 2, 2026"), ["2026-07-30", "2026-08-02"]);
  assert.deepEqual(parseDateRange("January 9, 2027"), ["2027-01-09", "2027-01-09"]);
  assert.deepEqual(place("WV Active Aldersley, Aldersley Road, Wolverhampton, UK"), { city: "Wolverhampton", country: "GB" });
  assert.deepEqual(place("Hampton Roads Convention Center, 1610 Coliseum Dr, Hampton, VA 23666, USA"), { city: "Hampton", country: "US" });

  const html = `<h2>Event Schedule and Tournament Organizer</h2><p>North America</p><p>Play!TCG (Gen Con 2026)</p>
    <p>Date: August 1, 2026</p><p>Venue: Indiana Convention Center, 200 South Capitol Avenue, Indianapolis, IN 46225, USA.</p><p>Link: Registration</p>
    <p>CoreTCG</p><p>Date: March 28-29, 2026</p><p>1101 W McKinley Ave, Pomona, CA 91768, USA</p>
    <p>Europe</p><p>[Season 2]</p><p>CS-International Date: January 16-17, 2027</p><p>Venue: ExCel</p>
    <p>Prize</p><p>Date: May 1, 2026</p>`;
  const ev = parseSchedule(html);
  assert.equal(ev.length, 3);
  assert.deepEqual([ev[0].organiser, ev[0].start, ev[0].city, ev[0].country, ev[0].venue], ["Play!TCG", "2026-08-01", "Indianapolis", "US", "Indiana Convention Center"]);
  assert.deepEqual([ev[1].organiser, ev[1].city, ev[1].venue], ["CoreTCG", "Pomona", null]);
  assert.deepEqual([ev[2].region, ev[2].organiser, ev[2].start, ev[2].end, ev[2].city], ["Europe", "CS-International", "2027-01-16", "2027-01-17", "London"]);
});

test("op-leaders' local helper copies match core.ts and op-cards.ts", () => {
  for (const x of ["  Jarl  Vetreiði ", "Monkey.D.Luffy", "Eustass\"Captain\"Kid", "José's Cup!"]) {
    assert.equal(_copies.normalise(x), core.normalise(x));
    assert.equal(_copies.slugify(x), core.slugify(x));
  }
  for (const x of ["Blue Green", "purple red", "Yellow/Black", ""]) assert.deepEqual(_copies.colours(x), colours(x));
  for (const x of ["Monkey.D.Luffy (001) (Parallel)", "Dracule Mihawk - OP14-020", "Nami"]) assert.equal(_copies.cleanCardName(x), cleanCardName(x));
  for (const x of ["OP12-061", "P-030", "P-030_r1", "op12-061"]) assert.equal(_copies.isCardId(x), isCardId(x));
});
