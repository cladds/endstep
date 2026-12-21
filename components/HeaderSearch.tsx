"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { gameConfig, cap } from "@/lib/games";

type Hit = { kind: string; game_id?: string | null; url: string; title: string; subtitle: string };
const KIND: Record<string, string> = { player: "Player", archetype: "Hero", event: "Event", team: "Team" };

/** hidden: games not launched yet, left out of suggestions */
export default function HeaderSearch({ hidden = [] }: { hidden?: string[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const box = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    // straight to Supabase from the browser: no Netlify function per keystroke
    const ctl = new AbortController();
    const t = setTimeout(() => {
      supabaseBrowser().rpc("search", { q: q.slice(0, 100), game: null, n: 8 }).abortSignal(ctl.signal)
        .then(({ data }) => { if (data) { setHits((data as Hit[]).filter((h) => !h.game_id || !hidden.includes(h.game_id))); setActive(-1); } });
    }, 150);
    return () => { clearTimeout(t); ctl.abort(); };
  }, [q]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, []);

  const go = (url: string) => { setOpen(false); setQ(""); router.push(url); };

  return (
    <form ref={box} className="header-search" role="search" action="/search"
      onSubmit={(e) => { e.preventDefault(); if (active >= 0 && hits[active]) go(hits[active].url); else if (q.trim()) go(`/search?q=${encodeURIComponent(q.trim())}`); }}>
      <input name="q" value={q} placeholder="Player, hero or event" aria-label="Search" autoComplete="off"
        onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, -1)); }
          if (e.key === "Escape") setOpen(false);
        }} />
      {open && hits.length > 0 && (
        <ul className="suggest">
          {hits.map((h, i) => (
            <li key={h.url}>
              <a href={h.url} className={i === active ? "on" : undefined} onClick={(e) => { e.preventDefault(); go(h.url); }}>
                <span>{h.title}</span><span className="meta">{h.kind === "archetype" && h.game_id ? cap(gameConfig(h.game_id).unit) : KIND[h.kind] ?? h.kind}{h.subtitle ? ` · ${h.subtitle}` : ""}</span>
              </a>
            </li>
          ))}
          <li><a href={`/search?q=${encodeURIComponent(q)}`} onClick={(e) => { e.preventDefault(); go(`/search?q=${encodeURIComponent(q.trim())}`); }}><span className="meta">All results for "{q}"</span></a></li>
        </ul>
      )}
    </form>
  );
}
