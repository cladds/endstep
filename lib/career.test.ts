import { test } from "node:test";
import assert from "node:assert/strict";
import { bestRun, careerStory, monthsSpanned, type CareerRow } from "./career.ts";
import { plain, eventName, shortHero, surname, count } from "./story.ts";

const MAJOR = ["world_championship", "pro_tour", "nationals", "calling", "battle_hardened", "showdown"];
const major = () => MAJOR;
let n = 0;
const row = (date: string, tier: string, placement: number | null, hero: string | null, name = `Calling: Town${++n} ${date.slice(0, 4)}`, players = 100): CareerRow => ({
  placement,
  hero: hero ? { slug: hero.toLowerCase().replace(/[^a-z]+/g, "-"), name: hero } : null,
  event: { slug: `ev-${n}-${date}`, name, start_date: date, tier, game_id: "fab", player_count: players },
});

test("story helpers", () => {
  assert.equal(eventName("Calling: Lyon 2024"), "Calling Lyon 2024");
  assert.equal(eventName("National Championship 2026 - United Kingdom"), "National Championship 2026, United Kingdom");
  assert.equal(shortHero("Arakni, Marionette"), "Arakni");
  assert.equal(surname("Jacob Clements"), "Clements");
  assert.equal(surname("Pakawat"), "Pakawat");
  assert.equal(count(1, "top 8"), "one top 8");
  assert.equal(count(4, "top 8"), "four top 8s");
  assert.equal(count(12, "top 8"), "12 top 8s");
});

test("bestRun finds the densest six months", () => {
  const r = bestRun(["2024-01-01", "2025-03-01", "2025-04-01", "2025-06-01", "2025-07-15", "2026-05-01"]);
  assert.deepEqual(r, { from: 1, to: 4 });
  assert.equal(monthsSpanned("2025-03-01", "2025-07-15"), 5);
  assert.equal(monthsSpanned("2025-11-20", "2026-02-02"), 4);
});

test("players under the threshold get no story", () => {
  const s = careerStory({ name: "A B", slug: "a-b", major, today: "2026-12-27", results: [row("2026-01-01", "calling", 3, "Kano"), row("2026-02-01", "calling", 5, "Kano"), row("2026-03-01", "calling", 20, "Kano")] });
  assert.equal(s, null);
});

test("side events and non-majors do not count", () => {
  const s = careerStory({ name: "A B", slug: "a-b", major, today: "2026-12-27", results: [
    row("2026-01-01", "calling", 1, "Kano", "Calling: Lille 2026 (Draft)"),
    row("2026-02-01", "skirmish", 1, "Kano"),
    row("2026-03-01", "nationals", 1, "Kano", "Road to Nationals 2026"),
  ] });
  assert.equal(s, null);
});

test("one major win is enough, and reads as a single sentence", () => {
  const s = careerStory({ name: "Ann Lee", slug: "ann-lee", major, today: "2026-12-27", results: [row("2025-06-01", "calling", 1, "Kano, Dracai of Aether", "Calling: Lyon 2025")] });
  assert.ok(s);
  assert.equal(plain(s.opener[0]), "Ann Lee won Calling Lyon 2025 on Kano.");
  assert.ok(s.chapters.some((c) => c.key === "win"));
  assert.ok(!plain(s.opener).includes("1 top 8s"));
});

