"use server";
import { createHash } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
import { matchHero, matchPlayer, normalise, slugify, uniqueSlug, type PlayerRow } from "@/lib/import/core";
import { keyId, matchLeader } from "@/lib/import/op-leaders";
import {
  MATCH_FIELDS, MATCH_PRESETS, STANDING_FIELDS, STANDING_PRESETS, customMapping, parseMatchesCsv, parseStandingsCsv, roundsIn,
  type MatchField, type MatchRow, type StandingField, type StandingRow,
} from "@/lib/import/tcgplus-csv";

// Standings (and optional rounds) CSV upload for any game. Rows become revisions under the user's
// own session, so the revisions trigger decides the status like any other edit. Same gate as the
// paste importer: autoconfirmed and up.
const TRUSTED = new Set(["autoconfirmed", "moderator", "admin"]);
const MAX_BYTES = 2_000_000;

export type UploadRow = StandingRow & {
  archetypeId: string | null; archetypeName: string | null;
  playerStatus: "existing" | "new" | "possible_duplicate"; playerLabel: string;
};
export type UploadState = {
  ok: boolean; errors: string[]; warnings: string[];
  rows: UploadRow[]; matches: { count: number; rounds: number | null; byes: number; unknownResults: number };
  standingsText: string; matchesText: string; standingsName: string; matchesName: string;
  headers: string[]; columns: Record<string, string>; matchHeaders: string[]; matchColumns: Record<string, string>;
  rounds: number | null;
} | null;

type Options = {
  preset: string; matchPreset: string; rounds: number | null;
  standingsMap: Partial<Record<StandingField, string>>; matchMap: Partial<Record<MatchField, string>>;
  sourceUrl: string | null;
};

function options(form: FormData): Options {
  const s = (k: string) => String(form.get(k) ?? "").trim();
  const rounds = Number(s("rounds"));
  return {
    // "exact": the commit form resends the headers the preview resolved, with no preset aliases on top
    preset: s("preset") === "exact" || STANDING_PRESETS[s("preset")] ? s("preset") : "tcgplus",
    matchPreset: s("match_preset") === "exact" || MATCH_PRESETS[s("match_preset")] ? s("match_preset") : "generic",
    rounds: Number.isInteger(rounds) && rounds > 0 && rounds < 30 ? rounds : null,
    standingsMap: Object.fromEntries(STANDING_FIELDS.map(({ field }) => [field, s(`map_${field}`)])),
    matchMap: Object.fromEntries(MATCH_FIELDS.map(({ field }) => [field, s(`mmap_${field}`)])),
    sourceUrl: /^https?:\/\/\S+$/i.test(s("source_url")) ? s("source_url") : null,
  };
}

/** File input wins over the textarea; on commit only the hidden textareas are sent back. */
async function readText(form: FormData, file: string, text: string): Promise<{ text: string; name: string }> {
  const f = form.get(file);
  if (f instanceof File && f.size > 0) {
    if (f.size > MAX_BYTES) throw new Error(`${f.name} is over 2 MB. Standings exports are much smaller; check it's the right file.`);
    return { text: await f.text(), name: f.name };
  }
  return { text: String(form.get(text) ?? ""), name: String(form.get(`${text}_name`) ?? "") };
}

async function context(eventId: string) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");
  const { data: me } = await supabase.from("profiles").select("role").eq("id", user.id).single();
  if (!me || !TRUSTED.has(me.role)) throw new Error("You can upload standings once you have 10 accepted edits.");

  const { data: event } = await supabase.from("events").select("*").eq("id", eventId).single();
  if (!event) throw new Error("Event not found");

  const [{ data: archetypes }, { data: players }, { data: aliases }, { data: existing }] = await Promise.all([
    supabase.from("archetypes").select("id, name, slug, card_id, attributes").eq("game_id", event.game_id).is("deleted_at", null).limit(5000),
    supabase.from("players").select("id, name, slug, country").is("deleted_at", null).limit(50000),
    supabase.from("player_aliases").select("player_id, alias").limit(50000),
    supabase.from("results").select("id, player_id").eq("event_id", event.id),
  ]);
  const byId = new Map<string, PlayerRow>((players ?? []).map((p) => [p.id, { ...p, aliases: [] as string[] }]));
  for (const a of aliases ?? []) byId.get(a.player_id)?.aliases?.push(a.alias);
  return {
    supabase, user, event, archetypes: archetypes ?? [], players: [...byId.values()],
    existing: new Map((existing ?? []).map((r) => [r.player_id, r.id])),
  };
}

