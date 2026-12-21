// Magic mana symbols drawn as flat CSS pips (no Scryfall symbol images). No hooks, so server and
// client components can both use these. Styles: the MTG section at the end of app/globals.css.
import { Fragment } from "react";
import { tokenize, pip, pipClass, sortColors, colorName, COLOR_NAME, type Color } from "@/lib/mtg";

function Sym({ s }: { s: string }) {
  const p = pip(s);
  const cls = pipClass(p);
  if (p.kind === "tap" || p.kind === "untap") {
    return (
      <span className={cls} role="img" aria-label={p.title} title={p.title}>
        <svg viewBox="0 0 16 16" aria-hidden="true">
          {p.kind === "tap"
            ? <path d="M4 3.5h5.5a3 3 0 0 1 3 3V12M10 9.5l2.5 2.5 2.5-2.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            : <path d="M12 12.5H6.5a3 3 0 0 1-3-3V4M6 6.5 3.5 4 1 6.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
        </svg>
      </span>
    );
  }
  if (p.kind === "hybrid") {
    const generic = s.split("/").find((x) => /^\d+$/.test(x));
    const halves = generic ? [null, p.colors[0]] : p.colors.slice(0, 2);
    return (
      <span className={cls} role="img" aria-label={p.title} title={p.title}>
        {halves.map((c, i) => <span key={i} className={`ms-half ${c ? `ms-${c.toLowerCase()}` : "ms-half-generic"}`} />)}
        {generic && <span className="ms-l">{generic}</span>}
      </span>
    );
  }
  return <span className={cls} role="img" aria-label={p.title} title={p.title}>{p.kind === "phyrexian" ? "Φ" : p.label}</span>;
}

/** "{2}{U}{U}" as pips. Split and modal costs ("{R} // {U}") keep their separator. */
export function ManaCost({ cost }: { cost: string | null | undefined }) {
  if (!cost) return null;
  return (
    <span className="mana-cost">
      {tokenize(cost).map((t, i) => (t.t === "sym" ? <Sym key={i} s={t.v} /> : t.v.trim() ? <span key={i} className="mana-sep">{t.v.trim()}</span> : null))}
    </span>
  );
}

/** Oracle text with symbols as pips, reminder text in italics, one paragraph per line. */
export function MtgText({ text }: { text: string | null | undefined }) {
  if (!text) return null;
  return (
    <div className="card-text mtg-text">
      {text.split("\n").map((line, i) => line.trim() === "//" ? <hr key={i} /> : (
        <p key={i}>
          {line.split(/(\([^)]*\))/).map((part, j) => {
            const inner = tokenize(part).map((t, k) => (t.t === "sym" ? <Sym key={k} s={t.v} /> : <Fragment key={k}>{t.v}</Fragment>));
            return /^\(.*\)$/.test(part) ? <i key={j}>{inner}</i> : <Fragment key={j}>{inner}</Fragment>;
          })}
        </p>
      ))}
    </div>
  );
}

/** Colour identity pips: "UR" -> blue and red dots, named "Izzet". Colourless shows one grey dot. */
export function ColorPips({ colors, label = true }: { colors: string | string[] | null | undefined; label?: boolean }) {
  if (colors == null) return null;
  const c = sortColors(colors);
  const name = colorName(c);
  return (
    <span className="color-pips" title={name} aria-label={label ? name : undefined} role={label ? "img" : undefined}>
      {c ? c.split("").map((x) => <span key={x} className={`ms ms-dot ms-${x.toLowerCase()}`} title={COLOR_NAME[x as Color]} />)
        : <span className="ms ms-dot ms-c" />}
    </span>
  );
}
