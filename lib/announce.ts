// "X won Y" posts for finished events: the Discord embed the results-announce job sends, the short
// X/Bluesky post and longer Reddit/Discord post on /[game]/events/[slug]/share, and the lead sentence
// on the event page. Pure data in, text out, plus one loader that reads public tables.
import type { SupabaseClient } from "@supabase/supabase-js";
import { gameConfig } from "@/lib/games";
import { eventFacts, type Fact } from "@/lib/facts";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki";

export type PostRow = { placement: number; place: string; player: string; deck: string | null };
export type PostEvent = {
  id: string;
  game: string;
  gameName: string;
  slug: string;
  name: string;
  tier: string;
  tierLabel: string;
  date: string | null;
  /** players in the event, from the event row or counted results */
  field: number | null;
  top: PostRow[];
  facts: string[];
  url: string;
  image: string;
};

const ORD = ["th", "st", "nd", "rd"];
const place = (p: number) => { const v = p % 100; return p + (ORD[(v - 20) % 10] || ORD[v] || ORD[0]); };
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const num = (n: number) => n.toLocaleString("en-US");
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

/** "Kayo, Armed and Dangerous" -> "Kayo" for FaB heroes; other games' deck names stay whole. */
export const deckName = (game: string, name: string | null | undefined) => (name ? (game === "fab" ? name.split(",")[0].trim() : name) : null);

// Facts worth putting in a results post, best first. Field and path facts read better on the page.
const POST_FACTS = ["rating-upset", "first-country-win", "round-one-comeback", "undefeated-swiss", "winner-nth-major", "new-hero-win", "hero-first-major", "hero-top8-lockout"];

/** One or two facts from eventFacts() for a post: highest weight first, ties by the list above. */
export function pickPostFacts(facts: Fact[], n = 2): string[] {
  return facts
    .filter((f) => POST_FACTS.includes(f.kind))
    // "2nd major win" is only news when it's the first or a big number
    .filter((f) => f.kind !== "winner-nth-major" || /first major|(\d{2,}|[3-9])(st|nd|rd|th) major/.test(f.text))
    .sort((a, b) => b.weight - a.weight || POST_FACTS.indexOf(a.kind) - POST_FACTS.indexOf(b.kind))
    .slice(0, n)
    .map((f) => f.text);
}

type EvRow = { id: string; game_id: string; slug: string; name: string; tier: string; start_date: string | null; end_date: string | null; player_count: number | null; tiers?: { label: string } | null };

/** Everything a post needs for one event, or null when there's no winner yet. Reads public tables only. */
export async function loadPostEvent(db: SupabaseClient, eventId: string, withFacts = true): Promise<PostEvent | null> {
  const { data: e } = await db.from("events").select("id, game_id, slug, name, tier, start_date, end_date, player_count, tiers(label)").eq("id", eventId).is("deleted_at", null).maybeSingle();
  if (!e) return null;
  const E = e as unknown as EvRow;
  const [{ data: rows }, { count }] = await Promise.all([
    db.from("results").select("placement, placement_label, players(name), archetypes(name)").eq("event_id", eventId).is("deleted_at", null)
      .not("placement", "is", null).lte("placement", 8).order("placement").limit(8),
    db.from("results").select("id", { count: "exact", head: true }).eq("event_id", eventId).is("deleted_at", null),
  ]);
  const top = ((rows ?? []) as any[]).filter((r) => r.players?.name).map((r) => ({
    placement: r.placement as number,
    place: (r.placement_label as string | null) ?? place(r.placement),
    player: r.players.name as string,
    deck: deckName(E.game_id, r.archetypes?.name),
  }));
  if (!top.some((r) => r.placement === 1)) return null;
  // a full standings import counts the field; a top 8 alone doesn't
  const field = E.player_count ?? ((count ?? 0) > 8 ? count : null);
  let facts: string[] = [];
  if (withFacts) {
    try { facts = pickPostFacts(await eventFacts(db, eventId)); } catch { facts = []; }
  }
  const path = `/${E.game_id}/events/${E.slug}`;
  return {
    id: E.id, game: E.game_id, gameName: gameConfig(E.game_id).name, slug: E.slug, name: E.name, tier: E.tier,
    tierLabel: E.tiers?.label ?? E.tier, date: E.end_date ?? E.start_date, field, top, facts,
    url: `${SITE}${path}`, image: `${SITE}${path}/top8.png`,
  };
}

// ---------- text ----------