type Ctx = Awaited<ReturnType<typeof context>>;

/** Deck text -> archetype: One Piece leaders by card id or colour + name, other games by exact name or slug. */
function findArchetype(game: string, text: string | null, archetypes: Ctx["archetypes"]) {
  if (!text) return null;
  return game === "op" ? matchLeader(text, archetypes) : matchHero(text, archetypes);
}

const label = (headers: string[], cols: Partial<Record<string, number>>) =>
  Object.fromEntries(Object.entries(cols).map(([f, i]) => [f, headers[i!] ?? ""]));

function build(ctx: Ctx, standingsText: string, matchesText: string, o: Options) {
  const standingsMap = customMapping(o.preset === "exact" ? {} : STANDING_PRESETS[o.preset].mapping, o.standingsMap);
  const matchMap = customMapping(o.matchPreset === "exact" ? {} : MATCH_PRESETS[o.matchPreset].mapping, o.matchMap);
  const m = matchesText.trim() ? parseMatchesCsv(matchesText, matchMap) : null;
  const rounds = o.rounds ?? (m ? roundsIn(m.rows.filter((r) => r.round > 0)) : null);
  const s = parseStandingsCsv(standingsText, standingsMap, { rounds });
  const errors = [...s.errors, ...(m?.errors ?? [])];
  const warnings = [...s.warnings, ...(m?.warnings ?? [])];

  const rows: UploadRow[] = s.rows.map((r) => {
    const a = findArchetype(ctx.event.game_id, r.archetype, ctx.archetypes);
    if (r.archetype && !a) warnings.push(`Line ${r.line}: no deck matches "${r.archetype}", the result is added without one`);
    const pm = matchPlayer(r.name, r.country, ctx.players);
    return {
      ...r, archetypeId: a?.id ?? null, archetypeName: a?.name ?? null, playerStatus: pm.kind,
      playerLabel: pm.kind === "existing" ? pm.player.name
        : pm.kind === "possible_duplicate" ? `new, same name as ${pm.candidates.map((c) => `${c.name} (${c.country ?? "?"})`).join(", ")}`
        : "new player",
    };
  });

  // every name in the rounds file must be a player in the standings
  const names = new Set(rows.map((r) => normalise(r.name)));
  if (m) for (const r of m.rows) for (const p of [r.a, r.b]) {
    if (p && !names.has(normalise(p))) errors.push(`Rounds line ${r.line}: ${p} isn't in the standings`);
  }
  if (!rows.length && !errors.length) errors.push("Nothing to import.");
  return { rows, matches: m?.rows ?? [], errors: [...new Set(errors)], warnings, rounds, s, m, standingsMap, matchMap };
}

export async function previewUpload(eventId: string, _prev: UploadState, form: FormData): Promise<UploadState> {
  const o = options(form);
  const st = await readText(form, "standings_file", "standings_text");
  const mt = await readText(form, "matches_file", "matches_text");
  const ctx = await context(eventId);
  const b = build(ctx, st.text, mt.text, o);
  return {
    ok: b.errors.length === 0, errors: b.errors, warnings: b.warnings, rows: b.rows,
    matches: { count: b.matches.length, rounds: roundsIn(b.matches), byes: b.matches.filter((x) => x.result === "bye").length, unknownResults: b.matches.filter((x) => x.result === null).length },
    standingsText: st.text, matchesText: mt.text, standingsName: st.name, matchesName: mt.name,
    headers: b.s.headers, columns: label(b.s.headers, b.s.columns), matchHeaders: b.m?.headers ?? [], matchColumns: b.m ? label(b.m.headers, b.m.columns) : {},
    rounds: b.rounds,
  };
}

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

