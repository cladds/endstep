import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";
import { cardHref } from "@/lib/cards";
import { fmtDate } from "@/lib/format";
import { must } from "@/lib/must";

export const revalidate = 86400;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];
type Params = Promise<{ game: string; id: string }>;

async function load(game: string, id: string) {
  const supabase = supabasePublic();
  const { data: set } = await must(supabase.from("sets").select("*").eq("game_id", game).eq("id", decodeURIComponent(id)).maybeSingle(), "set");
  return { supabase, set };
}

export async function generateMetadata({ params }: { params: Params }) {
  const { game, id } = await params;
  const { set } = await load(game, id);
  if (!set) return { title: "Set" };
  return { title: `${set.name} card list`, description: `Full ${set.name} card list${set.released_on ? `, released ${fmtDate(set.released_on)}` : ""}, with card pages and prices.`, alternates: { canonical: `/${game}/sets/${encodeURIComponent(set.id)}` } };
}

export default async function SetPage({ params }: { params: Params }) {
  const { game, id } = await params;
  const { supabase, set } = await load(game, id);
  if (!set) notFound();
  const out: any[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await must(supabase.from("cards").select("id, name, pitch, printings").eq("game_id", game).filter("printings", "cs", JSON.stringify([{ set_id: set.id }])).range(off, off + 999), "set cards");
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  // one tile per card, using this set's printing, in collector number order
  const tiles = out.map((c) => {
    const p = (c.printings as any[]).filter((x) => x.set_id === set.id).sort((a, b) => String(a.id).localeCompare(String(b.id), undefined, { numeric: true }))[0];
    return { c, p, key: String(p?.number ?? p?.id ?? "") };
  }).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }));

  return (
    <>
      <p className="kicker">{[set.series, set.released_on && `Released ${fmtDate(set.released_on)}`].filter(Boolean).join(" · ")}</p>
      <h1>{set.name}</h1>
      <p className="meta">
        {tiles.length} cards. {set.url && <a href={set.url} target="_blank" rel="noopener">Official gallery</a>}{" "}
        <Link href={`/${game}/sets`}>All sets</Link>
      </p>
      <ul className="card-grid">
        {tiles.map(({ c, p }) => (
          <li key={c.id}>
            <Link href={cardHref(game, c)}>
              {p?.image_url ? <img src={p.image_url} alt={c.name} loading="lazy" /> : <span className="card-missing">{c.name}</span>}
            </Link>
            <span className="card-cap">{p?.number ?? p?.id} · {c.name}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
