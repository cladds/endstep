"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";

type Hit = { kind: string; url: string; title: string; subtitle: string };

// Player search that lands on the player's Wrapped page for a year.
export default function WrappedSearch({ year }: { year: number }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const ctl = new AbortController();
    const t = setTimeout(() => {
      supabaseBrowser().rpc("search", { q: q.slice(0, 100), game: null, n: 8 }).abortSignal(ctl.signal)
        .then(({ data }) => { if (data) { setHits((data as Hit[]).filter((x) => x.kind === "player")); setActive(-1); } });
    }, 150);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);

  const go = (h: Hit) => router.push(`${h.url}/wrapped/${year}`);

  return (
    <form className="wrapped-search" role="search" onSubmit={(e) => { e.preventDefault(); const h = hits[Math.max(active, 0)]; if (h) go(h); }}>
      <input value={q} placeholder="Find a player" aria-label="Find a player" autoComplete="off" autoFocus
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, -1)); }
        }} />
      {hits.length > 0 && (
        <ul className="suggest">
          {hits.map((h, i) => (
            <li key={h.url}>
              <a href={`${h.url}/wrapped/${year}`} className={i === active ? "on" : undefined} onClick={(e) => { e.preventDefault(); go(h); }}>
                <span>{h.title}</span>{h.subtitle && <span className="meta">{h.subtitle}</span>}
              </a>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}
