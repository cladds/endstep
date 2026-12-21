import Link from "next/link";
import { unstable_cache } from "next/cache";
import { gameConfig } from "@/lib/games";
import { supabasePublic } from "@/lib/supabase/public";
import { placementLabel } from "@/lib/types";
import { heroScan } from "@/lib/art";
import { safe } from "@/lib/summary";
import HeroFace from "@/components/HeroFace";
import Flag from "@/components/Flag";
import { fmtDate, fmtNum } from "@/lib/format";
import AutoSubmitForm from "@/components/AutoSubmitForm";

// Decklists for games whose lists live on another site (Pokémon on Limitless): we only store the link,
// so this lists top cut finishes that have one and links out. Events first (indexed on game and date),
// then results for just those events: never a scan of every result in the game.

const PER_PAGE = 10; // events per page
const PER_PAGE_NARROW = 40; // events looked through per page when a deck or player filter thins them out
const SHOWN = 8;

type Search = { format?: string; tier?: string; top?: string; hero?: string; q?: string; page?: string };
type Row = { id: string; event_id: string; placement: number | null; placement_label: string | null; decklist_url: string; players: { slug: string; name: string; country: string | null } | null; archetypes: { id: string; slug: string; name: string; image_url: string | null } | null };
type Ev = { id: string; slug: string; name: string; start_date: string | null; country: string | null; player_count: number | null; tiers: { label: string } | null; formats: { label: string } | null; results: Row[] };

const load = unstable_cache(async (game: string, format: string, tier: string, heroId: string, top: number, q: string, page: number) => {
  const supabase = supabasePublic();
  const scan = heroId || q ? PER_PAGE_NARROW : PER_PAGE;
  const today = new Date().toISOString().slice(0, 10);
  let eq = supabase.from("events")
    .select("id, slug, name, start_date, country, player_count, tiers(label), formats(label)")
    .eq("game_id", game).is("deleted_at", null).lte("start_date", today);
  if (format) eq = eq.eq("format", format);
  if (tier) eq = eq.eq("tier", tier);
  // plain desc (nulls first) matches the (game_id, start_date) index; the date filter already drops nulls. One extra row says there is an older page.
  const { data: evs, error } = await eq.order("start_date", { ascending: false }).range((page - 1) * scan, page * scan);
  if (error) throw new Error(`linked decks events: ${error.message}`);
  const window = (evs ?? []).slice(0, scan) as any[];
  const hasOlder = (evs ?? []).length > scan;
  if (!window.length) return { events: [] as Ev[], hasOlder };

  let rq = supabase.from("results")
    .select("id, event_id, placement, placement_label, decklist_url, archetype_id, players!inner(slug, name, country)")
    .in("event_id", window.map((e) => e.id)).is("deleted_at", null)
    .not("decklist_url", "is", null).lte("placement", top);
  if (heroId) rq = rq.eq("archetype_id", heroId);
  if (q) rq = rq.ilike("players.name", `%${q}%`);
  const { data: rows, error: rerr } = await rq.order("placement").limit(2000);
  if (rerr) throw new Error(`linked decks results: ${rerr.message}`);

  // one art read for the distinct decks on the page, cut down to the scan URL so the cache entry stays small
  const ids = [...new Set((rows ?? []).map((r: any) => r.archetype_id).filter(Boolean))];
  const { data: arts } = ids.length ? await supabase.from("archetypes").select("id, slug, name, cards(printings)").in("id", ids) : { data: [] };
  const deck = new Map((arts ?? []).map((a: any) => [a.id, { id: a.id, slug: a.slug, name: a.name, image_url: heroScan(a) }]));

  const by = new Map<string, Row[]>();
  for (const r of (rows ?? []) as any[]) {
    const { archetype_id, ...rest } = r;
    by.set(r.event_id, [...(by.get(r.event_id) ?? []), { ...rest, archetypes: deck.get(archetype_id) ?? null }]);
  }
  return { events: window.filter((e) => by.has(e.id)).map((e) => ({ ...e, results: by.get(e.id)! })) as Ev[], hasOlder };
}, ["linked-decks"], { revalidate: 900 });