test("an active player with a run, a signature hero, a big win and recent form", () => {
  const results = [
    row("2024-09-28", "calling", 3, "Enigma, Ledger of Ancestry", "Calling: Lyon 2024"),
    row("2025-02-01", "calling", 3, "Arakni, Marionette"),
    row("2026-03-21", "calling", 1, "Arakni, Marionette"),
    row("2026-04-24", "calling", 5, "Arakni, Marionette"),
    row("2026-07-04", "nationals", 1, "Arakni, Marionette", "National Championship 2026 - United Kingdom"),
    row("2026-07-16", "pro_tour", 1, "Arakni, Web of Deceit", "Pro Tour: Las Vegas 2026", 405),
    row("2026-11-13", "calling", 1, "Levia, Shadowborn Abomination", "Calling: Sydney 2026"),
    row("2026-12-11", "calling", 20, "Levia, Shadowborn Abomination"),
    row("2026-12-18", "calling", null, "Kayo"),
  ];
  const s = careerStory({ name: "Jacob Clements", slug: "jacob-clements", major, today: "2026-12-27", results, rivals: [{ slug: "x-y", name: "X Y", w: 3, l: 2, d: 0 }] });
  assert.ok(s);
  const text = plain(s.opener);
  assert.match(text, /Calling Lyon 2024/);
  assert.match(text, /six more major top 8s|six more have followed/);
  assert.match(text, /most of them on Arakni/);
  assert.match(text, /Pro Tour Las Vegas 2026/);
  assert.match(text, /won one of them, Calling Sydney 2026/);
  assert.ok(s.opener.length >= 2 && s.opener.length <= 4);
  assert.deepEqual(s.chapters.map((c) => c.key), ["breakthrough", "peak", "win", "hero", "rival", "form"]);
  // links go to the event, hero, season and head to head pages
  const hrefs = s.chapters.flatMap((c) => [c.lead, ...c.detail]).map((p) => p.href).filter(Boolean);
  assert.ok(hrefs.includes("/fab/2026"));
  assert.ok(hrefs.includes("/players/jacob-clements/vs/x-y"));
  assert.ok(hrefs.some((h) => h!.startsWith("/fab/archetypes/arakni")));
  for (const bad of [/\b1 top 8s/, /\bone more major top 8s/, /  /, /—/, /,\s*\./]) assert.doesNotMatch(text, bad);
});

test("a retired player reads in the past tense", () => {
  const results = [
    row("2021-03-01", "calling", 4, "Bravo, Showstopper"),
    row("2021-06-01", "pro_tour", 2, "Bravo, Showstopper", "Pro Tour: Baltimore 2021"),
    row("2022-02-01", "pro_tour", 6, "Bravo, Showstopper"),
  ];
  const s = careerStory({ name: "Old Timer", slug: "old-timer", major, today: "2026-12-27", results });
  assert.ok(s);
  const text = plain(s.opener);
  assert.doesNotMatch(text, /has made|so far/);
  assert.match(text, /never won a major/);
  assert.equal(s.chapters.find((c) => c.key === "form")!.detail[0].text.includes("None in the last 90 days"), true);
});

test("wording varies between players but not between renders", () => {
  const results = [row("2025-01-01", "calling", 3, "Kano"), row("2025-02-01", "calling", 4, "Kano"), row("2025-03-01", "calling", 2, "Kano"), row("2026-12-01", "calling", 8, "Kano")];
  const texts = new Set<string>();
  for (const slug of ["a", "b", "c", "d", "e", "f", "g", "h"]) {
    const one = plain(careerStory({ name: "Pat Doe", slug, major, today: "2026-12-27", results })!.opener);
    assert.equal(one, plain(careerStory({ name: "Pat Doe", slug, major, today: "2026-12-27", results })!.opener));
    texts.add(one);
  }
  assert.ok(texts.size > 1);
});

test("a breakthrough win is named once, and a bigger final than any win is mentioned", () => {
  const s = careerStory({ name: "Art Tre", slug: "art", major, today: "2026-12-27", results: [
    row("2024-03-01", "pro_tour", 1, "Dromai, Ash Artist", "Pro Tour: Los Angeles 2024"),
    row("2025-06-01", "calling", 1, "Verdance"), row("2025-08-01", "calling", 4, "Verdance"), row("2026-12-01", "calling", 6, "Verdance"),
  ] });
  const text = plain(s!.opener);
  assert.match(text, /broke through by winning Pro Tour Los Angeles 2024|first major top 8 for Art Tre came with a win at|Since winning Pro Tour/);
  assert.equal(text.split("Pro Tour Los Angeles 2024").length - 1, 1);
  assert.match(text, /That first win is still the biggest of two\./);

  const d = careerStory({ name: "Matt Dilks", slug: "md", major, today: "2026-12-27", results: [
    row("2022-03-01", "battle_hardened", 8, "Viserai"), row("2022-05-01", "battle_hardened", 3, "Viserai"),
    row("2024-03-01", "calling", 1, "Kassai of the Golden Sand", "Calling: Los Angeles 2024"),
    row("2025-11-13", "world_championship", 2, "Gravy Bones, Shipwrecked Looter", "World Championships 2025"),
  ] });
  assert.match(plain(d!.opener), /Dilks won Calling Los Angeles 2024 on Kassai of the Golden Sand, and reached the final of the World Championships 2025\./);
});
