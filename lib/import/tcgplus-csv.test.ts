// Run: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import * as core from "./core.ts";
import {
  _copies, MATCH_PRESETS, STANDING_PRESETS, customMapping, parseMatchesCsv, parseStandingsCsv, resolveColumns, roundsIn,
} from "./tcgplus-csv.ts";

// Header row as Bandai TCG+ exports it (per DigiLab's parser); rows made up.
const TCGPLUS = `\ufeffRanking,Membership Number,User Name,Win Points,OMW %,OOMW %,Memo,Deck URLs
1,0000111122223333,Ana Cruz,18,62.5%,55.1%,OP12-061,https://example.com/deck/1
2,0000444455556666,Jo Bloggs,15,58.33%,54.0%,Green/Blue Luffy,
3,0000777788889999,Sam Lee,13,55.0%,52.2%,undefined,not a link
4,0000123412341234,Sam Lee,12,50.0%,51.0%,,
`;

test("TCG+ standings: preset finds the columns, points become records", () => {
  const p = parseStandingsCsv(TCGPLUS, STANDING_PRESETS.tcgplus.mapping, { rounds: 7 });
  assert.deepEqual(p.errors, []);
  assert.equal(p.rows.length, 4);
  const [a, b, c, d] = p.rows;
  assert.deepEqual([a.placement, a.name, a.wins, a.losses, a.draws], [1, "Ana Cruz", 6, 1, 0]);
  assert.equal(a.omw, 62.5);
  assert.equal(a.archetype, "OP12-061");
  assert.equal(a.deck_url, "https://example.com/deck/1");
  assert.deepEqual([b.wins, b.losses, b.draws], [5, 2, 0]);
  assert.deepEqual([c.wins, c.losses, c.draws], [4, 2, 1]);   // 13 = 4 wins + 1 draw
  assert.equal(c.archetype, null);                             // "undefined" memo
  assert.equal(c.deck_url, null);
  assert.equal(d.name, "Sam Lee (4)");                          // same name, different member number
  assert.ok(d.renamed);
  assert.ok(p.warnings.some((w) => w.includes("Draws were worked out")));
  assert.ok(p.warnings.some((w) => w.includes("isn't an https")));
  // the member number is never carried on a row
  assert.ok(!JSON.stringify(p.rows).includes("0000111122223333"));
});

test("TCG+ standings without a round count leave losses empty and say so", () => {
  const p = parseStandingsCsv(TCGPLUS, STANDING_PRESETS.tcgplus.mapping);
  assert.equal(p.rows[0].losses, null);
  assert.ok(p.warnings.some((w) => w.includes("number of Swiss rounds")));
});

test("points over the round count are an error", () => {
  const p = parseStandingsCsv("Ranking,User Name,Win Points\n1,Ann,30\n", STANDING_PRESETS.tcgplus.mapping, { rounds: 5 });
  assert.ok(p.errors.some((e) => e.includes("more than 5 rounds")));
});

test("same name twice with no member numbers is a duplicate", () => {
  const p = parseStandingsCsv("Place,Player\n1,Ann\n2,ann\n", STANDING_PRESETS.generic.mapping);
  assert.ok(p.errors.some((e) => e.includes("listed twice")));
});

test("generic spreadsheet with record and country, tab separated", () => {
  const p = parseStandingsCsv("Place\tPlayer\tLeader\tRecord\tCountry\n1\tAna\tRed Zoro\t7-1-1\tes\n2\tJo\tBlue Buggy\t7-2\tGBR\n", STANDING_PRESETS.generic.mapping);
  assert.deepEqual(p.errors, []);
  assert.deepEqual([p.rows[0].wins, p.rows[0].losses, p.rows[0].draws, p.rows[0].country], [7, 1, 1, "ES"]);
  assert.equal(p.rows[1].country, null);
  assert.equal(p.rows[1].archetype, "Blue Buggy");
});

test("unknown headers: clear error, then a custom mapping fixes it", () => {
  const csv = "Pos,Nick,Deck played,Score\n1,Ana,Red Zoro,6-1\n";
  const bad = parseStandingsCsv(csv, STANDING_PRESETS.generic.mapping);
  assert.ok(bad.errors[0].includes("Headers in the file: Pos, Nick, Deck played, Score"));
  const map = customMapping(STANDING_PRESETS.generic.mapping, { placement: "Pos", name: "Nick", archetype: "Deck played", record: "Score" });
  const ok = parseStandingsCsv(csv, map);
  assert.deepEqual(ok.errors, []);
  assert.deepEqual([ok.rows[0].name, ok.rows[0].archetype, ok.rows[0].wins, ok.rows[0].losses], ["Ana", "Red Zoro", 6, 1]);
});

test("resolveColumns ignores case, spaces and dots, and never maps one column twice", () => {
  const cols = resolveColumns(["user.name", "RANKING", "Win  Points"], STANDING_PRESETS.tcgplus.mapping);
  assert.deepEqual(cols, { placement: 1, name: 0, points: 2 });
});

test("rounds CSV: winners by name, number, score; byes and draws", () => {
  const csv = `Round,Table,Player 1,Player 2,Winner
1,1,Ana Cruz,Jo Bloggs,Ana Cruz
1,2,Sam Lee,BYE,
2,1,Jo Bloggs,Sam Lee,2
2,2,Ana Cruz,Kim,draw
3,1,Kim,Jo Bloggs,1-2
3,2,Ana Cruz,Sam Lee,someone else`;
  const p = parseMatchesCsv(csv, MATCH_PRESETS.generic.mapping);
  assert.deepEqual(p.errors, []);
  assert.deepEqual(p.rows.map((r) => r.result), ["a", "bye", "b", "draw", "b", null]);
  assert.equal(p.rows[1].b, null);
  assert.equal(roundsIn(p.rows), 3);
  assert.ok(p.warnings.some((w) => w.includes("neither player")));
});

test("rounds CSV: a player twice in a round is an error", () => {
  const p = parseMatchesCsv("Round,Player 1,Player 2,Winner\n1,Ana,Jo,Ana\n1,Ana,Kim,Kim\n", MATCH_PRESETS.generic.mapping);
  assert.ok(p.errors.some((e) => e.includes("plays twice in round 1")));
});

test("local helper copies match core.ts", () => {
  for (const x of ["  Jarl  Vetreiði ", "José", "O'Brien"]) assert.equal(_copies.normalise(x), core.normalise(x));
  for (const x of ['1,"Smith, Jo",Bravo\r\n2,Ann,"Say ""hi"""', "1\tJo\tKano\n\n2\tAnn\tDash", TCGPLUS]) assert.deepEqual(_copies.parseDelimited(x), core.parseDelimited(x));
});