export default async function LinkedDecks({ game, sp, host }: { game: string; sp: Search; host: string }) {
  const c = gameConfig(game);
  const supabase = supabasePublic();
  const page = Math.max(1, Number(sp.page) || 1);
  const q = sp.q?.trim().replace(/[%_,()]/g, "") ?? "";

  const [heroes, formats, tiers] = await Promise.all([
    safe(async () => (await supabase.from("archetypes").select("id, slug, name").eq("game_id", game).is("deleted_at", null).order("name")).data ?? [], [], "decks archetypes"),
    safe(async () => (await supabase.from("formats").select("id, label").eq("game_id", game).order("label")).data ?? [], [], "decks formats"),
    safe(async () => (await supabase.from("tiers").select("id, label, sort").eq("game_id", game).order("sort")).data ?? [], [], "decks tiers"),
  ]);
  const hero = heroes.find((h) => h.slug === sp.hero);
  const format = formats.find((f) => f.id === sp.format)?.id;
  const tier = tiers.find((t) => t.id === sp.tier)?.id;
  // top cut only: these are the lists people look up. top=1 for winners.
  const top = sp.top === "1" ? 1 : 8;
  const filtered = !!(hero || format || tier || top === 1 || q);

  const failedResult = { events: [] as Ev[], hasOlder: false, failed: true };
  const { events, hasOlder, failed } = await safe(
    async () => ({ ...(await load(game, format ?? "", tier ?? "", hero?.id ?? "", top, q, page)), failed: false }),
    failedResult, "linked decks");

  const href = (over: Partial<Search>) => {
    const u = new URLSearchParams(Object.entries({ hero: hero?.slug, format, tier, top: top === 1 ? "1" : undefined, q, ...over }).filter(([, v]) => v) as [string, string][]);
    return `/${game}/decks${u.size ? `?${u}` : ""}`;
  };
  const chip = (on: boolean) => (on ? "chip on" : "chip");

  const ListRow = ({ r }: { r: Row }) => (
    <li>
      <span className={`place${r.placement === 1 ? " champion" : ""}`}>{placementLabel(r.placement, r.placement_label)}</span>
      <HeroFace hero={r.archetypes ?? { name: "?" }} size={32} />
      <span className="dr-main">
        {r.archetypes ? <Link href={`/${game}/archetypes/${r.archetypes.slug}`} className="dr-hero">{r.archetypes.name}</Link> : <span className="dr-hero">Unknown {c.unit}</span>}
        <Link href={`/players/${r.players?.slug}`} className="dr-player"><Flag code={r.players?.country} /> {r.players?.name}</Link>
      </span>
      <span className="hide-sm" />
      <span className="dr-actions">
        <a href={r.decklist_url} className="dr-view" target="_blank" rel="nofollow noopener" title={`Opens on ${host}`}
          data-umami-event="decklist-out" data-umami-event-host={host}>List<span className="dr-ext" aria-hidden="true">↗</span></a>
      </span>
    </li>
  );

  return (
    <>
      <h1>Decklists</h1>
      <p className="meta">Lists open on {host}.</p>

      <div className="filters deck-filters">
        {formats.length > 1 && <>
          <span>Format</span>
          <div className="chips">
            <Link href={href({ format: undefined, page: undefined })} className={chip(!format)}>All</Link>
            {formats.map((f) => <Link key={f.id} href={href({ format: f.id, page: undefined })} className={chip(f.id === format)}>{f.label}</Link>)}
          </div>
        </>}
        {tiers.length > 1 && <>
          <span>Tier</span>
          <div className="chips">
            <Link href={href({ tier: undefined, page: undefined })} className={chip(!tier)}>All</Link>
            {tiers.map((t) => <Link key={t.id} href={href({ tier: t.id, page: undefined })} className={chip(t.id === tier)}>{t.label}</Link>)}
          </div>
        </>}
        <span>Finish</span>
        <div className="chips">
          <Link href={href({ top: undefined, page: undefined })} className={chip(top === 8)}>Top 8</Link>
          <Link href={href({ top: "1", page: undefined })} className={chip(top === 1)}>Winners</Link>
        </div>
        <span>Search</span>
        <AutoSubmitForm action={`/${game}/decks`} className="deck-find">
          {format && <input type="hidden" name="format" value={format} />}
          {tier && <input type="hidden" name="tier" value={tier} />}
          {top === 1 && <input type="hidden" name="top" value="1" />}
          <select name="hero" defaultValue={hero?.slug ?? ""} aria-label={c.unit}>
            <option value="">Any {c.unit}</option>
            {heroes.map((h) => <option key={h.id} value={h.slug}>{h.name}</option>)}
          </select>
          <input type="search" name="q" defaultValue={q} placeholder="Player" aria-label="Player" />
          <noscript><button type="submit">Go</button></noscript>
        </AutoSubmitForm>
        {filtered && <><span /><Link href={`/${game}/decks`} className="meta">Clear filters</Link></>}
      </div>

      {events.map((e) => (
        <section key={e.slug} className="deck-event">
          <header>
            <h2><Link href={`/${game}/events/${e.slug}`}>{e.name}</Link></h2>
            <p className="meta">
              <span>{fmtDate(e.start_date)}</span>
              {e.country && <span><Flag code={e.country} /></span>}
              {e.tiers?.label && <span className="tag tier">{e.tiers.label}</span>}
              {e.formats?.label && <span className="tag format">{e.formats.label}</span>}
              {e.player_count ? <span>{fmtNum(e.player_count)} players</span> : null}
            </p>
          </header>
          <ol className="deck-rows">{e.results.slice(0, SHOWN).map((r) => <ListRow key={r.id} r={r} />)}</ol>
          {e.results.length > SHOWN && (
            <details className="deck-more">
              <summary>+{e.results.length - SHOWN} more {e.results.length - SHOWN === 1 ? "list" : "lists"}</summary>
              <ol className="deck-rows">{e.results.slice(SHOWN).map((r) => <ListRow key={r.id} r={r} />)}</ol>
            </details>
          )}
        </section>
      ))}

      {!events.length && <p className="meta">{failed ? "Couldn't load decklists just now. Try again in a minute."
        : hasOlder ? "None in these events. Older ones may have some." : "No decklists match these filters."}</p>}

      {(page > 1 || hasOlder) && (
        <nav className="pager">
          {page > 1 && <Link href={href({ page: String(page - 1) })}>&larr; Newer</Link>}
          <span className="meta">Page {page}</span>
          {hasOlder && <Link href={href({ page: String(page + 1) })}>Older &rarr;</Link>}
        </nav>
      )}
    </>
  );
}