/** "Jacob Clements won Calling: San Diego 2026 with Kayo, beating 163 players." */
export function leadSentence(d: Pick<PostEvent, "name" | "field" | "top">): string | null {
  const w = d.top.find((r) => r.placement === 1);
  if (!w) return null;
  const beat = d.field && d.field > 1 ? `, beating ${num(d.field - 1)} ${d.field === 2 ? "player" : "players"}` : "";
  return `${w.player} won ${d.name}${w.deck ? ` with ${w.deck}` : ""}${beat}.`;
}

/** "Kayo x3, Cindra x2, Fai, Dash" for the top 8, most played first. */
export function top8Split(d: Pick<PostEvent, "top">): string | null {
  const decks = d.top.map((r) => r.deck).filter((x): x is string => !!x);
  if (decks.length < 8) return null;
  const n = new Map<string, number>();
  for (const k of decks) n.set(k, (n.get(k) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k, v]) => (v > 1 ? `${k} x${v}` : k)).join(", ");
}

/** X / Bluesky: at most `max` characters, link last. Adds the top 8 split and facts while they fit. */
export function shortPost(d: PostEvent, max = 280): string {
  const lead = leadSentence(d) ?? `${d.name} results are up.`;
  const tail = `\n\n${d.url}`;
  const room = max - tail.length;
  const parts = [cut(lead, room)];
  const split = top8Split(d);
  const extra = [split ? `Top 8: ${split}` : null, ...d.facts].filter((x): x is string => !!x);
  for (const x of extra) if ([...parts, x].join("\n\n").length <= room) parts.push(x);
  return parts.join("\n\n") + tail;
}

/** Reddit / Discord: the full top 8, up to two facts and the link. Markdown-safe plain text. */
export function longPost(d: PostEvent): string {
  const lines = [leadSentence(d) ?? `${d.name} results are up.`, ""];
  if (d.top.length) {
    lines.push("Top 8:");
    for (const r of d.top) lines.push(`${r.place} ${r.player}${r.deck ? ` (${r.deck})` : ""}`);
    lines.push("");
  }
  for (const f of d.facts) lines.push(f);
  if (d.facts.length) lines.push("");
  lines.push(`Standings and decklists: ${d.url}`);
  return lines.join("\n");
}

// ---------- Discord ----------

// https://discord.com/developers/docs/resources/message#embed-object-embed-limits
const LIMIT = { title: 256, description: 4096, fieldName: 256, fieldValue: 1024, footer: 2048, total: 6000 };
const RED = 0xe5262e;
// names come from the wiki; keep them from turning into markdown or pings
const esc = (s: string) => s.replace(/([\\*_~`|\[\]])/g, "\\$1").replace(/@(everyone|here)/g, "@\u200b$1");

export type DiscordPayload = {
  allowed_mentions: { parse: string[] };
  embeds: {
    title: string; url: string; color: number; description: string;
    fields: { name: string; value: string; inline?: boolean }[];
    image: { url: string }; footer: { text: string };
  }[];
};

export function discordPayload(d: PostEvent): DiscordPayload {
  const desc = [leadSentence(d) ?? `${d.name} results are up.`, ...d.facts].map(esc).join("\n\n");
  const top = d.top.map((r) => `\`${r.place.padEnd(4)}\` ${r.placement === 1 ? "**" : ""}${esc(r.player)}${r.placement === 1 ? "**" : ""}${r.deck ? ` · ${esc(r.deck)}` : ""}`).join("\n");
  // winner, deck and field size are in the lead sentence; the top 8 gets its own field
  const fields = top ? [{ name: "Top 8", value: cut(top, LIMIT.fieldValue) }] : [];
  const embed = {
    title: cut(d.name, LIMIT.title),
    url: d.url,
    color: RED,
    description: cut(desc, 1500),
    fields,
    image: { url: d.image },
    footer: { text: cut([d.gameName, d.tierLabel, d.date ? day(d.date) : null].filter(Boolean).join(" · "), 200) },
  };
  return { allowed_mentions: { parse: [] }, embeds: [embed] };
}

/** Characters Discord counts towards the 6000 per-message embed total. */
export function embedSize(p: DiscordPayload): number {
  return p.embeds.reduce((n, e) => n + e.title.length + e.description.length + e.footer.text.length + e.fields.reduce((m, f) => m + f.name.length + f.value.length, 0), 0);
}
export const EMBED_LIMIT = LIMIT.total;
