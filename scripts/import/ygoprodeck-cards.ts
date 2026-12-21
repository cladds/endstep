// Yu-Gi-Oh! cards and sets from the YGOPRODeck API into public.cards and public.sets.
//
//   node --experimental-strip-types scripts/import/ygoprodeck-cards.ts            dry run: counts and upsert size
//   node --experimental-strip-types scripts/import/ygoprodeck-cards.ts --refresh  re-download (2 API calls)
//   node --experimental-strip-types scripts/import/ygoprodeck-cards.ts --sql <out.sql>   write upsert SQL too
//
// API terms (https://ygoprodeck.com/api-guide/): max 20 requests a second, store data locally,
// do not hotlink images. This makes exactly two calls (full cardinfo, cardsets) and only when the
// local copy in .scrape/ygo/ is missing or --refresh is given. No database writes; the SQL file is
// applied by hand after review, like scripts/sync/pokemon-cards.ts. Images: see docs at the bottom.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { YGO_CARDINFO, YGO_CARDSETS, ygoCardRow, ygoSetRows } from "../../lib/import/ygo.ts";

const DIR = ".scrape/ygo";
const UA = { "user-agent": "EndstepBot/0.1 (+https://endstep.wiki/bot)" };
const q = (v: unknown) => (v == null ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const j = (v: unknown) => `'${JSON.stringify(v ?? null).replace(/'/g, "''")}'::jsonb`;
const arr = (v: string[]) => `ARRAY[${v.map(q).join(", ")}]::text[]`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function cached(file: string, url: string, refresh: boolean) {
  const path = `${DIR}/${file}`;
  if (!refresh && existsSync(path)) return JSON.parse(readFileSync(path, "utf8"));
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  const text = await r.text();
  writeFileSync(path, text);
  await sleep(1000); // well under 20/s; there are only two calls anyway
  return JSON.parse(text);
}

const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;

async function main() {
  const args = process.argv.slice(2);
  const refresh = args.includes("--refresh");
  const out = args.includes("--sql") ? args[args.indexOf("--sql") + 1] : null;
  mkdirSync(DIR, { recursive: true });

  const info = await cached("cardinfo.json", YGO_CARDINFO, refresh);
  const setsRaw = await cached("cardsets.json", YGO_CARDSETS, refresh);
  const cards = (info.data as any[]).map(ygoCardRow);
  const sets = ygoSetRows(setsRaw);

  const images = cards.reduce((n, c) => n + c.attributes.images.length, 0);
  const sql = [
    ...chunk(cards, 1000).map((rows) => `insert into cards (game_id, id, name, power, defense, type_text, types, keywords, functional_text, printings, legality, attributes) values\n${rows.map((c) =>
      `('ygo', ${q(c.id)}, ${q(c.name)}, ${q(c.power)}, ${q(c.defense)}, ${q(c.type_text)}, ${arr(c.types)}, ${arr(c.keywords)}, ${q(c.functional_text)}, ${j(c.printings)}, ${j(c.legality)}, ${j(c.attributes)})`).join(",\n")}\non conflict (game_id, id) do update set name = excluded.name, power = excluded.power, defense = excluded.defense, type_text = excluded.type_text, types = excluded.types, keywords = excluded.keywords, functional_text = excluded.functional_text, printings = excluded.printings, legality = excluded.legality, attributes = cards.attributes || excluded.attributes, synced_at = now();`),
    ...chunk(sets, 1000).map((rows) => `insert into sets (game_id, id, name, released_on, card_count, attributes) values\n${rows.map((s) =>
      `('ygo', ${q(s.id)}, ${q(s.name)}, ${q(s.released_on)}, ${s.card_count ?? "null"}, ${j(s.attributes)})`).join(",\n")}\non conflict (game_id, id) do update set name = excluded.name, released_on = excluded.released_on, card_count = excluded.card_count, attributes = excluded.attributes, synced_at = now();`),
  ];
  const body = `begin;\n${sql.join("\n")}\ncommit;\n`;
  const jsonBytes = Buffer.byteLength(JSON.stringify(cards)) + Buffer.byteLength(JSON.stringify(sets));

  const byFrame: Record<string, number> = {};
  for (const c of cards) byFrame[c.attributes.frame ?? "?"] = (byFrame[c.attributes.frame ?? "?"] ?? 0) + 1;
  const report = {
    cards: cards.length, sets: sets.length, sets_raw: setsRaw.length, printings: cards.reduce((n, c) => n + c.printings.length, 0), images,
    not_tcg: cards.filter((c) => c.legality.advanced === "not_legal").length,
    banned: cards.filter((c) => c.legality.advanced === "banned").length, limited: cards.filter((c) => c.legality.advanced === "limited").length,
    semi_limited: cards.filter((c) => c.legality.advanced === "semi_limited").length,
    genesys_pointed: cards.filter((c) => c.attributes.genesys_points > 0).length,
    by_frame: byFrame,
    upsert_json: mb(jsonBytes), upsert_sql: mb(Buffer.byteLength(body)),
    sample: cards.find((c) => c.name === "Ash Blossom & Joyous Spring") ?? cards[0],
  };
  writeFileSync(`${DIR}/cards-report.json`, JSON.stringify(report, null, 2));
  if (out) { writeFileSync(out, body); console.log(`wrote ${out}`); }
  console.log(JSON.stringify({ ...report, sample: { id: report.sample.id, name: report.sample.name, printings: report.sample.printings.length } }, null, 2));
}

function chunk<T>(xs: T[], n: number) { const out: T[][] = []; for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n)); return out; }

main().catch((e) => { console.error(e); process.exit(1); });

// Image copy plan (not run; needs Spencer's OK, it writes to Storage):
// 1. Create a public Supabase Storage bucket `card-images` (path ygo/<image id>.jpg).
// 2. One-off script: for each attributes.images[] entry with copied=false, download `src` ONCE,
//    at most 5 a second (their limit is 20/s; images are on the same host), upload, set copied=true
//    and printings[].image_url to the public Storage URL. Resume-safe via the copied flag.
// 3. Size: ~14k cards, ~15k artworks (alt arts add ~1k). Full images are 421x614 JPEG, about
//    80-120 KB each: ~1.5 GB. image_url_small (168x246, ~15 KB) would be ~230 MB. Recommend
//    copying the full image and serving it through Supabase image transforms or next/image.
//    The free plan's 1 GB storage would not hold the full set; Pro (100 GB) does.
// 4. The nightly sync only adds new image ids with copied=false; a small follow-up copies those.
