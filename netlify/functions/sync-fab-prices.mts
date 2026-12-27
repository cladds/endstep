import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { cardPrice, matchProducts, priceRows, type CmGuide, type CmProduct, type OurCard, type PriceRow } from "../../lib/prices.ts";
import { logged } from "../lib/sync-log.mts";

// Daily Flesh and Blood prices from Cardmarket's public files (written OK from Cardmarket) into
// cardmarket_prices (migration 20261227100000). Two downloads, no throttling needed. Cardmarket rebuilds
// them overnight CET; the workflow runs this at 06:00 UTC. Skips when the price guide's createdAt
// is not newer than the rows already stored.
//   run.ts fab-prices             upsert matched rows, drop rows from older builds
//   run.ts fab-prices --dry-run   FAB_PRICES_DRY_RUN=1: read cards with the public anon key, print counts and samples, write nothing
// Deployed unscheduled functions are reachable over HTTP, so any request is refused; run.ts calls
// the handler with no arguments.
const UA = { "user-agent": "Endstep/1.0 (+https://endstep.wiki)" };
const BASE = "https://downloads.s3.cardmarket.com/productCatalog";
const PRICES = `${BASE}/priceGuide/price_guide_16.json`;
const PRODUCTS = `${BASE}/productList/products_singles_16.json`;
const PUBLIC_URL = "https://obvrbaratzkcctwjnoop.supabase.co";
const PUBLIC_ANON = "sb_publishable_ARDQX-ekKG9WHZ-_L9CdFw_BYDN74Tp";

async function getJson(url: string) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

