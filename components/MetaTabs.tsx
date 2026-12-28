"use client";
import Link from "@/components/Link";
import { useState } from "react";

type Hero = { slug: string; name: string; top8: number; wins: number };
export type MetaGroup = { id: string; label: string; short: string; heroes: Hero[] };

// Homepage hero meta, one tab per format. Formats with no recent top 8s are left out by the caller.
export default function MetaTabs({ game, groups }: { game: string; groups: MetaGroup[] }) {
  const [tab, setTab] = useState(groups[0]?.id);
  const g = groups.find((x) => x.id === tab) ?? groups[0];
  if (!g) return null;
  const max = g.heroes[0]?.top8 ?? 1;
  return (
    <>
      <div className="chips meta-tabs" role="tablist">
        {groups.map((x) => (
          <button key={x.id} role="tab" aria-selected={x.id === g.id} className={x.id === g.id ? "chip on" : "chip"} onClick={() => setTab(x.id)} title={x.label}>
            {x.short}
          </button>
        ))}
      </div>
      <ol className="meta-bars">
        {g.heroes.map((h) => (
          <li key={h.slug}>
            <Link href={`/${game}/archetypes/${h.slug}`}>{h.name}</Link>
            <span className="bar"><span style={{ width: `${(h.top8 / max) * 100}%` }} /></span>
            <span className="meta">{h.top8} top 8{h.top8 === 1 ? "" : "s"}{h.wins ? ` · ${h.wins} win${h.wins === 1 ? "" : "s"}` : ""}</span>
          </li>
        ))}
      </ol>
      <p><Link href={`/${game}/meta?format=${g.id}`}>Full {g.label} meta &rarr;</Link></p>
    </>
  );
}
