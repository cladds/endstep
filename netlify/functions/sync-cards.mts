import { createClient } from "@supabase/supabase-js";
import { logged } from "../lib/sync-log.mts";

// Nightly: pull the open FaB card dataset and upsert into public.cards.
const SOURCE =
  "https://raw.githubusercontent.com/the-fab-cube/flesh-and-blood-cards/develop/json/english/card.json";

const SETS = "https://raw.githubusercontent.com/the-fab-cube/flesh-and-blood-cards/develop/json/english/set.json";

const FORMATS = ["cc", "blitz", "commoner", "ll", "silver_age", "upf"] as const;

type Raw = Record<string, any>;

function legality(c: Raw) {
  const out: Record<string, string> = {};
  for (const f of FORMATS) {
    if (c[`${f}_banned`]) out[f] = "banned";
    else if (c[`${f}_suspended`]) out[f] = "suspended";
    else if (c[`${f}_living_legend`]) out[f] = "living_legend";
    else if (c[`${f}_legal`]) out[f] = "legal";
    else if (f in c || `${f}_legal` in c) out[f] = "not_legal";
  }
  return out;
}

const num = (v: unknown) => (v === "" || v == null ? null : Number(v));
const str = (v: unknown) => (v === "" || v == null ? null : String(v));

// Runs from GitHub Actions (scripts/sync/run.ts calls this with no request). Netlify no longer
// schedules it, so refuse web requests: otherwise anyone could start a sync by URL.
export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );
  return logged(supabase, "sync-cards", async () => {

  const res = await fetch(SOURCE);
  if (!res.ok) throw new Error(`card fetch failed: ${res.status}`);
  const cards: Raw[] = await res.json();

  const rows = cards.map((c) => ({
    game_id: "fab",
    id: c.unique_id,
    name: c.name,
    pitch: Number.isFinite(num(c.pitch)) ? num(c.pitch) : null,
    cost: str(c.cost),
    power: str(c.power),
    defense: str(c.defense),
    health: str(c.health),
    intelligence: str(c.intelligence),
    type_text: str(c.type_text),
    types: c.types ?? [],
    keywords: c.card_keywords ?? [],
    functional_text: str(c.functional_text_plain),
    printings: c.printings ?? [],
    legality: legality(c),
    attributes: { traits: c.traits ?? [], arcane: str(c.arcane) },
    synced_at: new Date().toISOString(),
  }));

  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await supabase
      .from("cards")
      .upsert(rows.slice(i, i + 500), { onConflict: "game_id,id" });
    if (error) throw error;
  }

  // sets: first printing gives the release date and official links; card count from our cards
  const setRes = await fetch(SETS);
  if (setRes.ok) {
    const perSet = new Map<string, number>();
    for (const c of cards) for (const s of new Set<string>((c.printings ?? []).map((p: Raw) => p.set_id))) perSet.set(s, (perSet.get(s) ?? 0) + 1);
    const sets = ((await setRes.json()) as Raw[]).map((s) => {
      const p = (s.printings ?? [])[0] ?? {};
      return {
        game_id: "fab", id: s.id, name: s.name, series: null,
        released_on: p.initial_release_date ? String(p.initial_release_date).slice(0, 10) : null,
        card_count: perSet.get(s.id) ?? null, logo_url: str(p.set_logo), symbol_url: null,
        url: str(p.card_gallery) ?? str(p.product_page),
        attributes: { out_of_print: !!p.out_of_print, card_database: str(p.card_database), collectors_center: str(p.collectors_center) },
        synced_at: new Date().toISOString(),
      };
    });
    const { error: setErr } = await supabase.from("sets").upsert(sets, { onConflict: "game_id,id" });
    if (setErr) console.log("sets", setErr.message);
  }

  // carry ban / Living Legend changes onto hero archetypes
  const { data: changed, error: legErr } = await supabase.rpc("refresh_archetype_legality", { p_game: "fab" });
  if (legErr) throw legErr;

  // keep site search current with the day's imports and edits
  const { error: sErr } = await supabase.rpc("refresh_search");
  if (sErr) console.log("refresh_search", sErr.message);

  return { summary: `synced ${rows.length} cards, ${changed} legality rows changed`, stats: { cards: rows.length, legality_changed: changed } };
  });
};

