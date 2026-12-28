import Link from "@/components/Link";
import { supabasePublic } from "@/lib/supabase/public";
import HeroFace from "@/components/HeroFace";
import { gameConfig, cap } from "@/lib/games";
import { ColorPips } from "@/components/Mana";
import { formatRank } from "@/lib/mtg";
import { must } from "@/lib/must";

export const revalidate = 3600;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];
export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  return { title: `${c.name} ${c.units}`, description: `${c.name} ${c.units} with their tournament results, top 8s and decklists.` };
}

export default async function Archetypes({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  const supabase = supabasePublic();
  const { data } = await must(supabase
    .from("archetypes")
    // archetypes.format is Magic's (an archetype belongs to one format); only asked for there
    .select(`id, slug, name, attributes, cards(printings)${game === "mtg" ? ", format" : ""}`)
    .eq("game_id", game)
    .is("deleted_at", null)
    .order("name"), "heroes");

  const { data: fmts } = game === "mtg" ? await supabase.from("formats").select("id, label").eq("game_id", game) : { data: [] as { id: string; label: string }[] };

  // community reactions rolled up per hero (needs 5+ tags before a hero is ranked)
  const { data: rx } = await supabase.from("deck_reactions").select("result_id, fun, toxic").limit(5000);
  const ids = (rx ?? []).map((v) => v.result_id);
  const heroOf = new Map<string, string>();
  for (let i = 0; i < ids.length; i += 150) {
    const { data: rs } = await supabase.from("results").select("id, archetype_id").in("id", ids.slice(i, i + 150));
    for (const r of rs ?? []) if (r.archetype_id) heroOf.set(r.id, r.archetype_id);
  }
  const tally = new Map<string, { fun: number; toxic: number }>();
  for (const v of rx ?? []) {
    const h = heroOf.get(v.result_id);
    if (!h) continue;
    const t = tally.get(h) ?? { fun: 0, toxic: 0 };
    t.fun += v.fun; t.toxic += v.toxic; tally.set(h, t);
  }
  const byId = new Map((data ?? []).map((a: any) => [a.id, a]));
  const ranked = (k: "fun" | "toxic") => [...tally].filter(([, t]) => t[k] >= 5).sort((a, b) => b[1][k] - a[1][k]).slice(0, 5)
    .map(([id, t]) => ({ a: byId.get(id), n: t[k] })).filter((x) => x.a);
  const fun = ranked("fun"), toxic = ranked("toxic");

  return (
    <>
      <h1>{cap(c.units)}</h1>
      <p><Link href="/edit/archetype/new">Add {c.unit}</Link></p>
      {(fun.length > 0 || toxic.length > 0) && (
        <div className="search-groups">
          {([["Most fun to play", fun, "Fun"], ["Most toxic to face", toxic, "Toxic"]] as const).filter(([, l]) => l.length).map(([title, list, tag]) => (
            <section key={title} className="panel">
              <h3>{title}</h3>
              <ol>{list.map(({ a, n }: any) => <li key={a.slug}><Link href={`/${game}/archetypes/${a.slug}`} className="hero-chip"><HeroFace hero={a} size={20} /><span>{a.name}</span></Link> <span className="meta">{tag} votes: {n}</span></li>)}</ol>
              <p className="meta">From players tagging decklists. Votes are private.</p>
            </section>
          ))}
        </div>
      )}
      {game === "mtg" ? <ByFormat game={game} list={(data ?? []) as any[]} labels={new Map((fmts ?? []).map((f) => [f.id, f.label]))} /> : (
      <div className="hero-gallery">
        {data?.map((a: any) => (
          <Link key={a.slug} href={`/${game}/archetypes/${a.slug}`} className="hero-card">
            <HeroFace hero={a} size={150} className="hf-tile" />
            <span>{a.name}</span>
            <span className="meta">{[...(a.attributes?.talent ?? []), ...(a.attributes?.class ?? [])].join(" ")}{a.attributes?.is_young ? " · Young" : ""}</span>
          </Link>
        ))}
      </div>
      )}
    </>
  );
}

// Magic: archetypes belong to a format, so one table per format with chips to jump between them
function ByFormat({ game, list, labels }: { game: string; list: any[]; labels: Map<string, string> }) {
  const groups = new Map<string, any[]>();
  for (const a of list) groups.set(a.format ?? "", [...(groups.get(a.format ?? "") ?? []), a]);
  const order = [...groups.keys()].sort((x, y) => formatRank(x) - formatRank(y) || x.localeCompare(y));
  const label = (f: string) => (f ? labels.get(f) ?? f : "Any format");
  return (
    <>
      <p className="chips">{order.map((f) => <a key={f} href={`#${f || "any"}`} className="chip">{label(f)} <span className="meta">{groups.get(f)!.length}</span></a>)}</p>
      {order.map((f) => (
        <section key={f} id={f || "any"} className="fmt-section">
          <h2>{label(f)} {f && <Link href={`/${game}/meta?format=${f}`} className="meta">Meta</Link>}</h2>
          <div className="table-wrap">
            <table className="arch-rows"><tbody>
              {groups.get(f)!.map((a) => (
                <tr key={a.slug}>
                  <td><ColorPips colors={a.attributes?.colors} /><Link href={`/${game}/archetypes/${a.slug}`}>{a.name}</Link></td>
                </tr>
              ))}
            </tbody></table>
          </div>
        </section>
      ))}
      {!order.length && <p className="meta">No archetypes yet.</p>}
    </>
  );
}
