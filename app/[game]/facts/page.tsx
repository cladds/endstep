import Link from "next/link";
import { notFound } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";
import { gameConfig } from "@/lib/games";
import { JsonLd, crumbs } from "@/lib/seo";
import { pickDaily, type Fact } from "@/lib/facts";
import { CATEGORY_ORDER, cachedGameFacts } from "@/lib/facts-cache";
import "./facts.css";

export const revalidate = 3600;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { game } = await params;
  const c = gameConfig(game);
  return {
    title: `${c.name} facts`,
    description: `${c.name} records and oddities worked out from tournament results on Endstep: most wins, longest streaks, biggest fields and lopsided matchups, each linked to the results behind it.`,
    alternates: { canonical: `/${game}/facts` },
  };
}

export default async function Facts({ params }: { params: Params }) {
  const { game } = await params;
  const { data: g } = await supabasePublic().from("games").select("id").eq("id", game).maybeSingle();
  if (!g) notFound();
  const c = gameConfig(game);
  // a slow database shows an empty page for this hour rather than an error
  const facts = await cachedGameFacts(game).catch((e) => { console.error(`facts page ${game}: ${e.message}`); return []; });
  const today = pickDaily(facts, 1, `game:${game}`)[0];

  const groups = new Map<string, Fact[]>();
  for (const f of facts) groups.set(f.category, [...(groups.get(f.category) ?? []), f]);
  const order = [...groups.keys()].sort((a, b) => (CATEGORY_ORDER.indexOf(a) + 1 || 99) - (CATEGORY_ORDER.indexOf(b) + 1 || 99));

  return (
    <>
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Facts", `/${game}/facts`]])} />
      <p className="kicker">{c.name}</p>
      <h1>Facts</h1>
      <p className="meta">Updated every hour from the results on Endstep. A missing event can change a fact: <Link href="/about">help fill the gaps</Link>.</p>

      {today && (
        <div className="dyk">
          <div className="dyk-head"><span className="label">Fact of the day</span><a className="meta" href={`/${game}/facts/${today.key}/card.png`}>Share image</a></div>
          <ul className="dyk-list"><li><Link href={today.href}>{today.text}</Link></li></ul>
        </div>
      )}

      {facts.length === 0 && <p>Not enough results yet to say anything interesting.</p>}
      {order.map((cat) => (
        <section key={cat} className="facts-group">
          <h2>{cat}</h2>
          <ul className="facts-list">
            {groups.get(cat)!.map((f) => (
              <li key={f.key}>
                <Link className="fact-text" href={f.href}>{f.text}</Link>
                <a className="meta fact-share" href={`/${game}/facts/${f.key}/card.png`}>Image</a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
