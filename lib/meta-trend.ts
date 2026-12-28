// Reads behind the meta trend chart: archetype_daily rows for one format and window, and the format
// changes (bans, releases) to mark on it. Both cached; both fail soft through safe() at the call site.
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { cardImage } from "@/lib/cards";
import { isMissing } from "@/lib/summary";
import type { DailyRow } from "@/lib/meta-series";
import { must } from "@/lib/must";

/** archetype_daily for one game and format, since inclusive (null: all time), optional tiers. Paged. */
async function dailyRows(game: string, format: string, since: string | null, tiers: string[] | null): Promise<DailyRow[]> {
  const db = supabasePublic();
  const out: DailyRow[] = [];
  for (let off = 0; off < 50000; off += 1000) {
    let q = db.from("archetype_daily").select("day, archetype_id, results, top8s").eq("game_id", game).eq("format", format);
    if (since) q = q.gte("day", since);
    if (tiers?.length) q = q.in("tier", tiers);
    const { data, error } = await q.order("day").order("archetype_id").order("tier").range(off, off + 999);
    if (error) throw new Error(`archetype_daily: ${error.code ?? ""} ${error.message}`);
    out.push(...((data ?? []) as DailyRow[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export const cachedDailyRows = unstable_cache(dailyRows, ["archetype-daily-rows"], { revalidate: 3600 });

export type ChangeCard = { id: string; name: string; img: string | null };
export type FormatChange = {
  id: string; kind: "ban" | "unban" | "suspend" | "release" | "rotation"; format: string | null;
  title: string; announced_on: string | null; effective_on: string; url: string | null; cards: ChangeCard[];
};

/**
 * Format changes for a game between two dates, for one format plus the ones that apply to every
 * format. Until the format_changes migration is applied, FaB falls back to booster set releases from
 * the sets table (the same rule the seed uses).
 */
async function formatChanges(game: string, format: string | null, since: string, until: string): Promise<FormatChange[]> {
  const db = supabasePublic();
  let q = db.from("format_changes").select("id, kind, format, title, announced_on, effective_on, url, cards")
    .eq("game_id", game).is("deleted_at", null).gte("effective_on", since).lte("effective_on", until);
  if (format) q = q.or(`format.is.null,format.eq.${format}`);
  const { data, error } = await q.order("effective_on").limit(60);
  let rows: (Omit<FormatChange, "cards"> & { cards: string[] })[];
  if (error) {
    if (!isMissing(error)) throw new Error(`format_changes: ${error.code ?? ""} ${error.message}`);
    if (game !== "fab") return [];
    const { data: sets, error: e2 } = await db.from("sets").select("id, name, released_on, url")
      .eq("game_id", game).gte("released_on", since).lte("released_on", until).gte("card_count", 190)
      .not("name", "ilike", "History Pack%").order("released_on");
    if (e2) throw new Error(`sets: ${e2.message}`);
    rows = (sets ?? []).map((s) => ({ id: `set-${s.id}`, kind: "release" as const, format: null, title: s.name, announced_on: null, effective_on: s.released_on!, url: s.url, cards: [] }));
  } else rows = (data ?? []) as typeof rows;

  const ids = [...new Set(rows.flatMap((r) => r.cards ?? []))].slice(0, 200);
  const { data: cards } = ids.length ? await must(db.from("cards").select("id, name, printings").eq("game_id", game).in("id", ids), "format change cards") : { data: [] };
  const byId = new Map((cards ?? []).map((c: any) => [c.id, { id: c.id, name: c.name, img: cardImage(c.printings) }]));
  return rows.map((r) => ({ ...r, cards: (r.cards ?? []).map((id) => byId.get(id) ?? { id, name: id, img: null }) }));
}

export const cachedFormatChanges = unstable_cache(formatChanges, ["format-changes"], { revalidate: 3600 });
