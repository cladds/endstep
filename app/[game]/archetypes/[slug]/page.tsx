import { cache } from "react";
import DidYouKnow from "@/components/DidYouKnow";
import { JsonLd, SITE, crumbs } from "@/lib/seo";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import ReactMarkdown from "react-markdown";
import { gameConfig, cap } from "@/lib/games";
import { supabasePublic } from "@/lib/supabase/public";
import { placementLabel } from "@/lib/types";
import LinksPanel from "@/components/LinksPanel";
import { cardImage } from "@/lib/cards";

import { fmtDate } from "@/lib/format";
import { ColorPips } from "@/components/Mana";
import MetaTrend from "@/components/MetaTrend";
import HeroFace from "@/components/HeroFace";
import { cachedArchetypeShare, safe, type ShareRow } from "@/lib/summary";
import { buildTrend, minSample, pickMetric, type DailyRow } from "@/lib/meta-series";
import { cachedDailyRows, cachedFormatChanges, type FormatChange } from "@/lib/meta-trend";
import Flag from "@/components/Flag";
import { must } from "@/lib/must";

export const revalidate = 86400; // 1 day; edits purge straight away (lib/purge.ts)
// empty list: nothing built at deploy; each URL renders on first visit, then is cached (ISR)
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string; slug: string }>;

// metadata and page share one lookup per render
const loadArchetype = cache(async (game: string, slug: string) =>
  (await must(supabasePublic().from("archetypes").select("*, cards(printings)").eq("game_id", game).eq("slug", slug).is("deleted_at", null).maybeSingle(), "hero")).data);

export async function generateMetadata({ params }: { params: Params }) {
  const { game, slug } = await params;
  const a = await loadArchetype(game, slug);
  const c = gameConfig(game);
  if (!a) return { title: cap(c.unit) };
  const description = `${a.name} in ${c.name}: recent wins, top 8s, best pilots, matchups and decklists.`;
  return { title: `${a.name} decks and results`, description, alternates: { canonical: `/${game}/archetypes/${slug}` }, openGraph: { title: a.name, description } };
}

