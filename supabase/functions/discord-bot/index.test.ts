// node --test --experimental-strip-types --no-warnings supabase/functions/discord-bot/index.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMMANDS, COLOURS, SITE, eventReply, flag, fmtDate, fmtRange, h2hReply, handleRequest, heroReply, md, metaReply, money,
  nextReply, norm, place, playerReply, prize, verifyDiscord, type Reply,
} from "./index.ts";

const toHex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function keypair() {
  const k = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const pub = toHex(await crypto.subtle.exportKey("raw", k.publicKey));
  const sign = async (msg: string) => toHex(await crypto.subtle.sign({ name: "Ed25519" }, k.privateKey, new TextEncoder().encode(msg)));
  return { pub, sign };
}

test("signature: valid passes, tampered, wrong key and junk fail", async () => {
  const a = await keypair(), b = await keypair();
  const ts = "1766300000", body = '{"type":1}';
  const sig = await a.sign(ts + body);
  assert.equal(await verifyDiscord(a.pub, sig, ts, body), true);
  assert.equal(await verifyDiscord(a.pub, sig, ts, '{"type":2}'), false);
  assert.equal(await verifyDiscord(a.pub, sig, "1766300001", body), false);
  assert.equal(await verifyDiscord(b.pub, sig, ts, body), false);
  assert.equal(await verifyDiscord(a.pub, "zz" + sig.slice(2), ts, body), false);
  assert.equal(await verifyDiscord(a.pub, sig.slice(0, 10), ts, body), false);
  assert.equal(await verifyDiscord(a.pub, null, ts, body), false);
  assert.equal(await verifyDiscord("", sig, ts, body), false);
});

test("http: PING answers PONG, bad signature is 401, GET is harmless", async () => {
  const k = await keypair();
  const env = { publicKey: k.pub, supabaseUrl: "http://localhost:1", supabaseKey: "x" };
  const body = JSON.stringify({ type: 1, application_id: "1", token: "t" });
  const ts = "1766300000";
  const req = (sig: string) => new Request("http://x/", { method: "POST", body, headers: { "x-signature-ed25519": sig, "x-signature-timestamp": ts } });
  const ok = await handleRequest(req(await k.sign(ts + body)), env);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { type: 1 });
  const bad = await handleRequest(req(await k.sign(ts + body + " ")), env);
  assert.equal(bad.status, 401);
  assert.equal((await handleRequest(new Request("http://x/"), env)).status, 200);
});

test("helpers", () => {
  assert.equal(fmtDate("2026-12-13"), "13 Dec 2026");
  assert.equal(fmtDate(null), "");
  assert.equal(fmtRange("2026-12-11", "2026-12-13"), "11-13 Dec 2026");
  assert.equal(fmtRange("2026-11-30", "2026-12-02"), "30 Nov-2 Dec 2026");
  assert.equal(fmtRange("2026-12-30", "2027-01-01"), "30 Dec 2026-1 Jan 2027");
  assert.equal(fmtRange("2026-12-13", "2026-12-13"), "13 Dec 2026");
  assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map((p) => place(p)), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "101st"]);
  assert.equal(place(9, "Top 16"), "Top 16");
  assert.equal(money(12500), "$12,500");
  assert.equal(flag("gb"), "🇬🇧");
  assert.equal(flag(null), "");
  assert.equal(flag("GBR"), "");
  assert.equal(md("x_*y*|[z]"), "x\\_\\*y\\*\\|\\[z\\]");
  assert.equal(norm("  Chițu, Alex! "), "chitu alex");
  assert.equal(prize(500, 1, null), 500);
  assert.equal(prize(null, 6, [{ from: 1, to: 1, usd: 10000 }, { from: 5, to: 8, usd: 1250 }]), 1250);
  assert.equal(prize(null, 20, [{ from: 1, to: 8, usd: 100 }]), 0);
});

// every reply: no pings, no em dashes, Discord's length limits
function check(r: Reply) {
  assert.deepEqual(r.allowed_mentions, { parse: [] });
  const text = JSON.stringify(r);
  assert.ok(!text.includes("\u2014"), "no em dashes");
  for (const e of r.embeds ?? []) {
    assert.ok(!e.title || e.title.length <= 256);
    assert.ok(!e.description || e.description.length <= 4096);
    assert.ok((e.fields ?? []).length <= 25);
    for (const f of e.fields ?? []) assert.ok(f.value.length > 0 && f.value.length <= 1024, `field ${f.name} length ${f.value.length}`);
    assert.ok(!e.url || e.url.startsWith(SITE));
  }
}

