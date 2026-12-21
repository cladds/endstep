"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { fmtDate, fmtDay, fmtMonth } from "@/lib/format";
import HeroFace from "@/components/HeroFace";

export type IslandSeries = { id: string; name: string; slug: string; img: string | null; c: number; values: (number | null)[]; now: number | null; delta: number | null };
export type IslandMarker = { kind: string; label: string; title: string; effective: string; announced: string | null; url: string | null; pos: number; cards: { id: string; name: string; img: string | null }[] };

const pts = (d: number) => `${d > 0.05 ? "+" : d < -0.05 ? "-" : ""}${Math.abs(d).toFixed(1)} pts`;
const share = (v: number | null) => (v == null ? "-" : `${v.toFixed(1)}%`);

// Hover tooltips, series toggles and the "add" select for the meta trend chart. The chart itself (axes,
// lines, markers) is server-rendered SVG passed in as children; this only shows and hides its series
// and draws the hover readout.
export default function MetaTrendIsland({ game, unitWord, metricWord, bucket, keys, totals, series, markers, on: initial, compact, children }: {
  game: string; unitWord: string; metricWord: string; bucket: "day" | "week" | "month";
  keys: string[]; totals: number[]; series: IslandSeries[]; markers: IslandMarker[]; on: string[]; compact?: boolean; children: ReactNode;
}) {
  const [on, setOn] = useState<string[]>(initial);
  const [idx, setIdx] = useState<number | null>(null);
  const [mark, setMark] = useState<{ i: number; pinned: boolean } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // show and hide the server-rendered series
  useEffect(() => {
    box.current?.querySelectorAll<SVGElement>("[data-s]").forEach((el) => {
      el.style.display = on.includes(el.dataset.s!) ? "" : "none";
    });
  }, [on]);

  // marker labels are server-rendered buttons with data-m; hover shows, click pins
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const at = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>("[data-m]");
    const over = (e: Event) => { const m = at(e); if (m) setMark((x) => (x?.pinned ? x : { i: Number(m.dataset.m), pinned: false })); };
    const out = (e: Event) => { if (at(e)) setMark((x) => (x?.pinned ? x : null)); };
    const click = (e: Event) => {
      const m = at(e);
      if (m) { const i = Number(m.dataset.m); setMark((x) => (x?.pinned && x.i === i ? null : { i, pinned: true })); }
      else if (!(e.target as HTMLElement).closest(".mt-tip")) setMark(null);
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setMark(null); setIdx(null); } };
    el.addEventListener("mouseover", over); el.addEventListener("mouseout", out); el.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => { el.removeEventListener("mouseover", over); el.removeEventListener("mouseout", out); el.removeEventListener("click", click); document.removeEventListener("keydown", key); };
  }, []);

  const n = keys.length;
  const pick = (clientX: number) => {
    const area = box.current?.querySelector(".mt-area")?.getBoundingClientRect();
    if (!area || n < 2) return;
    const f = (clientX - area.left) / area.width;
    setIdx(f < -0.02 || f > 1.02 ? null : Math.max(0, Math.min(n - 1, Math.round(f * (n - 1)))));
  };
  const when = (k: string) => (bucket === "day" ? fmtDate(k) : bucket === "week" ? `Week of ${fmtDate(k)}` : fmtMonth(k));
  const shown = series.filter((s) => on.includes(s.id));
  const rest = series.filter((s) => !on.includes(s.id));
  const toggle = (id: string) => setOn((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  const m = mark ? markers[mark.i] : null;
  const left = (p: number) => `${(100 * p).toFixed(2)}%`;

  return (
    <div className="mt" ref={box}>
      <div className="mt-legend">
        {shown.map((s) => (
          <button key={s.id} type="button" className="mt-chip" onClick={compact ? undefined : () => toggle(s.id)} disabled={compact}
            title={compact ? undefined : `Hide ${s.name}`}>
            <svg className="mt-swatch" viewBox="0 0 24 8" aria-hidden="true"><line x1="0" y1="4" x2="24" y2="4" className={`mt-c${s.c}`} /></svg>
            <HeroFace hero={{ name: s.name, slug: s.slug, image_url: s.img }} size={28} />
            <span className="mt-chip-name">{s.name}</span>
            <span className="mt-chip-now">{share(s.now)}</span>
            {s.delta != null && <span className={`mt-chip-d ${s.delta > 0.05 ? "up" : s.delta < -0.05 ? "down" : ""}`}>{pts(s.delta)}</span>}
            {!compact && <span className="mt-chip-x" aria-hidden="true">×</span>}
          </button>
        ))}
        {!compact && rest.length > 0 && (
          <select className="mt-add" aria-label={`Add a ${unitWord}`} value="" onChange={(e) => { if (e.target.value) setOn((xs) => [...xs, e.target.value]); }}>
            <option value="">Add a {unitWord}</option>
            {rest.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </div>

      <div className={`mt-frame${markers.length ? " has-marks" : ""}`} tabIndex={0} aria-label={`${metricWord} share chart, use arrow keys to read each point`}
        onPointerMove={(e) => { if (!(e.target as HTMLElement).closest("[data-m], .mt-tip")) pick(e.clientX); }}
        onPointerDown={(e) => { if (!(e.target as HTMLElement).closest("[data-m], .mt-tip")) pick(e.clientX); }}
        onPointerLeave={() => setIdx(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") { e.preventDefault(); setIdx((i) => (i == null ? 0 : Math.min(n - 1, i + 1))); }
          if (e.key === "ArrowLeft") { e.preventDefault(); setIdx((i) => (i == null ? n - 1 : Math.max(0, i - 1))); }
        }}
        onBlur={() => setIdx(null)}>
        {children}
        {idx != null && n > 1 && !m && (
          <div className="mt-over" aria-live="polite">
            <span className="mt-guide" style={{ left: left(idx / (n - 1)) }} />
            <div className={`mt-tip${idx / (n - 1) > 0.6 ? " flip" : ""}`} style={{ left: left(idx / (n - 1)) }}>
              <strong>{when(keys[idx])}</strong>
              <span className="meta">{totals[idx] ? `${totals[idx].toLocaleString("en-GB")} ${metricWord}` : `No ${metricWord}`}</span>
              {totals[idx] > 0 && (
                <ul>
                  {[...shown].sort((a, b) => (b.values[idx] ?? -1) - (a.values[idx] ?? -1)).map((s) => (
                    <li key={s.id}>
                      <svg className="mt-swatch" viewBox="0 0 24 8" aria-hidden="true"><line x1="0" y1="4" x2="24" y2="4" className={`mt-c${s.c}`} /></svg>
                      <span>{s.name}</span><b>{share(s.values[idx])}</b>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
        {m && (
          <div className="mt-over">
            <div className={`mt-tip mt-tip-mark${m.pos > 0.6 ? " flip" : ""}`} style={{ left: left(m.pos) }}>
              <span className={`mt-kind k-${m.kind}`}>{m.label}</span>
              <strong>{m.title}</strong>
              <span className="meta">
                {m.kind === "release" ? `Released ${fmtDate(m.effective)}` : `From ${fmtDate(m.effective)}`}
                {m.announced && m.announced !== m.effective ? `, announced ${fmtDay(m.announced)}` : ""}
              </span>
              {m.cards.length > 0 && (
                <ul className="mt-cards">
                  {m.cards.slice(0, 12).map((c) => (
                    <li key={c.id} title={c.name}>{c.img ? <img src={c.img} alt={c.name} loading="lazy" /> : <span>{c.name}</span>}</li>
                  ))}
                </ul>
              )}
              {m.url && <a href={m.url} target="_blank" rel="noopener">Announcement</a>}
              {mark?.pinned && <button type="button" className="mt-close" onClick={() => setMark(null)} aria-label="Close">×</button>}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
