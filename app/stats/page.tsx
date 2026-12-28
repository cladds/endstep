import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { isStaff } from "@/lib/staff";
import { fmtDate, fmtNum } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Site stats", robots: { index: false } };

// Staff only. Anonymous counts: what people search for, what finds nothing, which buy links get used.
export default async function Stats({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  if (!(await isStaff())) notFound();
  const days = Math.min(365, Math.max(1, Number((await searchParams).days) || 30));
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const supabase = await supabaseServer();
  const [{ data: searches }, { data: clicks }, { data: runs }, { data: health }, { data: accounts }, { count: pendingClaims }, { data: edits }] = await Promise.all([
    supabase.from("search_log").select("term, results").gte("created_at", since).limit(20000),
    supabase.from("outbound_clicks").select("market, kind, from_path").gte("created_at", since).limit(20000),
    supabase.from("sync_runs").select("job, started_at, finished_at, ok, summary").order("started_at", { ascending: false }).limit(300),
    supabase.rpc("data_health"),
    supabase.from("profiles").select("username, role, accepted_edits, created_at").order("created_at", { ascending: false }).limit(5000),
    supabase.from("player_claims").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("revisions").select("author_id").neq("author_id", "b0000000-0000-4000-8000-000000000001").gte("created_at", since).limit(20000),
  ]);
  const people = (accounts ?? []).filter((a) => a.username !== "endstep-bot");
  const joined = (d: number) => people.filter((a) => Date.parse(a.created_at) >= Date.now() - d * 864e5).length;
  // latest run per job, plus failures in the last week
  const latest = new Map<string, any>();
  for (const r of runs ?? []) if (!latest.has(r.job)) latest.set(r.job, r);
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const failures = (runs ?? []).filter((r) => r.ok === false && r.started_at >= weekAgo);
  const ago = (t: string) => { const h = Math.round((Date.now() - Date.parse(t)) / 36e5); return h < 1 ? "under an hour ago" : h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`; };
  const top = (rows: any[], key: (r: any) => string) => {
    const m = new Map<string, number>();
    for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25);
  };
  const s = searches ?? [], c = clicks ?? [];
  const table = (title: string, rows: [string, number][]) => (
    <section className="panel">
      <h3>{title}</h3>
      {rows.length ? <table><tbody>{rows.map(([k, n]) => <tr key={k}><td>{k || "(none)"}</td><td className="num">{n}</td></tr>)}</tbody></table> : <p className="meta">Nothing yet.</p>}
    </section>
  );

  return (
    <>
      <h1>Site stats</h1>

      <h2>Accounts</h2>
      <div className="stats">
        <div className="stat"><span className="stat-num">{people.length}</span><span className="label">Accounts</span></div>
        <div className="stat"><span className="stat-num">{joined(1)}</span><span className="label">New today</span></div>
        <div className="stat"><span className="stat-num">{joined(7)}</span><span className="label">New in 7 days</span></div>
        <div className="stat"><span className="stat-num">{joined(30)}</span><span className="label">New in 30 days</span></div>
        <div className="stat"><span className="stat-num">{(edits ?? []).length}</span><span className="label">Edits by people, last {days} days</span></div>
        <div className="stat"><span className="stat-num">{pendingClaims ?? 0}</span><span className="label"><Link href="/moderation">Claims waiting</Link></span></div>
      </div>
      <details className="panel">
        <summary>Latest sign-ups</summary>
        <table><tbody>{people.slice(0, 25).map((a, i) => (
          <tr key={i}><td>{a.username}</td><td className="meta">{a.role}</td><td className="meta">{a.accepted_edits} accepted edits</td><td className="meta">{ago(a.created_at)}</td></tr>
        ))}</tbody></table>
      </details>

      <h2>Data jobs</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>Job</th><th>Last run</th><th>Status</th><th>Result</th></tr></thead>
        <tbody>{[...latest.values()].map((r) => (
          <tr key={r.job}>
            <td>{r.job}</td><td className="meta">{ago(r.started_at)}</td>
            <td className={r.ok ? "legal-legal" : r.ok === false ? "legal-banned" : "meta"}>{r.ok ? "OK" : r.ok === false ? "Failed" : "Running"}</td>
            <td className="meta">{r.summary}</td>
          </tr>))}</tbody>
      </table></div>
      {latest.size === 0 && <p className="meta">No job runs logged yet.</p>}
      {failures.length > 0 && <p className="meta">{failures.length} failed run{failures.length === 1 ? "" : "s"} in the last 7 days.</p>}

      <h2>Data health</h2>
      <div className="search-groups">
        {(health ?? []).map((h: any) => (
          <section key={h.check_name} className="panel">
            <h3>{h.check_name}</h3>
            <p><strong style={{ fontSize: 28 }}>{fmtNum(h.n)}</strong></p>
            {Array.isArray(h.examples) && h.examples.length > 0 && (
              <ul>{h.examples.map((x: any, i: number) => (
                <li key={i}>{typeof x === "string" ? x : <Link href={`/${x.game}/events/${x.slug}`}>{x.name}</Link>}{typeof x !== "string" && <span className="meta"> {fmtDate(x.date)}</span>}</li>))}</ul>
            )}
            {h.check_name === "Edits waiting for review" && h.n > 0 && <p><Link href="/moderation">Open the review queue &rarr;</Link></p>}
          </section>
        ))}
      </div>

      <h2>Searches and clicks</h2>
      <p className="meta">Last {days} days. {s.length} searches, {c.length} buy-link clicks (crawlers filtered out from Dec 18; earlier numbers include them). <a href="?days=7">7 days</a> · <a href="?days=30">30 days</a> · <a href="?days=365">1 year</a></p>
      <div className="search-groups">
        {table("Top searches", top(s, (r) => r.term))}
        {table("Searches with no results", top(s.filter((r) => r.results === 0), (r) => r.term))}
        {table("Clicks by marketplace", top(c, (r) => `${r.market} · ${r.kind}`))}
        {table("Pages sending clicks", top(c, (r) => r.from_path ?? ""))}
      </div>
    </>
  );
}
