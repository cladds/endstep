import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { gameConfig } from "@/lib/games";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import { fmtDate } from "@/lib/format";
import { storedFaceBySlug } from "@/lib/art";
import { isSeason, loadTop20, seasonYears, today } from "@/lib/season-data";
import {
  MATCH_MIN, MATCH_WEIGHT, PLACE_SHARE, RATING_BASE, RATING_WEIGHT, TOP_N,
  caseFor, isRevealed, revealOn, revealStart, tierPoints, type Ranked,
} from "@/lib/top20";
import { eventName, type Part } from "@/lib/story";
import { tierShort } from "@/lib/season";
import Flag from "@/components/Flag";
import HeroFace from "@/components/HeroFace";
import SeasonNav from "@/components/SeasonNav";

// hourly, so each day's countdown entry shows within the hour of midnight UTC
export const revalidate = 3600;
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string; year: string }>;

async function data(game: string, year: string) {
  if (!(await isSeason(game, year))) return null;
  const y = Number(year);
  const { ranked, tiers } = await loadTop20(game, y);
  const start = revealStart(game, y, process.env.TOP20_REVEAL);
  const now = today();
  const n = Math.min(TOP_N, ranked.length) || TOP_N;
  const shown = (r: Ranked) => isRevealed(start, r.rank, now, n);
  return { y, ranked, tiers, start, n, shown, now };
}

export async function generateMetadata({ params }: { params: Params }) {
  const { game, year } = await params;
  const d = await data(game, year);
  if (!d) return { title: "Top 20" };
  const c = gameConfig(game);
  const one = d.ranked[0];
  const done = one && d.shown(one);
  return {
    title: { absolute: `Top 20 ${c.name} players of ${year} | Endstep` },
    description: done
      ? `The Endstep Top 20 ${c.name} players of ${year}, ranked from major finishes and match records. Number one: ${one.player.name}.`
      : `The Endstep Top 20 ${c.name} players of ${year}, revealed one a day${d.start ? ` from ${fmtDate(d.start)}` : ""}.`,
    alternates: { canonical: `/${game}/${year}/top-20` },
    robots: d.ranked.length ? undefined : { index: false },
  };
}

const initials = (name: string) => {
  const w = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "") + (w.length > 1 ? w[w.length - 1][0] : "")).toUpperCase() || "?";
};
const ord = (p: number) => {
  const s = ["th", "st", "nd", "rd"], v = p % 100;
  return p + (s[(v - 20) % 10] || s[v] || s[0]);
};

