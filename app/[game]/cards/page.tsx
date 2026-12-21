import Link from "next/link";
import { notFound } from "next/navigation";
import { unstable_cache } from "next/cache";
import { supabasePublic } from "@/lib/supabase/public";
import { cardImage, cardHref } from "@/lib/cards";
import { fmtNum } from "@/lib/format";

// reads searchParams so it renders per request; next.config.ts gives it CDN cache headers
export const dynamic = "force-dynamic";
const PER = 60;
type Search = { q?: string; set?: string; page?: string };

// most played cards over the game's decklists: the same for every visitor, so cached per game and day
const topCards = unstable_cache(async (game: string, since: string) => {
  const supabase = supabasePublic();
  const { data: usage, error } = await supabase.rpc("top_cards", { g: game, since, fmt: null, n: 36 });
  if (error) throw new Error(`top_cards: ${error.message}`);
  const ids = (usage ?? []).map((u: any) => u.card_id);
  const { data } = ids.length ? await supabase.from("cards").select("id, name, pitch, printings").eq("game_id", game).in("id", ids) : { data: [] };
  const byId = new Map((data ?? []).map((c: any) => [c.id, c]));
  return (usage ?? []).map((u: any) => ({ ...byId.get(u.card_id), share: u.share, avg: u.avg_qty })).filter((c: any) => c.id) as any[];
}, ["top-cards"], { revalidate: 3600 });

export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const name = game === "fab" ? "Flesh and Blood" : game === "ptcg" ? "Pokémon TCG" : game;
  return { title: `${name} cards`, description: `${name} card search: text, legality, printings, prices and how often each card shows up in tournament decklists.`, alternates: { canonical: `/${game}/cards` } };
}

function Grid({ game, cards, note }: { game: string; cards: any[]; note?: (c: any) => string | null }) {
  return (
    <ul className="card-grid">
      {cards.map((c) => (
        <li key={c.id}>
          <Link href={cardHref(game, c)}>
            {cardImage(c.printings) ? <img src={cardImage(c.printings)!} alt={c.name} loading="lazy" /> : <span className="card-missing">{c.name}</span>}
          </Link>
          <span className="card-cap">{c.name}{note?.(c) ? <> · {note(c)}</> : null}</span>
        </li>
      ))}
    </ul>
  );
}

export default async function Cards({ params, searchParams }: { params: Promise<{ game: string }>; searchParams: Promise<Search> }) {
  const { game } = await params;
  const sp = await searchParams;
  const supabase = supabasePublic();
  const { data: g } = await supabase.from("games").select("id, name").eq("id", game).maybeSingle();
  if (!g) notFound();
  const q = (sp.q ?? "").trim().slice(0, 80).replace(/[%_,()]/g, "");
  const set = (sp.set ?? "").trim().slice(0, 20);
  const page = Math.max(1, Number(sp.page) || 1);
  const { data: sets } = await supabase.from("sets").select("id, name, released_on").eq("game_id", game).order("released_on", { ascending: false, nullsFirst: false }).limit(400);
  const filtering = q.length >= 2 || !!set;

  let list: any[] = [], total = 0, top: any[] = [];
  if (filtering) {
    let qy = supabase.from("cards").select("id, name, pitch, printings", { count: "exact" }).eq("game_id", game);
    if (q.length >= 2) qy = qy.ilike("name", `%${q}%`);
    if (set) qy = qy.filter("printings", "cs", JSON.stringify([{ set_id: set }]));
    const { data, count } = await qy.order("name").range((page - 1) * PER, page * PER - 1);
    list = data ?? []; total = count ?? 0;
  } else {
    const since = new Date(Date.now() - 180 * 864e5).toISOString().slice(0, 10);
    top = await topCards(game, since).catch((e) => { console.error("[cards] top cards failed:", e?.message ?? e); return []; });
  }
  const href = (over: Partial<Search>) => `/${game}/cards?${new URLSearchParams(Object.entries({ q, set, ...over }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <>
      <h1>Cards</h1>
      <form className="filters-form">
        <input name="q" defaultValue={q} placeholder="Card name" aria-label="Card name" />
        <select name="set" defaultValue={set} aria-label="Set">
          <option value="">All sets</option>
          {sets?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <button type="submit">Search</button>
        <Link href={`/${game}/sets`} className="meta">All sets &rarr;</Link>
      </form>

      {filtering ? (
        <>
          <p className="meta">{fmtNum(total)} card{total === 1 ? "" : "s"}{q ? ` matching "${q}"` : ""}{set ? ` in ${sets?.find((s) => s.id === set)?.name ?? set}` : ""}.</p>
          <Grid game={game} cards={list} />
          {total > PER && (
            <p className="pager">
              {page > 1 && <Link href={href({ page: String(page - 1) })}>&larr; Previous</Link>}
              <span className="meta">Page {page} of {Math.ceil(total / PER)}</span>
              {page * PER < total && <Link href={href({ page: String(page + 1) })}>Next &rarr;</Link>}
            </p>
          )}
        </>
      ) : top.length ? (
        <>
          <h2>Most played, last 6 months</h2>
          <p className="meta">Share of tournament decklists running each card, from the lists on Endstep.</p>
          <Grid game={game} cards={top} note={(c) => `${Math.round(c.share * 100)}% of decks`} />
        </>
      ) : (
        <p className="meta">Search by name, or <Link href={`/${game}/sets`}>browse by set</Link>.</p>
      )}
    </>
  );
}
