"use server";
import { redirect } from "next/navigation";
import { gameConfig } from "@/lib/games";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
import {
  matchHero, matchPlayer, parseResults, slugify, uniqueSlug,
  type PlayerRow, type ResultInput,
} from "@/lib/import/core";

const TRUSTED = new Set(["autoconfirmed", "moderator", "admin"]);

export type PreviewRow = ResultInput & {
  heroId: string | null;
  heroName: string | null;
  playerStatus: "existing" | "new" | "possible_duplicate";
  playerLabel: string;
};
export type PreviewState = { rows: PreviewRow[]; errors: string[]; text: string; ok: boolean } | null;

async function context(eventId: string) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!me || !TRUSTED.has(me.role)) throw new Error("You can paste a whole top cut once you have 10 accepted edits.");

  const { data: event } = await supabase.from("events").select("id, game_id, slug").eq("id", eventId).single();
  if (!event) throw new Error("Event not found");

  const [{ data: heroes }, { data: players }, { data: aliases }, { data: existing }] = await Promise.all([
    supabase.from("archetypes").select("id, name, slug").eq("game_id", event.game_id).is("deleted_at", null),
    supabase.from("players").select("id, name, slug, country").is("deleted_at", null).limit(20000),
    supabase.from("player_aliases").select("player_id, alias").limit(50000),
    supabase.from("results").select("id, player_id").eq("event_id", event.id),
  ]);
  const byId = new Map<string, PlayerRow>((players ?? []).map((p) => [p.id, { ...p, aliases: [] as string[] }]));
  for (const a of aliases ?? []) byId.get(a.player_id)?.aliases?.push(a.alias);

  return {
    supabase, user, event,
    heroes: heroes ?? [],
    players: [...byId.values()],
    existing: new Map((existing ?? []).map((r) => [r.player_id, r.id])),
  };
}

function preview(text: string, heroes: { id: string; name: string; slug: string }[], players: PlayerRow[], game: string) {
  const { rows, errors } = parseResults(text);
  const out: PreviewRow[] = rows.map((r) => {
    const hero = matchHero(r.hero, heroes);
    if (!hero) errors.push(game === "fab" ? `Line ${r.line}: no hero called "${r.hero}". Use the name exactly as it's printed on the card, e.g. "Fai, Rising Rebellion".` : `Line ${r.line}: no ${gameConfig(game).unit} called "${r.hero}" in this game. Use the name as its page shows it.`);
    const m = matchPlayer(r.player, r.country, players);
    return {
      ...r,
      heroId: hero?.id ?? null,
      heroName: hero?.name ?? null,
      playerStatus: m.kind,
      playerLabel:
        m.kind === "existing" ? m.player.name
        : m.kind === "possible_duplicate" ? `new, same name as ${m.candidates.map((c) => `${c.name} (${c.country ?? "?"})`).join(", ")}`
        : "will be added as a new player",
    };
  });
  if (!out.length && !errors.length) errors.push("Nothing to import.");
  return { rows: out, errors };
}

export async function previewImport(eventId: string, _prev: PreviewState, form: FormData): Promise<PreviewState> {
  const text = String(form.get("csv") ?? "");
  const { heroes, players, event } = await context(eventId);
  const { rows, errors } = preview(text, heroes, players, event.game_id);
  return { rows, errors, text, ok: errors.length === 0 };
}

export async function commitImport(eventId: string, form: FormData) {
  const text = String(form.get("csv") ?? "");
  const sourceUrl = String(form.get("source_url") ?? "").trim();
  if (!/^https?:\/\//i.test(sourceUrl)) throw new Error("Add a link to where these results were published.");

  const { supabase, user, event, heroes, players, existing } = await context(eventId);
  const { rows, errors } = preview(text, heroes, players, event.game_id);
  if (errors.length) throw new Error(errors.join("\n"));

  const taken = new Set(players.map((p) => p.slug));
  const revisions: Record<string, unknown>[] = [];
  const base = { source_url: sourceUrl, author_id: user.id }; // trigger re-stamps author

  for (const r of rows) {
    const m = matchPlayer(r.player, r.country, players);
    let playerId: string;
    if (m.kind === "existing") playerId = m.player.id;
    else {
      playerId = crypto.randomUUID();
      const slug = uniqueSlug(slugify(r.player), taken);
      revisions.push({
        ...base,
        entity_kind: "player",
        entity_id: playerId,
        data: { id: playerId, slug, name: r.player, country: r.country },
        summary: m.kind === "possible_duplicate"
          ? `Import: new player, possible duplicate of ${m.candidates.map((c) => c.slug).join(", ")}`
          : "Import: new player",
      });
    }

    const resultId = existing.get(playerId) ?? crypto.randomUUID();
    revisions.push({
      ...base,
      entity_kind: "result",
      entity_id: resultId,
      data: {
        id: resultId, event_id: event.id, player_id: playerId, archetype_id: r.heroId,
        placement: r.placement, placement_label: r.placement_label,
        wins: r.wins, losses: r.losses, draws: r.draws, decklist_url: r.decklist_url,
      },
      summary: `Import: ${r.player} on ${r.heroName}`,
    });
  }

  // one insert: rows are applied in order, so each new player exists before its result
  const { error } = await supabase.from("revisions").insert(revisions);
  if (error) throw new Error(error.message);

  revalidatePath(`/${event.game_id}/events/${event.slug}`);
  redirect(`/${event.game_id}/events/${event.slug}?imported=${rows.length}`);
}