test("player reply", () => {
  const r = playerReply({
    slug: "jane-doe", name: "Jane Doe", country: "GB", game: "fab", results: 12, wins: 2, top8s: 5, winnings: 13750, rating: 1712.4,
    main: { name: "Lexi", n: 7 },
    last: [{ place: "1st", event: "Calling: Paris 2026", eventPath: "/fab/events/calling-paris-2026", deck: "Lexi", date: "2026-05-03" }],
  });
  check(r);
  const e = r.embeds![0];
  assert.equal(e.url, `${SITE}/players/jane-doe`);
  assert.equal(e.color, COLOURS.red);
  assert.match(e.description!, /🇬🇧 Flesh and Blood/);
  const f = Object.fromEntries(e.fields!.map((x) => [x.name, x.value]));
  assert.equal(f["Winnings"], "$13,750");
  assert.equal(f["Rating"], "1712");
  assert.equal(f["Most played hero"], "Lexi (7)");
  assert.equal(f["Last results"], `1st at [Calling: Paris 2026](${SITE}/fab/events/calling-paris-2026) with Lexi, 3 May 2026`);

  const unplaced = playerReply({
    slug: "x", name: "X", country: null, game: "fab", results: 1, wins: 0, top8s: 0, winnings: 0, rating: null, main: null,
    last: [{ place: "-", event: "Calling: Y", eventPath: "/fab/events/y", deck: null, date: null }],
  });
  assert.equal(unplaced.embeds![0].fields!.at(-1)!.value, `Played [Calling: Y](${SITE}/fab/events/y)`);

  const none = playerReply({ slug: "x", name: "X", country: null, game: "ptcg", results: 0, wins: 0, top8s: 0, winnings: 0, rating: null, main: null, last: [] });
  check(none);
  assert.match(none.embeds![0].description!, /No Pokémon TCG results on record yet\./);
});

test("event reply", () => {
  const base = {
    game: "fab", slug: "calling-paris-2026", name: "Calling: Paris 2026", tier: "The Calling", format: "Classic Constructed",
    start: "2026-05-01", end: "2026-05-03", city: "Paris", country: "FR", online: false, fieldSize: 412, today: "2026-12-21",
  };
  const r = eventReply({ ...base, top: [
    { place: 1, label: null, player: "Jane Doe", deck: "Lexi" }, { place: 2, label: null, player: "Sam_Roe", deck: "Kano" },
    { place: 3, label: "Top 4", player: "Ann", deck: null },
  ] });
  check(r);
  const e = r.embeds![0];
  assert.equal(e.color, COLOURS.champion);
  assert.equal(e.description, "The Calling · Classic Constructed · Paris 🇫🇷 · 1-3 May 2026");
  assert.equal(e.image!.url, `${SITE}/fab/events/calling-paris-2026/top8.png`);
  assert.equal(e.fields![0].value, "Jane Doe");
  assert.equal(e.fields![1].name, "Hero");
  assert.equal(e.fields![2].value, "412");
  assert.equal(e.fields![3].value, "1st Jane Doe · Lexi\n2nd Sam\\_Roe · Kano\nTop 4 Ann");

  const soon = eventReply({ ...base, start: "2027-01-10", end: null, top: [] });
  check(soon);
  assert.match(soon.embeds![0].description!, /Not played yet\.$/);
  assert.equal(soon.embeds![0].image, undefined);
});

test("hero reply", () => {
  const r = heroReply({
    game: "fab", slug: "lexi", name: "Lexi",
    share: { pct: 14.24, top8: 17, total: 120, format: "Classic Constructed" },
    winRate: { w: 106, l: 94 }, best: { name: "Kano", w: 20, l: 10 }, worst: { name: "Fai", w: 6, l: 12 },
    lastWin: { player: "Jane Doe", event: "Calling: Paris 2026", date: "2026-05-03", url: `${SITE}/fab/decks/abc` },
  });
  check(r);
  const f = Object.fromEntries(r.embeds![0].fields!.map((x) => [x.name, x.value]));
  assert.equal(f["Share of top 8s"], "14.2% (17 of 120) in Classic Constructed, major events, last 90 days");
  assert.equal(f["Win rate"], "53.0% over 200 matches, last year");
  assert.equal(f["Best matchup"], "Kano, 66.7% over 30");
  assert.equal(f["Worst matchup"], "Fai, 33.3% over 18");
  assert.equal(f["Latest winning list"], `[Jane Doe at Calling: Paris 2026](${SITE}/fab/decks/abc), 3 May 2026`);

  const empty = heroReply({ game: "fab", slug: "x", name: "X", share: null, winRate: null, best: null, worst: null, lastWin: null });
  check(empty);
  assert.deepEqual(empty.embeds![0].fields!.map((f) => f.value), ["No major top 8s in the last 90 days", "No matches on record", "None on record"]);
  const down = heroReply({ game: "fab", slug: "x", name: "X", matchupsDown: true, share: null, winRate: null, best: null, worst: null, lastWin: null });
  assert.equal(down.embeds![0].fields![1].value, "Not available right now");
});

