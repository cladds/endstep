import { notFound } from "next/navigation";
import { supabaseServer } from "@/lib/supabase/server";
import { isStaff } from "@/lib/staff";

export const dynamic = "force-dynamic";
export const metadata = { title: "Site stats", robots: { index: false } };

// Staff only. Anonymous counts: what people search for, what finds nothing, which buy links get used.
export default async function Stats({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  if (!(await isStaff())) notFound();
  const days = Math.min(365, Math.max(1, Number((await searchParams).days) || 30));
  const since = new Date(Date.now() - days * 864e5).toISOString();
  const supabase = await supabaseServer();
  const [{ data: searches }, { data: clicks }] = await Promise.all([
    supabase.from("search_log").select("term, results").gte("created_at", since).limit(20000),
    supabase.from("outbound_clicks").select("market, kind, from_path").gte("created_at", since).limit(20000),
  ]);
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
      <p className="meta">Last {days} days. {s.length} searches, {c.length} buy-link clicks. <a href="?days=7">7 days</a> · <a href="?days=30">30 days</a> · <a href="?days=365">1 year</a></p>
      <div className="search-groups">
        {table("Top searches", top(s, (r) => r.term))}
        {table("Searches with no results", top(s.filter((r) => r.results === 0), (r) => r.term))}
        {table("Clicks by marketplace", top(c, (r) => `${r.market} · ${r.kind}`))}
        {table("Pages sending clicks", top(c, (r) => r.from_path ?? ""))}
      </div>
    </>
  );
}