export default async function ArchetypePage({ params }: { params: Params }) {
  const { game, slug } = await params;
  const supabase = supabasePublic();

  const a = await loadArchetype(game, slug);
  if (!a) notFound();

  // paper matchups for this hero, last 12 months, 15+ matches per pairing
  const { data: muRows } = await supabase.rpc("hero_matchups", { p_game: game, p_since: new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10) });
  const muMine = ((muRows ?? []) as { x: string; y: string; wins: number; losses: number }[]).filter((m) => m.x === a.id);
  const overallMu = muMine.reduce((o, m) => ({ w: o.w + m.wins, l: o.l + m.losses }), { w: 0, l: 0 });
  const muIds = muMine.filter((m) => m.wins + m.losses >= 15).map((m) => m.y);
  const { data: muHeroes } = muIds.length ? await supabase.from("archetypes").select("id, slug, name, cards(printings)").in("id", muIds) : { data: [] };
  const muName = new Map((muHeroes ?? []).map((h) => [h.id, h]));
  const mu = muMine.filter((m) => m.wins + m.losses >= 15)
    .map((m) => ({ y: m.y, n: m.wins + m.losses, pct: (100 * m.wins) / (m.wins + m.losses), name: muName.get(m.y)?.name ?? "Unknown", slug: muName.get(m.y)?.slug, hero: muName.get(m.y) as any }))
    .sort((x, y) => y.pct - x.pct);
  const half = Math.min(5, Math.ceil(mu.length / 2));
  const best = mu.slice(0, half), worst = mu.slice(half).reverse().slice(0, 5);

  // every live result for this hero, newest first
  const since = new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const all: any[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await must(supabase
      .from("results")
      .select(`id, placement, placement_label, has_deck:deck->0, players(slug, name, country), events!inner(slug, name, start_date, tier, deleted_at, tiers(label))${game === "mtg" ? ", colors" : ""}`)
      .eq("archetype_id", a.id)
      .is("deleted_at", null)
      .is("events.deleted_at", null)
      .range(off, off + 999), "hero results");
    all.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  all.sort((x, y) => (y.events.start_date ?? "").localeCompare(x.events.start_date ?? ""));
  const results = all.filter((r) => r.placement != null && r.placement <= 8).slice(0, 100);
  const wins = all.filter((r) => r.placement === 1).slice(0, 8);
  const lastWinList = all.find((r) => r.placement === 1 && r.has_deck);

  // community reactions across this hero's decklists
  const deckRows = all.filter((r) => r.has_deck);
  const rx: any[] = [];
  for (let i = 0; i < deckRows.length; i += 150) {
    const { data } = await supabase.from("deck_reactions").select("*").in("result_id", deckRows.slice(i, i + 150).map((r) => r.id));
    rx.push(...(data ?? []));
  }
  const TAGS: [string, string][] = [["fun", "Fun"], ["toxic", "Toxic"], ["budget", "Budget"], ["spicy", "Spicy"], ["beginner", "Beginner friendly"]];
  const rxTotal = rx.reduce((o, v) => { for (const k of ["ups", "downs", ...TAGS.map(([t]) => t)]) o[k] = (o[k] ?? 0) + (v[k] ?? 0); return o; }, {} as Record<string, number>);
  const rxVotes = (rxTotal.ups ?? 0) + (rxTotal.downs ?? 0);
  const deckById = new Map(deckRows.map((r) => [r.id, r]));
  const topBy = (score: (v: any) => number, min: number) => rx.filter((v) => score(v) >= min).sort((x, y) => score(y) - score(x)).slice(0, 3)
    .map((v) => ({ v, r: deckById.get(v.result_id) })).filter((x) => x.r);
  const mostLiked = topBy((v) => v.ups - v.downs, 2), mostFun = topBy((v) => v.fun, 2), mostToxic = topBy((v) => v.toxic, 2);

  const pilots = new Map<string, { p: any; n: number; top8: number; wins: number }>();
  for (const r of all) {
    if (!r.players) continue;
    const t = pilots.get(r.players.slug) ?? { p: r.players, n: 0, top8: 0, wins: 0 };
    t.n++; if (r.placement != null && r.placement <= 8) t.top8++; if (r.placement === 1) t.wins++;
    pilots.set(r.players.slug, t);
  }
  const topPilots = [...pilots.values()].sort((x, y) => y.wins - x.wins || y.top8 - x.top8 || y.n - x.n).slice(0, 10);

  // top 8s per quarter, for the trend chart
  const quarters = new Map<string, number>();
  for (const r of all) {
    if (!r.events.start_date || r.placement == null || r.placement > 8) continue;
    const d = r.events.start_date;
    const q = `${d.slice(0, 4)} Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;
    quarters.set(q, (quarters.get(q) ?? 0) + 1);
  }
  // continuous timeline: empty quarters between the first and last top 8 show as zero
  const keys = [...quarters.keys()].sort();
  const trend: [string, number][] = [];
  if (keys.length) {
    let [y, q] = [Number(keys[0].slice(0, 4)), Number(keys[0].slice(-1))];
    const end = keys.at(-1)!;
    for (;;) {
      const k = `${y} Q${q}`;
      trend.push([k, quarters.get(k) ?? 0]);
      if (k === end) break;
      q++; if (q > 4) { q = 1; y++; }
    }
  }
  trend.splice(0, Math.max(0, trend.length - 12));
  const trendMax = Math.max(1, ...trend.map(([, n]) => n));

  const tally = (rows: any[]) => ({
    results: rows.length,
    top8: rows.filter((r) => r.placement != null && r.placement <= 8).length,
    wins: rows.filter((r) => r.placement === 1).length,
  });
  const allTime = tally(all);
  const recent = tally(all.filter((r: any) => r.events.start_date && r.events.start_date >= since));

  // share of its main format at major events, monthly over 12 months, with bans and set releases marked
  const today = new Date().toISOString().slice(0, 10);
  const yearAgo = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10);
  const major = gameConfig(game).major.tiers;
  const yearShare = await safe(() => cachedArchetypeShare(game, { since: yearAgo, tiers: major }), [] as ShareRow[], "hero share");
  const mainFormat: string | undefined = a.format ?? yearShare.filter((r) => r.archetype_id === a.id && r.results > 0).sort((x, y) => y.results - x.results)[0]?.format;
  const [daily, changes, { data: mainFormatRow }] = mainFormat ? await Promise.all([
    safe(() => cachedDailyRows(game, mainFormat, yearAgo, major), [] as DailyRow[], "hero trend"),
    safe(() => cachedFormatChanges(game, mainFormat, yearAgo, today), [] as FormatChange[], "format changes"),
    supabase.from("formats").select("label").eq("game_id", game).eq("id", mainFormat).maybeSingle(),
  ]) : [[] as DailyRow[], [] as FormatChange[], { data: null }];
  const shareTrend = daily.length ? buildTrend(daily, { since: yearAgo, until: today, unit: "month", min: minSample(pickMetric(daily)) }) : null;
  const mainLabel = mainFormatRow?.label ?? mainFormat ?? "";

  // other versions of the same hero: names sharing the base before the comma ("Arakni" and "Arakni, Huntsman")
  const base = a.name.split(",")[0].trim();
  const { data: kin } = base.length > 2 ? await supabase.from("archetypes").select("id, slug, name, cards(printings)")
    .eq("game_id", game).is("deleted_at", null).neq("id", a.id).ilike("name", `${base.replace(/[%_\\]/g, "\\$&")}%`).order("name").limit(20)
    : { data: [] };
  const versions = await Promise.all(((kin ?? []) as any[]).filter((k) => k.name === base || k.name.startsWith(`${base},`)).map(async (k) => {
    const { count } = await supabase.from("results").select("id", { count: "exact", head: true }).eq("archetype_id", k.id).is("deleted_at", null);
    return { ...k, results: count ?? 0 };
  }));

  const { data: legality } = await supabase
    .from("archetype_legality")
    .select("status, formats(id, label), legality_statuses(label, sort)")
    .eq("archetype_id", a.id);
  // Magic archetypes belong to one format ("Izzet Affinity" in Modern)
  const { data: ownFormat } = a.format ? await supabase.from("formats").select("id, label").eq("game_id", game).eq("id", a.format).maybeSingle() : { data: null };
  // a missing lookup row must never break the page: fall back to the raw status id
  const formats = (legality ?? [])
    .filter((l: any) => l.formats && l.status !== "not_legal")
    .map((l: any) => ({ ...l, legality_statuses: l.legality_statuses ?? { label: l.status, sort: 99 } }))
    .sort((x: any, y: any) => x.legality_statuses.sort - y.legality_statuses.sort);

  return (
    <div className="grid">
      <JsonLd data={crumbs([[gameConfig(game).name, `/${game}`], [cap(gameConfig(game).units), `/${game}/archetypes`], [a.name, `/${game}/archetypes/${slug}`]])} />
      <JsonLd data={{
        "@context": "https://schema.org", "@type": "WebPage", name: `${a.name} decks and results`, url: `${SITE}/${game}/archetypes/${slug}`,
        about: { "@type": "Thing", name: a.name, image: cardImage(a.cards?.printings) ?? undefined, description: `${cap(gameConfig(game).unit)} in ${gameConfig(game).name}` },
        ...(wins.length ? { mainEntity: { "@type": "ItemList", name: `Recent ${a.name} wins`, itemListElement: wins.map((r: any, i: number) => ({
          "@type": "ListItem", position: i + 1, url: `${SITE}/${game}/events/${r.events.slug}`, name: `${r.events.name}: ${r.players?.name ?? ""}`.replace(/: $/, ""),
        })) } } : {}),
      }} />
      <div>
        {a.format && <p className="kicker">{ownFormat?.label ?? a.format} {gameConfig(game).unit}</p>}
        <h1>{a.name}{a.attributes?.colors != null && <ColorPips colors={a.attributes.colors} />}</h1>
        {versions.length > 0 && (
          <p className="other-versions">
            <span className="label">Other versions</span>
            {versions.map((v) => (
              <Link key={v.id} href={`/${game}/archetypes/${v.slug}`} className="hero-chip">
                <HeroFace hero={v} size={24} /><span>{v.name}</span> <span className="meta">{v.results} {v.results === 1 ? "result" : "results"}</span>
              </Link>
            ))}
          </p>
        )}
        {a.format && (
          <p className="meta" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Link href={`/${game}/meta?format=${a.format}`} className="tag format">{ownFormat?.label ?? a.format}</Link>
            <Link href={`/${game}/archetypes#${a.format}`}>All {ownFormat?.label ?? a.format} {gameConfig(game).units}</Link>
          </p>
        )}
        {formats.length > 0 && (
          <p className="meta" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {formats.map((l: any) => (
              <span key={l.formats.id} className={`tag${l.status === "legal" ? " format" : ""}`}>
                {l.formats.label}{l.status === "legal" ? "" : `: ${l.legality_statuses.label}`}
              </span>
            ))}
          </p>
        )}
        <p><Link href={`/edit/archetype/${a.id}`}>Edit</Link></p>
        <div className="stats">
          {([["Results", "results"], ["Top 8s", "top8"], ["Wins", "wins"]] as const).map(([label, k]) => (
            <div key={k} className="stat">
              <span className="stat-num">{recent[k]}</span>
              <span className="label">{label} · 90 days</span>
              <span className="meta">{allTime[k]} all time</span>
            </div>
          ))}
        </div>
        {a.body_md && <section className="panel"><ReactMarkdown>{a.body_md}</ReactMarkdown></section>}
        <DidYouKnow scope="hero" id={a.id} />
        {shareTrend && shareTrend.series.some((x) => x.id === a.id) && (
          <section className="mt-section">
            <h2>Share of {mainLabel} {shareTrend.metric === "results" ? "results" : "top 8s"}</h2>
            <MetaTrend game={game} trend={shareTrend} compact on={[a.id]} changes={changes} unitWord={gameConfig(game).unit}
              info={new Map([[a.id, { name: a.name, slug: a.slug, img: cardImage(a.cards?.printings) }]])}
              label={`${a.name} share of ${mainLabel} ${shareTrend.metric === "results" ? "results" : "top 8s"} by month, last 12 months`} />
            <p className="meta mt-caption">By week over the last 12 months, major events. <Link href={`/${game}/meta?format=${mainFormat}&period=365`}>{mainLabel} meta</Link></p>
          </section>
        )}
        {trend.length > 1 && (
          <>
            <h2>Top 8s over time</h2>
            <div className="trend">
              {trend.map(([q, n]) => (
                <div key={q} className="trend-col" title={`${q}: ${n} top 8s`}>
                  <span className="trend-n">{n}</span>
                  <span className="trend-bar" style={{ height: `${(100 * n) / trendMax}%` }} />
                  <span className="trend-q">{q.replace(" ", "\u00a0")}</span>
                </div>
              ))}
            </div>
          </>
        )}

        {mu.length >= 2 && (
          <>
            <h2>Matchups</h2>
            <p className="meta">
              {overallMu.w}-{overallMu.l} ({Math.round((100 * overallMu.w) / Math.max(1, overallMu.w + overallMu.l))}%) in non-mirror tournament matches over the last 12 months.
              Paper events only. <Link href={`/${game}/matchups`}>Full matchup chart</Link>
            </p>
            <div className="search-groups">
              {([["Best matchups", best], ["Worst matchups", worst]] as const).map(([title, list]) => (
                <section key={title} className="panel">
                  <h3>{title}</h3>
                  <table><tbody>{list.map((m) => (
                    <tr key={m.y}>
                      <td>{m.slug ? <Link href={`/${game}/archetypes/${m.slug}`} className="hero-chip"><HeroFace hero={m.hero} size={24} /><span>{m.name}</span></Link> : m.name}</td>
                      <td className="num"><strong>{Math.round(m.pct)}%</strong></td>
                      <td className="num meta">{m.n} matches</td>
                    </tr>
                  ))}</tbody></table>
                </section>
              ))}
            </div>
          </>
        )}

        {rx.length > 0 && (
          <>
            <h2>What players think</h2>
            <p>
              {rxVotes > 0 && <><strong>{Math.round((100 * (rxTotal.ups ?? 0)) / rxVotes)}% liked</strong> across {rxVotes} votes on {rx.length} decklists. </>}
              <span className="meta">{TAGS.filter(([k]) => (rxTotal[k] ?? 0) > 0).map(([k, l]) => `${l} ${rxTotal[k]}`).join(" · ")}</span>
            </p>
            <div className="search-groups">
              {([["Most liked lists", mostLiked, (v: any) => `👍 ${v.ups}`], ["Most fun lists", mostFun, (v: any) => `Fun ${v.fun}`], ["Most toxic lists", mostToxic, (v: any) => `Toxic ${v.toxic}`]] as const)
                .filter(([, list]) => list.length).map(([title, list, n]) => (
                  <section key={title} className="panel">
                    <h3>{title}</h3>
                    <ul>{list.map(({ v, r }: any) => (
                      <li key={v.result_id}><Link href={`/${game}/decks/${v.result_id}`}>{r.players?.name}</Link> <span className="meta">{placementLabel(r.placement, r.placement_label)}, {r.events.name} · {n(v)}</span></li>
                    ))}</ul>
                  </section>
                ))}
            </div>
            <p className="meta">Votes are private. Vote on any decklist page.</p>
          </>
        )}

        {wins.length > 0 && (
          <>
            <h2>Recent wins</h2>
            <div className="mini-champs">
              {wins.map((r) => (
                <div key={r.id} className="panel">
                  <span className="place champion">1st</span>{" "}
                  {r.players && <strong><Flag code={r.players.country} /> <Link href={`/players/${r.players.slug}`}>{r.players.name}</Link></strong>}
                  <br /><Link href={`/${game}/events/${r.events.slug}`} className="meta">{r.events.name}</Link>
                  {r.has_deck && <><br /><Link href={`/${game}/decks/${r.id}`}>Decklist</Link></>}
                </div>
              ))}
            </div>
          </>
        )}

        <h2>Top 8 finishes</h2>
        {results.length > 0 && <div className="table-wrap">
          <table>
            <thead><tr><th>Date</th><th>Event</th><th>Place</th><th>Player</th><th>Deck</th></tr></thead>
            <tbody>
              {results.map((r: any) => (
                <tr key={r.id} className={r.placement === 1 ? "row-win" : undefined}>
                  <td className="meta">{fmtDate(r.events.start_date)}</td>
                  <td><Link href={`/${game}/events/${r.events.slug}`}>{r.events.name}</Link><br /><span className="meta">{r.events.tiers?.label}</span></td>
                  <td><strong>{placementLabel(r.placement, r.placement_label)}</strong></td>
                  <td>{r.players && <><Flag code={r.players.country} /> <Link href={`/players/${r.players.slug}`}>{r.players.name}</Link></>}</td>
                  <td>{r.has_deck && <Link href={`/${game}/decks/${r.id}`}>Decklist</Link>}{r.colors != null && <ColorPips colors={r.colors} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>}
        {!results.length && <p className="meta">No top 8s on record yet.</p>}
      </div>
      <div>
        {cardImage(a.cards?.printings) && (
          <img className="hero-art" src={cardImage(a.cards.printings)!} alt={a.name} />
        )}
        {lastWinList && (
          <aside className="panel buy-box">
            <h4>Latest winning list</h4>
            <p className="meta">{lastWinList.players?.name}, {lastWinList.events.name}</p>
            <p><a className="btn" href={`/go?m=tcgplayer&deck=${lastWinList.id}&from=${encodeURIComponent(`/${game}/archetypes/${slug}`)}`} rel="sponsored nofollow noopener" target="_blank"
              data-umami-event="buy-deck" data-umami-event-market="tcgplayer" data-umami-event-placement="archetype">Buy it on TCGplayer</a></p>
            <p className="meta buy-note"><Link href={`/${game}/decks/${lastWinList.id}`}>See the list</Link> · <Link href="/disclosure">Affiliate links</Link></p>
          </aside>
        )}
        {topPilots.length > 0 && (
          <aside className="infobox">
            <h4>Top pilots</h4>
            <ul className="infobox-history">
              {topPilots.map(({ p, top8, wins }) => (
                <li key={p.slug}>
                  <span><Flag code={p.country} /> <Link href={`/players/${p.slug}`}>{p.name}</Link></span>
                  <span className="meta">{wins ? `${wins} ${wins === 1 ? "win" : "wins"} · ` : ""}{top8} top 8</span>
                </li>
              ))}
            </ul>
          </aside>
        )}
        <LinksPanel kind="archetype" id={a.id} />
      </div>
    </div>
  );
}
