import Link from "next/link";
import { gameConfig, cap } from "@/lib/games";
import { supabasePublic } from "@/lib/supabase/public";
import { placementLabel } from "@/lib/types";
import { cardImage } from "@/lib/cards";
import { flag } from "@/lib/country";

// reads searchParams so it renders per request; next.config.ts gives it CDN cache headers
export const dynamic = "force-dynamic";
export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  return { title: `${c.name} decklists`, description: `Winning and top 8 decklists from ${c.name} events, with buy links.` };
}

const PER_PAGE = 48;
type Search = { hero?: string; format?: string; top?: string; q?: string; page?: string };

export default async function Decks({ params, searchParams }: { params: Promise<{ game: string }>; searchParams: Promise<Search> }) {
  const { game } = await params;
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const q = sp.q?.trim() ?? "";
  const supabase = supabasePublic();

  const [{ data: heroes }, { data: formats }] = await Promise.all([
    supabase.from("archetypes").select("id, slug, name").eq("game_id", game).is("deleted_at", null).order("name"),
    supabase.from("formats").select("id, label").eq("game_id", game).order("label"),
  ]);
  const hero = heroes?.find((h) => h.slug === sp.hero);
  const format = formats?.find((f) => f.id === sp.format)?.id;
  const winsOnly = sp.top === "1";

  let query = supabase.from("results")
    .select("id, placement, placement_label, players!inner(slug, name, country), archetypes(slug, name, cards(printings)), events!inner(slug, name, start_date, game_id, format, deleted_at, formats(label))", { count: "exact" })
    .not("deck", "is", null).is("deleted_at", null)
    .eq("events.game_id", game).is("events.deleted_at", null);
  if (hero) query = query.eq("archetype_id", hero.id);
  if (format) query = query.eq("events.format", format);
  if (winsOnly) query = query.eq("placement", 1);
  if (q) query = query.ilike("players.name", `%${q}%`);
  const { data, count } = await query
    .order("events(start_date)", { ascending: false })
    .order("placement", { ascending: true, nullsFirst: false })
    .range((page - 1) * PER_PAGE, page * PER_PAGE - 1);

  // public vote totals for the decks on this page
  const ids = (data ?? []).map((r: any) => r.id);
  const { data: rx } = ids.length ? await supabase.from("deck_reactions").select("result_id, ups, downs, fun, toxic, budget, spicy, beginner").in("result_id", ids) : { data: [] };
  const votes = new Map((rx ?? []).map((v: any) => [v.result_id, v]));
  const TAG: [string, string][] = [["fun", "Fun"], ["toxic", "Toxic"], ["budget", "Budget"], ["spicy", "Spicy"], ["beginner", "Beginner friendly"]];
  const summary = (v: any) => {
    if (!v) return null;
    const n = v.ups + v.downs;
    const tag = TAG.filter(([k]) => v[k] >= 3 && v[k] / Math.max(n, 1) > 0.5).map(([, l]) => l)[0];
    return [n ? `👍 ${Math.round((100 * v.ups) / n)}% of ${n}` : null, tag].filter(Boolean).join(" · ") || null;
  };

  const pages = Math.max(1, Math.ceil((count ?? 0) / PER_PAGE));
  const href = (over: Partial<Search>) => {
    const u = new URLSearchParams(Object.entries({ hero: sp.hero, format, top: sp.top, q, ...over }).filter(([, v]) => v) as [string, string][]);
    return `/${game}/decks${u.size ? `?${u}` : ""}`;
  };

  return (
    <>
      <h1>Decklists</h1>
      {(count ?? 0) > 0 && <p className="meta">{(count ?? 0).toLocaleString()} decklists from sanctioned events. Every list links to the cards on TCGplayer.</p>}

      <form className="filters" action={`/${game}/decks`}>
        <input name="q" defaultValue={q} placeholder="Search player" />
        <select name="hero" defaultValue={hero?.slug ?? ""}>
          <option value="">All {gameConfig(game).units}</option>
          {heroes?.map((h) => <option key={h.id} value={h.slug}>{h.name}</option>)}
        </select>
        <select name="format" defaultValue={format ?? ""}>
          <option value="">All formats</option>
          {formats?.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}
        </select>
        <label className="meta"><input type="checkbox" name="top" value="1" defaultChecked={winsOnly} /> Winners only</label>
        <button type="submit">Filter</button>
      </form>

      <div className="deck-grid">
        {(data ?? []).map((r: any) => {
          const img = cardImage(r.archetypes?.cards?.printings);
          return (
            <Link key={r.id} href={`/${game}/decks/${r.id}`} className="deck-card">
              {img ? <img src={img} alt="" loading="lazy" /> : <span className="deck-art-empty" aria-hidden />}
              <span className="deck-card-body">
                <span className={`place${r.placement === 1 ? " champion" : ""}`}>{placementLabel(r.placement, r.placement_label)}</span>
                <strong>{r.archetypes?.name ?? `Unknown ${gameConfig(game).unit}`}</strong>
                <span>{flag(r.players?.country)} {r.players?.name}</span>
                <span className="meta">{r.events?.name}</span>
                <span className="meta">{r.events?.start_date}{r.events?.formats?.label ? ` · ${r.events.formats.label}` : ""}</span>
                {summary(votes.get(r.id)) && <span className="deck-votes">{summary(votes.get(r.id))}</span>}
              </span>
            </Link>
          );
        })}
      </div>
      {!data?.length && (count === 0 && !hero && !format && !winsOnly && !q
        ? <p className="meta">We don't hold {gameConfig(game).name} decklists yet. Each result on an event page links to the player's list where one was published.</p>
        : <p className="meta">No decklists match these filters.</p>)}

      {pages > 1 && (
        <nav className="pager">
          {page > 1 && <Link href={href({ page: String(page - 1) })}>Previous</Link>}
          <span className="meta">Page {page} of {pages}</span>
          {page < pages && <Link href={href({ page: String(page + 1) })}>Next</Link>}
        </nav>
      )}
    </>
  );
}
