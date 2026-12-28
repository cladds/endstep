import Link from "@/components/Link";
import { supabasePublic } from "@/lib/supabase/public";

import { gameConfig, cap } from "@/lib/games";
import { JsonLd, crumbs } from "@/lib/seo";
import { fmtDate } from "@/lib/format";
import Flag from "@/components/Flag";
import HeroFace from "@/components/HeroFace";
import { seasonYears } from "@/lib/season-data";
import { safe } from "@/lib/summary";
import { must } from "@/lib/must";

export const revalidate = 86400; // 1 day; edits purge straight away (lib/purge.ts)
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];
export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  return { title: `${c.name} champions`, description: `${c.name} ${c.champions.map((s) => s.label.replace(/ champions?$/i, "")).join(", ")} champions and the ${c.unit} each one won with.` };
}

export default async function Champions({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  const SECTIONS = c.champions;
  const years = await safe(() => seasonYears(game), [] as number[], "season years");
  const supabase = supabasePublic();
  const out: any[] = [];
  // events first, then each one's top two (results_event_placement), rather than every result joined to its event
  for (let off = 0; ; off += 1000) {
    const { data } = await must(supabase.from("events")
      .select("id, slug, name, start_date, tier, game_id, formats(label), results!inner(id, placement, has_deck:deck->0, players(slug, name, country), archetypes(slug, name, cards(printings)))")
      .eq("game_id", game).is("deleted_at", null).in("tier", SECTIONS.map((s) => s.tier))
      .in("results.placement", [1, 2]).is("results.deleted_at", null)
      .order("start_date", { ascending: false }).order("id").range(off, off + 999), "champions");
    for (const { results, ...events } of (data ?? []) as any[]) for (const r of results ?? []) out.push({ ...r, events });
    if (!data || data.length < 1000) break;
  }
  const byEvent = new Map<string, { event: any; winner?: any; runnerUp?: any }>();
  for (const r of out) {
    const e = byEvent.get(r.events.id) ?? { event: r.events };
    if (r.placement === 1 && !e.winner) e.winner = r;
    if (r.placement === 2 && !e.runnerUp) e.runnerUp = r;
    byEvent.set(r.events.id, e);
  }
  const rows = [...byEvent.values()].filter((e) => e.winner && !/\(/.test(e.event.name))
    .sort((a, b) => (b.event.start_date ?? "").localeCompare(a.event.start_date ?? ""));

  const person = (r: any) => r ? <><Flag code={r.players?.country} /> <Link href={`/players/${r.players?.slug}`}>{r.players?.name}</Link></> : <span className="meta">-</span>;

  return (
    <>
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Champions", `/${game}/champions`]])} />
      <h1>Roll of honour</h1>
      <p className="meta">Missing a champion? <Link href="/edit/result/new">Add the result</Link>.</p>
      {years.length > 0 && <p className="meta">By season: {years.map((y, i) => <span key={y}>{i > 0 && " · "}<Link href={`/${game}/${y}`}>{y}</Link></span>)}</p>}
      <nav className="chips">{SECTIONS.map((s) => <a key={s.tier} href={`#${s.tier}`} className="chip">{s.label}</a>)}</nav>
      {SECTIONS.map((s) => {
        const list = rows.filter((e) => e.event.tier === s.tier);
        return (
          <section key={s.tier} id={s.tier}>
            <h2>{s.label} <span className="meta">({list.length})</span> <Link href={`/${game}/series/${s.tier}`} className="meta">All editions</Link></h2>
            {list.length ? (
              <div className="table-wrap">
                <table>
                  <thead><tr><th>Date</th><th>Event</th><th>Champion</th><th>{cap(c.unit)}</th><th>Runner-up</th><th>Deck</th></tr></thead>
                  <tbody>
                    {list.map(({ event, winner, runnerUp }) => (
                      <tr key={event.id} className={s.tier === "world_championship" ? "row-win" : undefined}>
                        <td className="meta">{fmtDate(event.start_date)}</td>
                        <td><Link href={`/${game}/events/${event.slug}`}>{event.name}</Link></td>
                        <td><strong>{person(winner)}</strong></td>
                        <td>{winner.archetypes && <Link href={`/${game}/archetypes/${winner.archetypes.slug}`} className="hero-chip"><HeroFace hero={winner.archetypes} size={24} /><span>{winner.archetypes.name}</span></Link>}</td>
                        <td>{person(runnerUp)}</td>
                        <td>{winner.has_deck && <Link href={`/${game}/decks/${winner.id}`}>Decklist</Link>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="meta">None on record yet.</p>}
          </section>
        );
      })}
    </>
  );
}
