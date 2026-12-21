import Link from "next/link";
import { supabasePublic } from "@/lib/supabase/public";

export const revalidate = 86400;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];
export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  return { title: "Sets", description: "Every set with release date, card list and links.", alternates: { canonical: `/${game}/sets` } };
}

export default async function Sets({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const supabase = supabasePublic();
  const { data: sets } = await supabase.from("sets").select("id, name, series, released_on, card_count, logo_url, symbol_url")
    .eq("game_id", game).order("released_on", { ascending: false, nullsFirst: false });
  const years = new Map<string, any[]>();
  for (const s of sets ?? []) { const y = s.released_on?.slice(0, 4) ?? "Undated"; years.set(y, [...(years.get(y) ?? []), s]); }
  return (
    <>
      <h1>Sets</h1>
      <p className="meta">{sets?.length ?? 0} sets, newest first. <Link href={`/${game}/cards`}>Search cards &rarr;</Link></p>
      {[...years.entries()].map(([y, list]) => (
        <section key={y}>
          <h2>{y}</h2>
          <ul className="set-grid">
            {list.map((s) => (
              <li key={s.id}>
                <Link href={`/${game}/sets/${encodeURIComponent(s.id)}`}>
                  {s.logo_url ? <img src={s.logo_url} alt="" loading="lazy" /> : <span className="set-code">{s.id}</span>}
                  <strong>{s.name}</strong>
                  <span className="meta">{[s.series, s.released_on, s.card_count ? `${s.card_count} cards` : null].filter(Boolean).join(" · ")}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
