// Run: npm test  (node's built-in runner with type stripping)
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalise, slugify, uniqueSlug, parseDelimited, parsePlacement, parseRecord,
  parseResults, matchHero, matchPlayer,
} from "./core.ts";

test("normalise and slugify", () => {
  assert.equal(normalise("  Jarl  Vetreiði "), "jarl vetreidi");
  assert.equal(normalise("José"), "jose");
  assert.equal(slugify("Ruu'di, Gem Keeper"), "ruudi-gem-keeper");
  assert.equal(slugify("Arakni, 5L!p3d 7hRu 7h3 cR4X"), "arakni-5l-p3d-7hru-7h3-cr4x");
});

test("uniqueSlug", () => {
  const taken = new Set(["sam", "sam-2"]);
  assert.equal(uniqueSlug("sam", taken), "sam-3");
  assert.equal(uniqueSlug("ana", taken), "ana");
  assert.equal(uniqueSlug("ana", taken), "ana-2");
});

test("parseDelimited handles quotes, tabs, CRLF", () => {
  assert.deepEqual(parseDelimited('1,"Smith, Jo",Bravo\r\n2,Ann,"Say ""hi"""'), [
    ["1", "Smith, Jo", "Bravo"], ["2", "Ann", 'Say "hi"'],
  ]);
  assert.deepEqual(parseDelimited("1\tJo\tKano\n\n2\tAnn\tDash"), [["1", "Jo", "Kano"], ["2", "Ann", "Dash"]]);
});

test("parsePlacement", () => {
  assert.deepEqual(parsePlacement("1"), { placement: 1, label: null });
  assert.deepEqual(parsePlacement("3rd"), { placement: 3, label: null });
  assert.deepEqual(parsePlacement("5-8"), { placement: 5, label: "Top 8" });
  assert.deepEqual(parsePlacement("Top 8"), { placement: 5, label: "Top 8" });
});

test("parseRecord", () => {
  assert.deepEqual(parseRecord("7-2"), { wins: 7, losses: 2, draws: null });
  assert.deepEqual(parseRecord("6-2-1"), { wins: 6, losses: 2, draws: 1 });
  assert.deepEqual(parseRecord(""), { wins: null, losses: null, draws: null });
});

test("parseResults skips header, flags problems", () => {
  const { rows, errors } = parseResults(
    "Place,Player,Hero,Record,Deck,Country\n1,Jo,Kano,7-2,https://fabrary.net/decks/x,gb\n2,Ann,,6-3\n3,jo,Dash,,notaurl,GBR",
  );
  assert.equal(rows.length, 2);
  assert.equal(rows[0].country, "GB");
  assert.equal(rows[0].decklist_url, "https://fabrary.net/decks/x");
  assert.ok(errors.some((e) => e.includes("missing the hero for Ann")));
  assert.ok(errors.some((e) => e.includes("should start with https")));
  assert.ok(errors.some((e) => e.includes("2-letter country code")));
  assert.ok(errors.some((e) => e.includes("listed twice")));
});

test("matchHero is exact only", () => {
  const heroes = [
    { id: "1", name: "Fai", slug: "fai" },
    { id: "2", name: "Fai, Rising Rebellion", slug: "fai-rising-rebellion" },
  ];
  assert.equal(matchHero("fai", heroes)?.id, "1");
  assert.equal(matchHero("Fai, Rising Rebellion", heroes)?.id, "2");
  assert.equal(matchHero("fai-rising-rebellion", heroes)?.id, "2");
  assert.equal(matchHero("Rising Rebellion", heroes), null);
});

test("matchPlayer country rules", () => {
  const players = [
    { id: "a", name: "Sam Lee", slug: "sam-lee", country: "GB" },
    { id: "b", name: "Ana Cruz", slug: "ana-cruz", country: null, aliases: ["Ana C"] },
  ];
  assert.equal(matchPlayer("sam lee", "GB", players).kind, "existing");
  assert.equal(matchPlayer("Sam Lee", null, players).kind, "existing");
  assert.equal(matchPlayer("Sam Lee", "US", players).kind, "possible_duplicate");
  assert.equal(matchPlayer("Ana C", "ES", players).kind, "existing");
  assert.equal(matchPlayer("New Person", "GB", players).kind, "new");
});