export async function commitUpload(eventId: string, form: FormData) {
  const o = options(form);
  const standingsText = String(form.get("standings_text") ?? "");
  const matchesText = String(form.get("matches_text") ?? "");
  const ctx = await context(eventId);
  const { supabase, event, existing, players } = ctx;
  const b = build(ctx, standingsText, matchesText, o);
  if (b.errors.length) throw new Error(b.errors.join("\n"));

  // log the upload first so every revision can name it
  const uploads: Record<string, unknown>[] = [{
    event_id: event.id, kind: "standings", preset: o.preset, filename: String(form.get("standings_text_name") ?? "") || null,
    sha256: sha(standingsText), mapping: b.standingsMap, row_count: b.rows.length, source_url: o.sourceUrl,
  }];
  if (b.matches.length) uploads.push({
    event_id: event.id, kind: "matches", preset: o.matchPreset, filename: String(form.get("matches_text_name") ?? "") || null,
    sha256: sha(matchesText), mapping: b.matchMap, row_count: b.matches.length, source_url: o.sourceUrl,
  });
  const { data: logged, error: logErr } = await supabase.from("event_uploads").insert(uploads).select("id, kind");
  if (logErr) throw new Error(logErr.message);
  const uploadId = logged?.find((u) => u.kind === "standings")?.id ?? "";
  const note = `(upload ${uploadId.slice(0, 8)})`;

  const taken = new Set(players.map((p) => p.slug));
  const base = { source_url: o.sourceUrl, author_id: ctx.user.id }; // trigger re-stamps author and status
  const revisions: Record<string, unknown>[] = [];
  const playerOf = new Map<string, string>();       // normalised name -> player id
  const archetypeOf = new Map<string, string | null>();

  for (const r of b.rows) {
    const pm = matchPlayer(r.name, r.country, players);
    let playerId: string;
    if (pm.kind === "existing") playerId = pm.player.id;
    else {
      playerId = crypto.randomUUID();
      revisions.push({
        ...base, entity_kind: "player", entity_id: playerId,
        data: { id: playerId, slug: uniqueSlug(slugify(r.name) || "player", taken), name: r.name, country: r.country, deleted_at: null },
        summary: pm.kind === "possible_duplicate"
          ? `Import: new player from standings upload, possible duplicate of ${pm.candidates.map((c) => c.slug).join(", ")} ${note}`
          : `Import: new player from standings upload ${note}`,
      });
    }
    playerOf.set(normalise(r.name), playerId);
    archetypeOf.set(normalise(r.name), r.archetypeId);

    const resultKey = `upload:${event.id}:result:${playerId}`;
    const resultId = existing.get(playerId) ?? keyId(resultKey);
    revisions.push({
      ...base, entity_kind: "result", entity_id: resultId,
      data: {
        id: resultId, event_id: event.id, player_id: playerId, archetype_id: r.archetypeId,
        placement: r.placement, placement_label: null, wins: r.wins, losses: r.losses, draws: r.draws,
        decklist_url: r.deck_url, deleted_at: null,
      },
      summary: `Import: ${r.name}${r.archetypeName ? ` on ${r.archetypeName}` : ""}, from standings upload ${note}`,
    });
  }

  // rounds: ids from (event, round, player 1), so uploading the same file again updates, not duplicates
  const swiss = b.rounds ?? Infinity;
  for (const mr of b.matches as MatchRow[]) {
    const a = playerOf.get(normalise(mr.a))!, bb = mr.b ? playerOf.get(normalise(mr.b))! : null;
    const mk = `upload:${event.id}:match:${mr.round}:${a}`, mid = keyId(mk);
    revisions.push({
      ...base, entity_kind: "match", entity_id: mid,
      data: {
        id: mid, event_id: event.id, stage: mr.round > swiss ? "top_cut" : "swiss", round: mr.round, table_no: mr.table,
        player_a: a, player_b: bb, archetype_a: archetypeOf.get(normalise(mr.a)) ?? null, archetype_b: mr.b ? archetypeOf.get(normalise(mr.b)) ?? null : null,
        winner: mr.result === "a" ? a : mr.result === "b" ? bb : null, result: mr.result, score: mr.score, source_key: mk, deleted_at: null,
      },
      summary: `Import: round ${mr.round} from rounds upload ${note}`,
    });
  }

  // fill the field size when the event doesn't have one
  if (!event.player_count) {
    const { created_at: _c, updated_at: _u, ...row } = event;
    revisions.push({ ...base, entity_kind: "event", entity_id: event.id, data: { ...row, player_count: b.rows.length }, summary: `Player count from standings upload ${note}` });
  }

  // in order (players before results before matches), in chunks the API accepts
  for (let i = 0; i < revisions.length; i += 500) {
    const { error } = await supabase.from("revisions").insert(revisions.slice(i, i + 500));
    if (error) throw new Error(`Saved ${i} of ${revisions.length} rows, then: ${error.message}`);
  }

  revalidatePath(`/${event.game_id}/events/${event.slug}`);
  redirect(`/${event.game_id}/events/${event.slug}?imported=${b.rows.length}`);
}
