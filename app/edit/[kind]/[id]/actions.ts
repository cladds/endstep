"use server";
import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { parsePayouts } from "@/lib/prize";
import { purgeEntity } from "@/lib/purge";
import { EDITABLE, NUMERIC, TABLE, type EntityKind } from "@/lib/types";

export async function submitRevision(kind: EntityKind, id: string, form: FormData) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const fields = EDITABLE[kind];
  if (!fields) throw new Error("This page type can't be edited yet");

  const isNew = id === "new";
  const entityId = isNew ? crypto.randomUUID() : id;

  // start from the live row so the revision is a full snapshot
  let base: Record<string, unknown> = {};
  if (!isNew) {
    const { data } = await supabase.from(TABLE[kind]).select("*").eq("id", id).maybeSingle();
    if (!data) throw new Error("Not found");
    base = data;
  }
  delete base.created_at;
  delete base.updated_at;

  const data: Record<string, unknown> = { ...base, id: entityId };
  for (const f of fields) {
    const raw = form.get(f);
    if (raw === null) continue;
    const v = String(raw).trim();
    data[f] = v === "" ? null : f === "prize_payouts" ? parsePayouts(v) : NUMERIC.has(f) ? Number(v) : v;
  }
  if (kind === "format_change") data.cards = await cardIds(supabase, String(data.game_id ?? "fab"), data.cards);
  if (form.get("delete") === "on") data.deleted_at = new Date().toISOString();

  const { error } = await supabase.from("revisions").insert({
    entity_kind: kind,
    entity_id: entityId,
    data,
    summary: String(form.get("summary") ?? "") || null,
    source_url: String(form.get("source_url") ?? "") || null,
    author_id: user.id, // overwritten server-side by trigger
  });
  if (error) throw new Error(error.message);
  // autoconfirmed edits are live now; pending ones get purged when a moderator approves
  await purgeEntity(supabase, kind, data);

  redirect(`/edit/${kind}/${entityId}?saved=1`);
}

// Format change cards: one per line, a card id or a name. "Snatch (red)" picks one pitch; a FaB name
// with no pitch covers every pitch, as ban notices do.
async function cardIds(supabase: Awaited<ReturnType<typeof supabaseServer>>, game: string, raw: unknown): Promise<string[]> {
  if (Array.isArray(raw)) return raw.map(String);
  const lines = String(raw ?? "").split(/\n/).map((l) => l.trim()).filter(Boolean);
  const out: string[] = [];
  for (const line of lines) {
    const { data: byId } = await supabase.from("cards").select("id").eq("game_id", game).eq("id", line).maybeSingle();
    if (byId) { out.push(byId.id); continue; }
    const m = /^(.*?)\s*\((red|yellow|blue)\)$/i.exec(line);
    let q = supabase.from("cards").select("id").eq("game_id", game).ilike("name", (m ? m[1] : line).replace(/[%_]/g, "\\$&"));
    if (m) q = q.eq("pitch", ["red", "yellow", "blue"].indexOf(m[2].toLowerCase()) + 1);
    const { data } = await q.limit(6);
    if (!data?.length) throw new Error(`No card called "${line}"`);
    out.push(...data.map((c) => c.id));
  }
  return [...new Set(out)];
}