async function ourCards(supabase: SupabaseClient): Promise<OurCard[]> {
  const out: OurCard[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase.from("cards").select("id, name, pitch").eq("game_id", "fab").order("id").range(from, from + 999);
    if (error) throw new Error(`cards: ${error.message}`);
    out.push(...(data as OurCard[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

/** "2026-12-26T02:44:53+0100" -> "2026-12-26" (Cardmarket's own date) */
const day = (s: string | undefined) => (s && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null);

type Guide = { createdAt?: string; priceGuides: CmGuide[] };
const loadGuide = async () => (await getJson(PRICES)) as Guide;

async function build(supabase: SupabaseClient, guide: Guide) {
  const products = ((await getJson(PRODUCTS)) as { products: CmProduct[] }).products;
  const cards = await ourCards(supabase);
  const match = matchProducts(products, cards);
  const updatedOn = day(guide.createdAt);
  const rows = priceRows(guide.priceGuides, match.matched, updatedOn);
  return { products, guide, cards, match, updatedOn, rows };
}

async function dryRun() {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL || PUBLIC_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || PUBLIC_ANON, { auth: { persistSession: false } });
  const { products, guide, cards, match, updatedOn, rows } = await build(db, await loadGuide());
  const cardsMatched = new Set(match.matched.values());
  const cardsPriced = new Set(rows.map((r) => r.card_id));
  const byId = new Map(cards.map((c) => [c.id, c]));
  const pct = (a: number, b: number) => `${b ? ((100 * a) / b).toFixed(1) : 0}%`;
  const log = (...a: unknown[]) => console.log(...a);
  log(`price guide ${guide.createdAt} (${updatedOn}): ${guide.priceGuides.length} price entries; ${products.length} single products`);
  log(`products matched ${match.matched.size} (${pct(match.matched.size, products.length)}), unmatched ${match.unmatched.length}, ambiguous ${match.ambiguous.length}`);
  log(`our fab cards ${cards.length}: ${cardsMatched.size} matched a product (${pct(cardsMatched.size, cards.length)}), ${cardsPriced.size} have a price`);
  log(`rows to store ${rows.length} (non-foil ${rows.filter((r) => !r.foil).length}, foil ${rows.filter((r) => r.foil).length})`);
  // heap tuple ~24 B header + ~70 B data, pkey ~32 B, card index ~48 B per row
  log(`estimated size ~${Math.round((rows.length * 175) / 1024)} KB with indexes`);
  const unmatchedNames = [...new Map(match.unmatched.map((p) => [p.name, p])).keys()];
  log(`unmatched distinct names ${unmatchedNames.length}, e.g.:`, unmatchedNames.slice(0, 25));
  const amb = [...new Map(match.ambiguous.map((a) => [a.product.name, a])).values()];
  log(`ambiguous distinct names ${amb.length}, e.g.:`, amb.slice(0, 15).map((a) => `${a.product.name} -> ${a.cards.map((c) => `${byId.get(c)?.name}/${byId.get(c)?.pitch}`).join(", ")}`));
  const ourUnmatched = cards.filter((c) => !cardsMatched.has(c.id));
  log(`our cards with no product, e.g.:`, ourUnmatched.slice(0, 20).map((c) => `${c.name}${c.pitch ? ` (${c.pitch})` : ""}`));

  const show = (c: OurCard) => {
    const prices = cardPrice(rows.filter((r) => r.card_id === c.id));
    return `${c.name}${c.pitch ? ` (pitch ${c.pitch})` : ""}: ${prices.map((p) => `${p.foil ? "foil" : "non-foil"} from €${p.eur.toFixed(2)} [${p.cardmarket_id}, ${p.printings} priced]`).join("; ") || "no price"}`;
  };
  log("samples:");
  for (const n of ["Command and Conquer", "Snatch", "Enlightened Strike", "Fyendal's Spring Tunic"]) for (const c of cards.filter((x) => x.name === n)) log("  " + show(c));
  const top = [...rows].sort((a, b) => (b.trend ?? 0) - (a.trend ?? 0)).slice(0, 8);
  log("highest trend rows:");
  for (const r of top) log(`  ${byId.get(r.card_id)?.name} ${r.foil ? "foil" : "non-foil"} [${r.cardmarket_id}] trend €${r.trend} avg30 €${r.avg30} low €${r.low}`);
  const byCard = new Map<string, PriceRow[]>();
  for (const r of rows) byCard.set(r.card_id, [...(byCard.get(r.card_id) ?? []), r]);
  const dear = [...byCard.entries()].map(([id, rs]) => ({ c: byId.get(id)!, p: cardPrice(rs)[0] })).filter((x) => x.p).sort((a, b) => b.p.eur - a.p.eur).slice(0, 8);
  log("highest cheapest-printing prices (what card pages show):");
  for (const { c } of dear) log("  " + show(c));
  log("sample row:", rows[0]);
  return new Response(`dry run: ${rows.length} rows for ${cardsPriced.size} cards, nothing written`);
}

async function upsert(supabase: SupabaseClient, rows: PriceRow[]) {
  for (let i = 0; i < rows.length; i += 1000) {
    const { error } = await supabase.from("cardmarket_prices").upsert(rows.slice(i, i + 1000), { onConflict: "cardmarket_id,foil" });
    if (error) throw new Error(`cardmarket_prices ${i}: ${error.message}`);
  }
}

export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  if (process.env.FAB_PRICES_DRY_RUN === "1") return dryRun();
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "sync-fab-prices", async () => {
    const { data: last, error } = await supabase.from("cardmarket_prices").select("updated_on").order("updated_on", { ascending: false }).limit(1);
    if (error) throw new Error(`cardmarket_prices: ${error.message}`);
    const guide = await loadGuide();
    const have = last?.[0]?.updated_on as string | undefined;
    const fresh = day(guide.createdAt);
    if (have && fresh && fresh <= have) return { summary: `unchanged: price guide ${fresh} already stored`, stats: { updated_on: fresh } };
    const { products, match, updatedOn, rows } = await build(supabase, guide);
    if (!rows.length) throw new Error("no rows matched; refusing to replace prices");
    await upsert(supabase, rows);
    // rows from older builds: products that stopped matching or lost every price
    if (updatedOn) {
      const { error: delErr } = await supabase.from("cardmarket_prices").delete().lt("updated_on", updatedOn);
      if (delErr) throw new Error(`cardmarket_prices cleanup: ${delErr.message}`);
    }
    const stats = { updated_on: updatedOn, products: products.length, matched: match.matched.size, unmatched: match.unmatched.length, ambiguous: match.ambiguous.length, rows: rows.length };
    return { summary: `fab prices ${updatedOn}: ${rows.length} rows, ${match.matched.size}/${products.length} products matched`, stats };
  });
};