export default async function Top20Page({ params }: { params: Params }) {
  const { game, year } = await params;
  const d = await data(game, year);
  if (!d) notFound();
  const { y, ranked, start, n, shown } = d;
  const c = gameConfig(game);
  const years = await seasonYears(game);
  const path = `/${game}/${y}/top-20`;
  const part = (p: Part, i: number) => (p.href ? <Link key={i} href={p.href}>{p.text}</Link> : <span key={i}>{p.text}</span>);
  const countdown = [...ranked].reverse();
  const revealedCount = ranked.filter(shown).length;

  const entry = (r: Ranked) => {
    const one = r.rank === 1;
    if (!shown(r)) {
      return (
        <li key={r.rank} className={`t20 t20-hidden${one ? " t20-one" : ""}`}>
          <span className="t20-rank">{r.rank}</span>
          <div className="t20-body">
            <p className="t20-name">Revealed on {fmtDate(revealOn(start, r.rank, n))}</p>
          </div>
        </li>
      );
    }
    const m = r.matches;
    return (
      <li key={r.rank} id={`no-${r.rank}`} className={`t20${one ? " t20-one" : ""}`}>
        <span className="t20-rank">{r.rank}</span>
        <span className="t20-mono" aria-hidden="true">{initials(r.player.name)}</span>
        <div className="t20-body">
          <p className="t20-name"><Flag code={r.player.country} size={one ? 22 : 18} /> <Link href={`/players/${r.player.slug}`}>{r.player.name}</Link></p>
          {r.hero && (
            <p className="t20-hero">
              <Link href={`/${game}/archetypes/${r.hero.slug}`} className="hero-chip">
                <HeroFace hero={{ name: r.hero.name, slug: r.hero.slug, image_url: storedFaceBySlug(game, r.hero.slug, 32) }} size={28} /><span>{r.hero.name}</span>
              </Link>
            </p>
          )}
          <p className="t20-case">{caseFor(r, game, y).map((s, i) => <span key={i}>{i > 0 && " "}{s.map(part)}</span>)}</p>
          <ul className="t20-chips">
            <li><b>{r.tops}</b> {r.tops === 1 ? "Top 8" : "Top 8s"}</li>
            <li className={r.wins ? "gold" : undefined}><b>{r.wins}</b> {r.wins === 1 ? "Win" : "Wins"}</li>
            {m.w + m.l > 0 && <li><b>{m.w}-{m.l}{m.d ? `-${m.d}` : ""}</b> {m.pct != null ? `${m.pct}%` : "Matches"}</li>}
            {r.best && <li><b>{ord(r.best.placement)}</b> <Link href={`/${game}/events/${r.best.event.slug}`}>{eventName(r.best.event.name)}</Link></li>}
            <li className="t20-pts"><b>{r.total.toFixed(1)}</b> pts</li>
          </ul>
        </div>
      </li>
    );
  };

  const tierRows = d.tiers.map((tier) => ({ tier, label: tierShort(tier), pts: tierPoints(tier, d.tiers) }));

  return (
    <div className="t20-page">
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "ItemList", name: `Top 20 ${c.name} players of ${y}`, url: `${SITE}${path}`,
        itemListOrder: "https://schema.org/ItemListOrderAscending", numberOfItems: ranked.length,
        // hidden entries stay out of the markup as well as the page
        itemListElement: ranked.filter(shown).map((r) => ({
          "@type": "ListItem", position: r.rank,
          item: { "@type": "Person", name: r.player.name, url: `${SITE}/players/${r.player.slug}` },
        })),
      }} />
      <JsonLd data={crumbs([[c.name, `/${game}`], [`${y} season`, `/${game}/${y}`], ["Top 20", path]])} />

      <header className="sn-band t20-band">
        <p className="sn-kicker"><Link href={`/${game}/${y}`}>{c.name} {y}</Link></p>
        <h1 className="sn-year">Top 20</h1>
        <p className="t20-sub">{c.name} players of {y}</p>
        <SeasonNav game={game} years={years} year={y} sub="/top-20" />
      </header>

      {start && revealedCount < ranked.length && (
        <p className="t20-status">
          {revealedCount
            ? <>{revealedCount} of {ranked.length} revealed. Number {ranked.length - revealedCount} goes up on {fmtDate(revealOn(start, ranked.length - revealedCount, n))}.</>
            : <>The countdown starts on {fmtDate(start)}, one player a day, with number one on {fmtDate(revealOn(start, 1, n))}.</>}
        </p>
      )}

      {ranked.length ? (
        <ol className="t20-list" reversed>{countdown.map(entry)}</ol>
      ) : <p className="meta">Not enough major results this season for a ranking.</p>}

      <section className="t20-how" id="how">
        <h2>How the ranking works</h2>
        <p>Every finish in the top 32 of a major main event scores points. Side events (Draft, Blitz, Living Legend side tournaments) and Road to Nationals don&apos;t count. A win scores the full points for its tier:</p>
        <ul className="t20-tiers">{tierRows.map((x) => <li key={x.tier}><span>{x.label}</span><b>{x.pts}</b></li>)}</ul>
        <p>
          Other finishes score a share of that: {PLACE_SHARE.slice(1).map(([cut, share], i) => `${cut === 2 ? "the final" : `top ${cut}`} ${Math.round(share * 100)}%`).join(", ")}.
          So a {tierRows.find((x) => x.tier === "calling")?.label ?? tierRows[3]?.label ?? "major"} top 8 is worth {Math.round((tierRows.find((x) => x.tier === "calling")?.pts ?? tierRows[3]?.pts ?? 30) * 0.35 * 10) / 10} points.
        </p>
        {c.matches && (
          <p>
            Players with at least {MATCH_MIN} recorded matches at majors that year get a match bonus: {MATCH_WEIGHT} points for every percentage point above a 50% win rate, and the same taken off below it. Draws don&apos;t count either way. A 70% player gets {Math.round(20 * MATCH_WEIGHT)} points.
          </p>
        )}
        <p>
          The last rating each player had that year breaks close calls: {RATING_WEIGHT} points for every 100 rating above {RATING_BASE}. That is worth a few points at most.
        </p>
        <p className="meta">Results we don&apos;t have yet can&apos;t score. <Link href="/edit/result/new">Add a missing result</Link>.</p>
      </section>
    </div>
  );
}
