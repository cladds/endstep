import Link from "@/components/Link";
import FollowButton, { type FollowKind } from "@/components/FollowButton";
import SignInPrompt from "@/components/SignInPrompt";
import { supabaseServer } from "@/lib/supabase/server";
import { fmtDate, fmtDateRange } from "@/lib/format";
import { gameConfig } from "@/lib/games";
import { placementLabel } from "@/lib/types";

// Per user, never cached.
export const dynamic = "force-dynamic";
export const fetchCache = "force-no-store";
export const metadata = { title: "Following", robots: { index: false } };

const DAYS = 90;
const RESULT_COLS = "id, placement, placement_label, players(name, slug), archetypes(name, slug), events!inner(id, name, slug, game_id, start_date, deleted_at)";

type Row = {
  id: string; placement: number | null; placement_label: string | null;
  players: { name: string; slug: string } | null;
  archetypes: { name: string; slug: string } | null;
  events: { id: string; name: string; slug: string; game_id: string; start_date: string | null };
};

const eventHref = (e: { game_id: string; slug: string }) => `/${e.game_id}/events/${e.slug}`;
const byDate = (a: Row, b: Row) => (b.events.start_date ?? "").localeCompare(a.events.start_date ?? "") || (a.placement ?? 999) - (b.placement ?? 999);

