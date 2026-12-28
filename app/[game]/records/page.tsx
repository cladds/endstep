import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { gameConfig, cap } from "@/lib/games";
import {money } from "@/lib/country";
import { prizeFor } from "@/lib/prize";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import { fmtDate, fmtNum } from "@/lib/format";
import { gameRecords, gameStats, safe, type RecordBoard } from "@/lib/summary";
import Flag from "@/components/Flag";
import { must } from "@/lib/must";

export const revalidate = 86400; // 1 day; edits purge straight away (lib/purge.ts)
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string }>;
const N = 15;

// public read only, so the page can be cached without cookies
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);

export async function generateMetadata({ params }: { params: Params }) {
  const { game } = await params;
  const c = gameConfig(game);
  return {
    title: `${c.name} records`,
    description: `${c.name} all-time records: most major wins, most top 8s, highest career winnings, most events played and the biggest fields.`,
    alternates: { canonical: `/${game}/records` },
  };
}

type Ev = { id: string; slug: string; name: string; start_date: string | null; tier: string; player_count: number | null; country: string | null; prize_payouts: any; tiers: { label: string } | null };
type Res = { player_id: string; event_id: string; placement: number | null; prize_usd: number | null; archetype_id: string | null };
type P = { id: string; events: number; wins: number; majorWins: number; majorTops: number; winnings: number; heroes: number };
type Boards = Record<"majorWins" | "majorTops" | "winnings" | "events" | "wins" | "heroes", P[]>;

// Old path, while the player summaries aren't there: every result for the game, paged, tallied here.
async function liveBoards(supabase: ReturnType<typeof db>, game: string, ev: Map<string, Ev>, majorTiers: string[]): Promise<{ boards: Boards; results: number }> {
  const base = () => supabase.from("results").select("player_id, event_id, placement, prize_usd, archetype_id, events!inner(game_id, deleted_at)", { count: "exact" })
    .is("deleted_at", null).eq("game_id", game).is("events.deleted_at", null).order("id");
  const first = await must(base().range(0, 999), "record results");
  const total = first.count ?? 0;
  const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(total / 1000) - 1) }, (_, i) => must(base().range((i + 1) * 1000, (i + 2) * 1000 - 1), "record results")));
  const results = [first, ...rest].flatMap((r) => (r.data ?? []) as unknown as Res[]);

  const major = new Set(majorTiers);
  const per = new Map<string, P & { won: Set<string> }>();
  for (const r of results) {
    const e = ev.get(r.event_id);
    if (!e) continue;
    const p = per.get(r.player_id) ?? { id: r.player_id, events: 0, wins: 0, majorWins: 0, majorTops: 0, winnings: 0, heroes: 0, won: new Set<string>() };
    p.events++;
    if (r.placement === 1) { p.wins++; if (r.archetype_id) p.won.add(r.archetype_id); }
    if (major.has(e.tier)) {
      if (r.placement === 1) p.majorWins++;
      if (r.placement != null && r.placement <= 8) p.majorTops++;
    }
    p.winnings += prizeFor(r.prize_usd, r.placement, e.prize_payouts);
    p.heroes = p.won.size;
    per.set(r.player_id, p);
  }
  const all = [...per.values()];
  const rank = (key: (p: P) => number) => all.filter((p) => key(p) > 0).sort((a, b) => key(b) - key(a)).slice(0, N);
  return {
    results: results.length,
    boards: {
      majorWins: rank((p) => p.majorWins),
      majorTops: rank((p) => p.majorTops),
      winnings: rank((p) => p.winnings),
      events: rank((p) => p.events),
      wins: rank((p) => p.wins),
      heroes: rank((p) => (p.heroes > 1 ? p.heroes : 0)),
    },
  };
}

