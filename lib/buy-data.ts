import type { SupabaseClient } from "@supabase/supabase-js";
import { priceKey, type BuyLine, type BuySection } from "@/lib/buy";

/**
 * Add what Mass Entry naming needs beyond the decklist: MTG card layouts (DFCs go by their front
 * face) and, for FaB, which cards exist in one pitch only (TCGplayer names those without a colour).
 */
export async function enrichForBuy(supabase: SupabaseClient, game: string, deck: BuySection[]): Promise<BuySection[]> {
  if (game === "mtg") {
    const ids = [...new Set(deck.flatMap((s) => s.cards.map((c) => c.card_id)).filter(Boolean))] as string[];
    if (!ids.length) return deck;
    const { data } = await supabase.from("cards").select("id, layout:attributes->>layout").eq("game_id", game).in("id", ids);
    const layout = new Map((data ?? []).map((c: any) => [c.id, c.layout as string | null]));
    return deck.map((s) => ({ ...s, cards: s.cards.map((c) => ({ ...c, layout: c.card_id ? layout.get(c.card_id) ?? null : null })) }));
  }
  if (game === "fab") {
    const base = (n: string) => n.replace(/\s*\((red|yellow|blue)\)$/i, "").trim();
    const names = [...new Set(deck.flatMap((s) => s.cards.filter((c) => /\((red|yellow|blue)\)$/i.test(c.name)).map((c) => base(c.name))))];
    if (!names.length) return deck;
    const { data } = await supabase.from("cards").select("name, pitch").eq("game_id", "fab").in("name", names);
    const pitches = new Map<string, Set<number>>();
    for (const c of data ?? []) if (c.pitch) pitches.set(c.name, (pitches.get(c.name) ?? new Set()).add(c.pitch));
    return deck.map((s) => ({ ...s, cards: s.cards.map((c) => ({ ...c, one_pitch: pitches.get(base(c.name))?.size === 1 })) }));
  }
  if (game === "ptcg") {
    // set printed totals ("125/197") and, once card_prices is synced, exact TCGplayer product ids
    const keys = new Map<BuyLine, string>();
    for (const s of deck) for (const c of s.cards) { const k = priceKey("ptcg", c); if (k) keys.set(c, k); }
    if (!keys.size) return deck;
    const codes = [...new Set([...keys.values()].map((k) => k.split(" ")[0]))];
    const [{ data: sets }, { data: ids, error }] = await Promise.all([
      supabase.from("sets").select("id, printed_total:attributes->printed_total").eq("game_id", "ptcg").in("id", codes),
      supabase.from("card_prices").select("key, tcgplayer_id").eq("game_id", "ptcg").in("key", [...new Set(keys.values())]),
    ]);
    const total = new Map((sets ?? []).map((x: any) => [x.id, Number(x.printed_total) || null]));
    const pid = new Map(error ? [] : (ids ?? []).map((x: any) => [x.key, x.tcgplayer_id as string | null]));
    return deck.map((s) => ({ ...s, cards: s.cards.map((c) => {
      const k = keys.get(c);
      return k ? { ...c, printed_total: total.get(k.split(" ")[0]) ?? null, tcgplayer_id: pid.get(k) ?? null } : c;
    }) }));
  }
  return deck;
}

/** A result's game and decklist, for /go?deck=<result id>. */
export async function loadBuyDeck(supabase: SupabaseClient, resultId: string): Promise<{ game: string; deck: BuySection[] } | null> {
  if (!/^[0-9a-f-]{36}$/i.test(resultId)) return null;
  const { data } = await supabase.from("results").select("deck, events!inner(game_id)").eq("id", resultId).is("deleted_at", null).maybeSingle();
  const r = data as any;
  if (!r || !Array.isArray(r.deck) || !r.deck.length) return null;
  const game = r.events?.game_id as string;
  return { game, deck: await enrichForBuy(supabase, game, r.deck) };
}

/** Prices for a deck's cards, keyed like priceKey(). Empty map when the card_prices table isn't there yet. */
export async function loadPrices(supabase: SupabaseClient, game: string, keys: string[]) {
  const out = new Map<string, { usd: number | null; updated: string | null }>();
  if (!keys.length) return out;
  const { data, error } = await supabase.from("card_prices").select("key, usd, synced_at").eq("game_id", game).in("key", keys);
  if (error) return out;
  for (const p of data ?? []) out.set(p.key, { usd: p.usd == null ? null : Number(p.usd), updated: p.synced_at?.slice(0, 10) ?? null });
  return out;
}