test("h2h reply", () => {
  const meet = { event: "Calling: Paris 2026", eventPath: "/fab/events/calling-paris-2026", round: "round 7", heroA: "Lexi", heroB: "Kano", date: "2026-05-02" };
  const r = h2hReply({
    a: { slug: "jane", name: "Jane" }, b: { slug: "sam", name: "Sam" }, game: "fab", w: 3, l: 1, d: 0,
    last: [{ outcome: "W", ...meet }, { outcome: "L", ...meet, round: "top cut" }],
  });
  check(r);
  const e = r.embeds![0];
  assert.equal(e.url, `${SITE}/players/jane/vs/sam`);
  assert.equal(e.description, "Jane leads 3-1 in Flesh and Blood.");
  assert.equal(e.fields![0].name, "Last 2 of 4 meetings");
  assert.match(e.fields![0].value, /^W · \[Calling: Paris 2026\]\(.+\), round 7 · Lexi vs Kano\nL · /);
  const level = h2hReply({ a: { slug: "a", name: "A" }, b: { slug: "b", name: "B" }, game: null, w: 1, l: 1, d: 1, last: [] });
  assert.equal(level.embeds![0].description, "A is level at 1-1-1.");
  const none = h2hReply({ a: { slug: "a", name: "A" }, b: { slug: "b", name: "B" }, game: "fab", w: 0, l: 0, d: 0, last: [] });
  assert.equal(none.embeds![0].description, "No recorded matches between them in Flesh and Blood.");
});

test("meta reply", () => {
  const r = metaReply({
    game: "fab", format: { id: "cc", label: "Classic Constructed" }, period: "90", total: 200, wins: 25,
    rows: [{ name: "Lexi", slug: "lexi", top8: 30, wins: 4, w: 106, l: 94 }, { name: "Fai", slug: "fai", top8: 10, wins: 1, w: 0, l: 0 }],
  });
  assert.match(metaReply({ game: "fab", format: { id: "cc", label: "CC" }, period: "30", total: 1, wins: 0, rates: false, rows: [] }).embeds![0].footer!.text, /Win rates not available right now\.$/);
  check(r);
  const e = r.embeds![0];
  assert.equal(e.title, "Classic Constructed meta, last 90 days");
  assert.equal(e.url, `${SITE}/fab/meta?format=cc&period=90&tiers=major`);
  assert.equal(e.description, `1. [Lexi](${SITE}/fab/archetypes/lexi) 15.0%, 53.0% win rate (200)\n2. [Fai](${SITE}/fab/archetypes/fai) 5.0%`);
  assert.equal(e.color, COLOURS.black);
});

test("next reply", () => {
  const r = nextReply({ game: "fab", events: [
    { slug: "calling-x", name: "Calling: X", start: "2027-01-10", end: "2027-01-12", city: "Lisbon", country: "PT", online: false },
    { slug: "o", name: "Online Thing", start: "2027-02-01", end: null, city: null, country: null, online: true },
  ] });
  check(r);
  assert.equal(r.embeds![0].description, `10-12 Jan 2027 · [Calling: X](${SITE}/fab/events/calling-x) · Lisbon 🇵🇹\n1 Feb 2027 · [Online Thing](${SITE}/fab/events/o) · Online`);
  assert.equal(nextReply({ game: "ptcg", events: [] }).embeds![0].description, "Nothing on the calendar yet.");
});

test("command definitions fit Discord's rules", () => {
  for (const c of COMMANDS) {
    assert.match(c.name, /^[a-z0-9_-]{1,32}$/);
    assert.ok(c.description.length >= 1 && c.description.length <= 100, c.name);
    let optional = false;
    for (const o of c.options as { name: string; description: string; required?: boolean; choices?: unknown[] }[]) {
      assert.ok(o.description.length <= 100, `${c.name}.${o.name}`);
      if (!o.required) optional = true; else assert.ok(!optional, `${c.name}: required option after optional`);
      assert.ok(!o.choices || o.choices.length <= 25);
    }
  }
  assert.deepEqual(COMMANDS.map((c) => c.name), ["player", "event", "hero", "h2h", "meta", "next"]);
});
