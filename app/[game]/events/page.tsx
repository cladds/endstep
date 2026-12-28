import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";

import { JsonLd, crumbs } from "@/lib/seo";
import { gameConfig } from "@/lib/games";
import { fmtDate, fmtDay, fmtNum } from "@/lib/format";
import Flag from "@/components/Flag";
import { must } from "@/lib/must";

// reads searchParams so it renders per request; next.config.ts gives it CDN cache headers
export const dynamic = "force-dynamic";
const PER = 100;
type Search = { tier?: string; year?: string; page?: string };

export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const name = game === "fab" ? "Flesh and Blood" : game === "ptcg" ? "Pokémon TCG" : game;
  return {
    title: `${name} tournament results and calendar`,
    description: `Upcoming ${name} events with registration links, and past events with standings, top 8s and decklists.`,
    alternates: { canonical: `/${game}/events` },
  };
}

const days = (d: string) => Math.round((new Date(d).getTime() - new Date(new Date().toISOString().slice(0, 10)).getTime()) / 864e5);

export default async function Events({ params, searchParams }: { params: Promise<{ game: string }>; searchParams: Promise<Search> }) {
  const { game } = await params;
  const sp = await searchParams;
  const supabase = supabasePublic();
  const today = new Date().toISOString().slice(0, 10);
  const page = Math.max(1, Number(sp.page) || 1);

  const [{ data: g }, { data: tiers }, { data: upcoming }] = await Promise.all([
    must(supabase.from("games").select("id").eq("id", game).maybeSingle(), "game"),
    must(supabase.from("tiers").select("id, label, sort").eq("game_id", game).order("sort"), "tiers"),
    must(supabase.from("events").select("slug, name, start_date, city, country, info_url, tiers(label), formats(label)")
      .eq("game_id", game).is("deleted_at", null).gt("start_date", today).order("start_date").limit(60), "upcoming events"),
  ]);
  if (!g) notFound();

  let q = supabase.from("events")
    .select("slug, name, tier, start_date, country, player_count, tiers(label), formats(label)", { count: "exact" })
    .eq("game_id", game).is("deleted_at", null).lte("start_date", today);
  if (sp.tier) q = q.eq("tier", sp.tier);
  if (sp.year && /^\d{4}$/.test(sp.year)) q = q.gte("start_date", `${sp.year}-01-01`).lte("start_date", `${sp.year}-12-31`);
  const { data, count } = await must(q.order("start_date", { ascending: false, nullsFirst: false }).range((page - 1) * PER, page * PER - 1), "events");

  const thisYear = new Date().getFullYear();
  const years = Array.from({ length: thisYear - 2016 }, (_, i) => String(thisYear - i));
  const href = (over: Partial<Search>) =>
    `/${game}/events?${new URLSearchParams(Object.entries({ tier: sp.tier, year: sp.year, ...over }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <>
      <JsonLd data={crumbs([[gameConfig(game).name, `/${game}`], ["Events", `/${game}/events`]])} />
      <h1>Events</h1>

      {upcoming && upcoming.length > 0 && (
        <section>
          <h2>Upcoming</h2>
          <p className="meta"><a href={`/${game}/events.ics`}>Subscribe to this calendar</a> · <Link href={`/events?game=${game}`}>Filter by country</Link></p>
          <ul className="upcoming">
            {upcoming.map((e: any) => {
              const n = days(e.start_date);
              return (
                <li key={e.slug}>
                  <span className="when"><strong>{fmtDay(e.start_date)}</strong><span className="meta">{n <= 1 ? "Tomorrow" : `in ${n} days`}</span></span>
                  <span className="what">
                    <Link href={`/${game}/events/${e.slug}`}>{e.name}</Link>
                    <span className="meta"><Flag code={e.country} /> {[e.tiers?.label, e.formats?.label].filter(Boolean).join(" · ")}</span>
                  </span>
                  {e.info_url && <a href={e.info_url} target="_blank" rel="noopener" className="meta">Event info &rarr;</a>}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <h2>Results</h2>
      <div className="filters">
        <span>Tier</span>
        <div className="chips">
          <Link href={href({ tier: undefined, page: undefined })} className={!sp.tier ? "chip on" : "chip"}>All</Link>
          {tiers?.map((t) => <Link key={t.id} href={href({ tier: t.id, page: undefined })} className={sp.tier === t.id ? "chip on" : "chip"}>{t.label}</Link>)}
        </div>
        <span>Year</span>
        <div className="chips">
          <Link href={href({ year: undefined, page: undefined })} className={!sp.year ? "chip on" : "chip"}>All</Link>
          {years.map((y) => <Link key={y} href={href({ year: y, page: undefined })} className={sp.year === y ? "chip on" : "chip"}>{y}</Link>)}
        </div>
      </div>
      <p><Link href="/edit/event/new">Add event</Link></p>
      <div className="table-wrap">
        <table>
          <thead><tr><th>Date</th><th>Event</th><th>Tier</th><th>Format</th><th className="num">Players</th></tr></thead>
          <tbody>
            {data?.map((e: any) => (
              <tr key={e.slug}>
                <td className="meta">{fmtDate(e.start_date)}</td>
                <td><Flag code={e.country} /> <Link href={`/${game}/events/${e.slug}`}>{e.name}</Link></td>
                <td>{e.tiers?.label ?? e.tier}</td>
                <td>{e.formats?.label ?? ""}</td>
                <td className="num">{fmtNum(e.player_count)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!data?.length && <p className="meta">No events match.</p>}
      {(count ?? 0) > PER && (
        <p className="pager">
          {page > 1 && <Link href={href({ page: String(page - 1) })}>&larr; Newer</Link>}
          <span className="meta">Page {page} of {Math.ceil((count ?? 0) / PER)}</span>
          {page * PER < (count ?? 0) && <Link href={href({ page: String(page + 1) })}>Older &rarr;</Link>}
        </p>
      )}
    </>
  );
}
