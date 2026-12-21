import { createClient } from "@supabase/supabase-js";
import { PKM_RAW, pokemonCardRow, pokemonSetRow } from "../../lib/import/pokemon.ts";
import { logged } from "../lib/sync-log.mts";

// Daily: new Pokémon sets and recent sets' cards (errata and legality land in the first weeks).
// The full back catalogue was loaded once by scripts/sync/pokemon-cards.ts.
// Runs from GitHub Actions (scripts/sync/run.ts calls this with no request). Netlify no longer
// schedules it, so refuse web requests: otherwise anyone could start a sync by URL.
export default async (req?: Request) => {
  if (req) return new Response("Not found", { status: 404 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  return logged(supabase, "sync-pokemon-cards", async () => {
    const sets: any[] = await (await fetch(`${PKM_RAW}/sets/en.json`)).json();
    const { data: have } = await supabase.from("sets").select("id, attributes").eq("game_id", "ptcg");
    const known = new Set((have ?? []).map((s) => s.attributes?.api_id ?? s.id));
    const recent = new Date(Date.now() - 45 * 864e5).toISOString().slice(0, 10);
    const todo = sets.filter((s) => !known.has(s.id) || (s.releaseDate ?? "").replace(/\//g, "-") >= recent).slice(0, 6);
    let cards = 0;
    for (const s of todo) {
      const r = await fetch(`${PKM_RAW}/cards/en/${s.id}.json`);
      if (!r.ok) continue;
      const rows = ((await r.json()) as any[]).map((c) => pokemonCardRow(c, s));
      for (let i = 0; i < rows.length; i += 500) {
        const { error } = await supabase.from("cards").upsert(rows.slice(i, i + 500), { onConflict: "game_id,id" });
        if (error) throw new Error(`cards ${s.id}: ${error.message}`);
      }
      cards += rows.length;
      // sub-sets (Trainer Gallery etc.) share the parent's code: only write the set row for the main set
      if (!/gallery|vault|classic collection/i.test(s.name)) {
        const { error } = await supabase.from("sets").upsert(pokemonSetRow(s, s.total ?? rows.length), { onConflict: "game_id,id" });
        if (error) throw new Error(`set ${s.id}: ${error.message}`);
      }
    }
    return { summary: `${todo.length} sets checked, ${cards} cards upserted`, stats: { sets: todo.map((s) => s.id), cards } };
  });
};

