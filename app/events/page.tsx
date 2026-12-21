import Link from "next/link";
import { supabasePublic } from "@/lib/supabase/public";
import { flag, countryName } from "@/lib/country";
import { GAMES } from "@/lib/games";
import { JsonLd, SITE, ldPlace } from "@/lib/seo";

// reads searchParams so it renders per request; next.config.ts gives it CDN cache headers
export const dynamic = "force-dynamic";
export const metadata = {
  title: "TCG event calendar",
  description: "Upcoming Flesh and Blood and Pokémon TCG tournaments in one calendar: Callings, Pro Tours, Regionals, Internationals and Worlds. Filter by game and country, or subscribe in your calendar app.",
  alternates: { canonical: "/events" },
};

type Search = { game?: string; country?: string };
const webcal = (path: string) => SITE.replace(/^https?:/, "webcal:") + path;
const days = (d: string) => Math.round((new Date(d).getTime() - new Date(new Date().toISOString().slice(0, 10)).getTime()) / 864e5);
const monthOf = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

export default async function Calendar({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const game = sp.game && GAMES[sp.game] ? sp.game : undefined;
  const country = sp.country && /^[A-Z]{2}$/.test(sp.country) ? sp.country : undefined;
  const supabase = supabasePublic();
  const today = new Date().toISOString().slice(0, 10);

  let q = supabase.from("events")
    .select("game_id, slug, name, start_date, end_date, city, country, info_url, tiers(label, sort), formats(label)")
    .is("deleted_at", null).gte("start_date", today).order("start_date").limit(400);
  if (game) q = q.eq("game_id", game);
  const { data } = await q;
  const all = data ?? [];
  const countries = [...new Set(all.map((e: any) => e.country).filter(Boolean))].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  const events = country ? all.filter((e: any) => e.country === country) : all;

  const months = new Map<string, any[]>();
  for (const e of events) {
    const m = monthOf(e.start_date);
    months.set(m, [...(months.get(m) ?? []), e]);
  }
  const href = (over: Partial<Search>) =>
    `/events?${new URLSearchParams(Object.entries({ game, country, ...over }).filter(([, v]) => v) as [string, string][])}`;
  const feed = game ? `/${game}/events.ics` : "/events.ics";

  return (
    <>
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "ItemList", name: "Upcoming TCG events", url: `${SITE}/events`, numberOfItems: events.length,
        itemListElement: events.slice(0, 100).map((e: any, i: number) => ({
          "@type": "ListItem", position: i + 1,
          item: {
            "@type": "SportsEvent", name: e.name, url: `${SITE}/${e.game_id}/events/${e.slug}`, sport: GAMES[e.game_id]?.name ?? e.game_id,
            startDate: e.start_date, endDate: e.end_date ?? e.start_date,
            eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode", eventStatus: "https://schema.org/EventScheduled",
            location: ldPlace(e.city, e.country),
          },
        })),
      }} />
      <p className="kicker">Calendar</p>
      <h1>Upcoming events</h1>
      <p className="meta">
        {events.length} upcoming {events.length === 1 ? "event" : "events"}.{" "}
        <a href={webcal(feed)}>Subscribe in your calendar</a> or <a href={feed}>download .ics</a>. The feed updates as events are added.
      </p>

      <div className="filters">
        <span>Game</span>
        <div className="chips">
          <Link href={href({ game: undefined, country: undefined })} className={!game ? "chip on" : "chip"}>All</Link>
          {Object.entries(GAMES).map(([id, g]) => (
            <Link key={id} href={href({ game: id, country: undefined })} className={game === id ? "chip on" : "chip"}>{g.name}</Link>
          ))}
        </div>
      </div>
      {countries.length > 1 && (
        <div className="filters">
          <span>Country</span>
          <div className="chips">
            <Link href={href({ country: undefined })} className={!country ? "chip on" : "chip"}>All</Link>
            {countries.map((c) => (
              <Link key={c} href={href({ country: c })} className={country === c ? "chip on" : "chip"}>{flag(c)} {countryName(c)}</Link>
            ))}
          </div>
        </div>
      )}

      {[...months].map(([month, list]) => (
        <section key={month}>
          <h2>{month}</h2>
          <ul className="upcoming">
            {list.map((e: any) => {
              const n = days(e.start_date);
              return (
                <li key={`${e.game_id}-${e.slug}`}>
                  <span className="when">
                    <strong>{new Date(`${e.start_date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}</strong>
                    <span className="meta">{n === 0 ? "Today" : n === 1 ? "Tomorrow" : `in ${n} days`}</span>
                  </span>
                  <span className="what">
                    <Link href={`/${e.game_id}/events/${e.slug}`}>{e.name}</Link>
                    <span className="meta">
                      {GAMES[e.game_id]?.name ?? e.game_id} · {flag(e.country)} {[e.city, e.tiers?.label, e.formats?.label].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="meta">
                    {e.info_url && <><a href={e.info_url} target="_blank" rel="noopener">Event info</a>{" · "}</>}
                    <a href={`/${e.game_id}/events/${e.slug}/event.ics`}>Add to calendar</a>
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!events.length && <p className="meta">No upcoming events match. Know of one? Add it, or tell us on Discord.</p>}
    </>
  );
}
