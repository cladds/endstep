import Link from "@/components/Link";
import { supabasePublic } from "@/lib/supabase/public";
import { fmtDate } from "@/lib/format";
import { gameConfig } from "@/lib/games";
import { must } from "@/lib/must";

export const revalidate = 86400;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];
export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const name = gameConfig(game).name;
  return { title: `${name} sets`, description: `${name} sets by release date, each with its full card list.`, alternates: { canonical: `/${game}/sets` } };
}

export default async function Sets({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = supabasePublic();
  const { data: sets } = await must(supabase.from("sets").select("id, name, series, released_on, card_count, logo_url, symbol_url")
    .eq("game_id", game).order("released_on", { ascending: false, nullsFirst: false }), "sets");
  const years = new Map<string, any[]>();
  for (const s of sets ?? []) { const y = s.released_on?.slice(0, 4) ?? "Undated"; years.set(y, [...(years.get(y) ?? []), s]); }
  return (
    <>
      <h1>Sets</h1>
      <p className="meta"><Link href={`/${game}/cards`}>Search cards &rarr;</Link></p>
      {[...years.entries()].map(([y, list]) => (
        <section key={y}>
          <h2>{y}</h2>
          <ul className="set-grid">
            {list.map((s) => (
              <li key={s.id}>
                <Link href={`/${game}/sets/${encodeURIComponent(s.id)}`}>
                  {s.logo_url ? <img src={s.logo_url} alt="" loading="lazy" /> : <span className="set-code">{s.id}</span>}
                  <strong>{s.name}</strong>
                  <span className="meta">{[s.series, fmtDate(s.released_on), s.card_count ? `${s.card_count} cards` : null].filter(Boolean).join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