export default async function Records({ params }: { params: Params }) {
  const { game } = await params;
  const c = gameConfig(game);
  const supabase = db();
  const { data: g } = await must(supabase.from("games").select("id").eq("id", game).maybeSingle(), "game");
  if (!g) notFound();

  const events: Ev[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await must(supabase.from("events")
      .select("id, slug, name, start_date, tier, player_count, country, prize_payouts, tiers(label)")
      .eq("game_id", game).is("deleted_at", null).order("id").range(off, off + 999), "record events");
    events.push(...((data ?? []) as any[]));
    if (!data || data.length < 1000) break;
  }
  const ev = new Map(events.map((e) => [e.id, e]));

  // boards from the precomputed player summaries (one small read); the live tally only before they exist
  const empty: Boards = { majorWins: [], majorTops: [], winnings: [], events: [], wins: [], heroes: [] };
  const rec = await gameRecords(supabase, game, c.major.tiers, N);
  let boards: Boards = empty, resultCount = 0;
  if (rec) {
    const zero = { events: 0, wins: 0, majorWins: 0, majorTops: 0, winnings: 0, heroes: 0 };
    const pick = (b: RecordBoard, key: keyof typeof zero): P[] => (rec.get(b) ?? []).map((x) => ({ id: x.player_id, ...zero, [key]: x.value }));
    boards = { majorWins: pick("major_wins", "majorWins"), majorTops: pick("major_tops", "majorTops"), winnings: pick("winnings", "winnings"),
      events: pick("events", "events"), wins: pick("wins", "wins"), heroes: pick("archetypes", "heroes") };
    resultCount = (await safe(() => gameStats(supabase, game), null, "game stats"))?.results ?? 0;
  } else {
    const live = await liveBoards(supabase, game, ev, c.major.tiers);
    boards = live.boards; resultCount = live.results;
  }
  const ids = [...new Set(Object.values(boards).flat().map((p) => p.id))];
  const { data: ps } = ids.length ? await must(supabase.from("players").select("id, slug, name, country").in("id", ids), "record players") : { data: [] };
  const who = new Map((ps ?? []).map((p) => [p.id, p]));
  const biggest = events.filter((e) => e.player_count && !/\(/.test(e.name)).sort((a, b) => b.player_count! - a.player_count!).slice(0, N);

  const person = (id: string) => {
    const p = who.get(id);
    return p ? <><Flag code={p.country} /> <Link href={`/players/${p.slug}`}>{p.name}</Link></> : <span className="meta">Unknown</span>;
  };
  const board = (title: string, note: string, list: P[], value: (p: P) => React.ReactNode, col: string) => list.length > 0 && (
    <section>
      <h2>{title}</h2>
      <p className="meta">{note}</p>
      <div className="table-wrap">
        <table>
          <thead><tr><th className="num">#</th><th>Player</th><th className="num">{col}</th></tr></thead>
          <tbody>
            {list.map((p, i) => <tr key={p.id} className={i === 0 ? "row-win" : undefined}><td className="num">{i + 1}</td><td>{person(p.id)}</td><td className="num">{value(p)}</td></tr>)}
          </tbody>
        </table>
      </div>
    </section>
  );
  const majorNote = `${c.major.label}: ${c.major.tiers.length} tiers from World Championship down.`;

  return (
    <>
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "WebPage", name: `${c.name} records`, url: `${SITE}/${game}/records`,
        ...(boards.majorWins.length ? { mainEntity: { "@type": "ItemList", name: "Most major wins", itemListElement: boards.majorWins.map((p, i) => {
          const x = who.get(p.id);
          return { "@type": "ListItem", position: i + 1, name: x?.name ?? "Unknown", ...(x ? { url: `${SITE}/players/${x.slug}` } : {}) };
        }) } } : {}),
      }} />
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Records", `/${game}/records`]])} />
      <p className="kicker">{c.name}</p>
      <h1>Records</h1>
      <p className="meta">All time: {fmtNum(resultCount)} results at {fmtNum(events.length)} events. A missing event can change a record. <Link href={`/${game}/champions`}>Roll of honour</Link></p>

      {board("Most major wins", majorNote, boards.majorWins, (p) => p.majorWins, "Wins")}
      {board("Most major top 8s", majorNote, boards.majorTops, (p) => p.majorTops, "Top 8s")}
      {board("Highest career winnings", "From published prize payouts. Approximate, in USD.", boards.winnings, (p) => money(p.winnings), "Winnings")}
      {board("Most event wins", "Any tier.", boards.wins, (p) => p.wins, "Wins")}
      {board(`Most ${c.units} won with`, `Different ${c.units} with at least one event win.`, boards.heroes, (p) => p.heroes, cap(c.units))}
      {board("Most events played", "Any tier.", boards.events, (p) => p.events, "Events")}

      {biggest.length > 0 && (
        <section>
          <h2>Biggest fields</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th className="num">#</th><th>Event</th><th>Tier</th><th>Date</th><th className="num">Players</th></tr></thead>
              <tbody>
                {biggest.map((e, i) => (
                  <tr key={e.id} className={i === 0 ? "row-win" : undefined}>
                    <td className="num">{i + 1}</td>
                    <td><Flag code={e.country} /> <Link href={`/${game}/events/${e.slug}`}>{e.name}</Link></td>
                    <td><Link href={`/${game}/series/${e.tier}`}>{e.tiers?.label ?? e.tier}</Link></td>
                    <td className="meta">{fmtDate(e.start_date)}</td>
                    <td className="num">{fmtNum(e.player_count)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