export default async function Following() {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();

  if (!user) {
    return (
      <section style={{ maxWidth: 640 }}>
        <h1>Following</h1>
        <SignInPrompt action="follow players, heroes and events and get alerts when they show up in results" next="/following" feature="following-page" />
      </section>
    );
  }

  const { data: follows } = await supabase.from("follows").select("kind, target_id, created_at").eq("user_id", user.id).order("created_at", { ascending: false });
  const ids = (k: FollowKind) => (follows ?? []).filter((f) => f.kind === k).map((f) => f.target_id as string);
  const players = ids("player"), heroes = ids("archetype"), events = ids("event"), games = ids("game");

  const today = new Date().toISOString().slice(0, 10);
  const since = new Date(Date.now() - DAYS * 864e5).toISOString().slice(0, 10);
  const none = Promise.resolve({ data: [] as any[] });

  const recent = (q: any) => q.is("deleted_at", null).is("events.deleted_at", null).gte("events.start_date", since).lte("events.start_date", today);

  const [alerts, playerRows, heroWins, gameWins, upcoming, pNames, aNames, eNames, gNames] = await Promise.all([
    supabase.from("notifications").select("id, kind, payload, created_at, read_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(30),
    players.length ? recent(supabase.from("results").select(RESULT_COLS).in("player_id", players)).limit(100) : none,
    heroes.length ? recent(supabase.from("results").select(RESULT_COLS).in("archetype_id", heroes).eq("placement", 1)).limit(50) : none,
    games.length ? recent(supabase.from("results").select(RESULT_COLS).in("game_id", games).eq("placement", 1)).limit(30) : none,
    events.length ? supabase.from("events").select("id, name, slug, game_id, start_date, end_date, city, country").in("id", events).is("deleted_at", null).gte("start_date", today).order("start_date") : none,
    players.length ? supabase.from("players").select("id, name, slug").in("id", players) : none,
    heroes.length ? supabase.from("archetypes").select("id, name, slug, game_id").in("id", heroes) : none,
    events.length ? supabase.from("events").select("id, name, slug, game_id").in("id", events) : none,
    games.length ? supabase.from("games").select("id, name").in("id", games) : none,
  ]);

  // shown once as new, then marked read
  const unread = (alerts.data ?? []).filter((a) => !a.read_at).length;
  if (unread) await supabase.rpc("mark_notifications_read");

  const results = ((playerRows.data ?? []) as Row[]).sort(byDate);
  const shown = new Set(results.map((r) => r.id));
  const wins = [...(heroWins.data ?? []), ...(gameWins.data ?? [])].filter((r: Row, i, all) => !shown.has(r.id) && all.findIndex((x: Row) => x.id === r.id) === i).sort(byDate).slice(0, 30) as Row[];

  const followed: { kind: FollowKind; id: string; name: string; href: string }[] = [
    ...(pNames.data ?? []).map((p: any) => ({ kind: "player" as const, id: p.id, name: p.name, href: `/players/${p.slug}` })),
    ...(aNames.data ?? []).map((a: any) => ({ kind: "archetype" as const, id: a.id, name: a.name, href: `/${a.game_id}/archetypes/${a.slug}` })),
    ...(eNames.data ?? []).map((e: any) => ({ kind: "event" as const, id: e.id, name: e.name, href: eventHref(e) })),
    ...(gNames.data ?? []).map((g: any) => ({ kind: "game" as const, id: g.id, name: g.name, href: `/${g.id}` })),
  ];

  // one query for every follower count instead of one per button
  const { data: counts } = followed.length
    ? await supabase.from("follow_counts").select("kind, target_id, followers").in("target_id", followed.map((f) => f.id))
    : { data: [] };
  const countOf = (f: { kind: string; id: string }) => counts?.find((c) => c.kind === f.kind && c.target_id === f.id)?.followers ?? 0;

  if (!follows?.length) {
    return (
      <section style={{ maxWidth: 640 }}>
        <h1>Following</h1>
        <p>You don&apos;t follow anyone yet. Hit Follow on a <Link href="/fab/players">player</Link>, hero or <Link href="/events">event</Link> page and their results land here.</p>
      </section>
    );
  }

  return (
    <div style={{ maxWidth: 820 }}>
      <h1>Following</h1>

      {(alerts.data ?? []).length > 0 && (
        <section>
          <h2>Alerts{unread ? ` · ${unread} new` : ""}</h2>
          <ul className="follow-alerts" style={{ listStyle: "none", padding: 0 }}>
            {(alerts.data ?? []).map((a: any) => (
              <li key={a.id} style={{ padding: "6px 0", borderBottom: "1px solid var(--rule)", fontWeight: a.read_at ? 400 : 600 }}>
                {a.payload?.href ? <Link href={a.payload.href}>{a.payload.text}</Link> : a.payload?.text}
                <span className="meta"> · {fmtDate(a.created_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {upcoming.data && upcoming.data.length > 0 && (
        <section>
          <h2>Coming up</h2>
          <div className="table-wrap"><table>
            <tbody>
              {upcoming.data.map((e: any) => (
                <tr key={e.id}>
                  <td style={{ whiteSpace: "nowrap" }}>{fmtDateRange(e.start_date, e.end_date)}</td>
                  <td><Link href={eventHref(e)}>{e.name}</Link></td>
                  <td className="meta">{[e.city, e.country].filter(Boolean).join(", ")}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      )}

      {players.length > 0 && (
        <section>
          <h2>Results</h2>
          {results.length ? (
            <div className="table-wrap"><table>
              <tbody>
                {results.map((r) => (
                  <tr key={r.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{fmtDate(r.events.start_date)}</td>
                    <td><span className={r.placement === 1 ? "place champion" : "place"}>{placementLabel(r.placement, r.placement_label)}</span></td>
                    <td>{r.players && <Link href={`/players/${r.players.slug}`}>{r.players.name}</Link>}</td>
                    <td>{r.archetypes && <Link href={`/${r.events.game_id}/archetypes/${r.archetypes.slug}`}>{r.archetypes.name}</Link>}</td>
                    <td><Link href={eventHref(r.events)}>{r.events.name}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          ) : <p className="meta">No results for the players you follow in the last {DAYS} days.</p>}
        </section>
      )}

      {(heroes.length > 0 || games.length > 0) && (
        <section>
          <h2>Recent wins</h2>
          {wins.length ? (
            <div className="table-wrap"><table>
              <tbody>
                {wins.map((r) => (
                  <tr key={r.id}>
                    <td style={{ whiteSpace: "nowrap" }}>{fmtDate(r.events.start_date)}</td>
                    <td>{r.archetypes ? <Link href={`/${r.events.game_id}/archetypes/${r.archetypes.slug}`}>{r.archetypes.name}</Link> : gameConfig(r.events.game_id).name}</td>
                    <td>{r.players && <Link href={`/players/${r.players.slug}`}>{r.players.name}</Link>}</td>
                    <td><Link href={eventHref(r.events)}>{r.events.name}</Link></td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          ) : <p className="meta">No wins in the last {DAYS} days.</p>}
        </section>
      )}

      <section>
        <h2>You follow</h2>
        <ul style={{ listStyle: "none", padding: 0, display: "grid", gap: 6 }}>
          {followed.map((f) => (
            <li key={`${f.kind}:${f.id}`} style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
              <Link href={f.href}>{f.name}</Link>
              <FollowButton kind={f.kind} targetId={f.id} path="/following" count={countOf(f)} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
