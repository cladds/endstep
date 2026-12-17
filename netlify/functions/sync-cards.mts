import type { Config } from "@netlify/functions";
import { createClient } from "@supabase/supabase-js";

// Nightly: pull the open FaB card dataset and upsert into public.cards.
const SOURCE =
  "https://raw.githubusercontent.com/the-fab-cube/flesh-and-blood-cards/develop/json/english/card.json";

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

export default async () => {
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } },
  );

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

  // carry ban / Living Legend changes onto hero archetypes
  const { data: changed, error: legErr } = await supabase.rpc("refresh_archetype_legality", { p_game: "fab" });
  if (legErr) throw legErr;

  // keep site search current with the day's imports and edits
  const { error: sErr } = await supabase.rpc("refresh_search");
  if (sErr) console.log("refresh_search", sErr.message);

  return new Response(`synced ${rows.length} cards, ${changed} legality rows changed`);
};

export const config: Config = { schedule: "@daily" };
