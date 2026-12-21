import Link from "next/link";
import { notFound } from "next/navigation";
import { supabasePublic } from "@/lib/supabase/public";
import Flag from "@/components/Flag";
import { matchesFor, rivals } from "@/lib/h2h";
import { safe } from "@/lib/summary";
import { fmtDate } from "@/lib/format";

// Compare picker: most played opponents, or search for anyone.
type Params = Promise<{ slug: string }>;
type Search = Promise<{ q?: string }>;

export async function generateMetadata({ params }: { params: Params }) {
  const { slug } = await params;
  const { data: p } = await supabasePublic().from("players").select("name").eq("slug", slug).is("deleted_at", null).maybeSingle();
  return { title: p ? `Compare ${p.name}` : "Compare", robots: { index: false }, alternates: { canonical: `/players/${slug}/vs` } };
}

export default async function ComparePick({ params, searchParams }: { params: Params; searchParams: Search }) {
  const { slug } = await params;
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);
  const supabase = supabasePublic();
  const { data: p } = await supabase.from("players").select("id, slug, name, country").eq("slug", slug).is("deleted_at", null).maybeSingle();
  if (!p) notFound();

  const matches = await safe(() => matchesFor(supabase, p.id), [], "compare matches");
  const top = rivals(matches, p.id).slice(0, 12);
  const found = q.length >= 2
    ? (await safe(async () => (await supabase.rpc("search", { q, game: null, n: 20 })).data ?? [], [] as any[], "compare search"))
      .filter((r: any) => r.kind === "player" && r.url !== `/players/${slug}`).slice(0, 12)
    : [];

  return (
    <>
      <p className="ph-kicker"><Link href={`/players/${p.slug}`}><Flag code={p.country} /> {p.name}</Link></p>
      <h1>Compare</h1>
      <form className="home-search vs-search" action={`/players/${p.slug}/vs`}>
        <input name="q" defaultValue={q} placeholder="Player name" aria-label="Player name" autoComplete="off" />
        <button type="submit">Find</button>
      </form>
      {q.length >= 2 && (
        found.length ? (
          <ul className="vs-pick">
            {found.map((r: any) => (
              <li key={r.url}>
                <Link href={`/players/${p.slug}/vs/${r.url.split("/").pop()}`}>{r.title}</Link>
                {r.subtitle && <span className="meta"> {r.subtitle}</span>}
              </li>
            ))}
          </ul>
        ) : <p className="meta">No player called &ldquo;{q}&rdquo;.</p>
      )}
      {top.length > 0 && (
        <>
          <h2>Most played</h2>
          <div className="table-wrap"><table>
            <thead><tr><th>Opponent</th><th className="num">Record</th><th className="hide-sm">Last met</th></tr></thead>
            <tbody>{top.map((r) => (
              <tr key={r.id}>
                <td><Link href={`/players/${p.slug}/vs/${r.slug}`}>{r.name}</Link></td>
                <td className="num">{r.w}-{r.l}{r.d ? `-${r.d}` : ""}</td>
                <td className="meta hide-sm">{fmtDate(r.last)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        </>
      )}
    </>
  );
}
