"use client";
import { useEffect, useState } from "react";

// Cycles system -> light -> dark. The choice lives in localStorage ("theme") and on
// <html data-theme>; the inline script in app/layout.tsx applies it before first paint.
// Which icon shows is pure CSS off data-theme, so server HTML never mismatches.
type Mode = "system" | "light" | "dark";
const NEXT: Record<Mode, Mode> = { system: "light", light: "dark", dark: "system" };
const LABEL: Record<Mode, string> = { system: "System", light: "Light", dark: "Dark" };
const THEME_COLOR = { light: "#111214", dark: "#070809" };

function read(): Mode {
  const t = document.documentElement.getAttribute("data-theme");
  return t === "light" || t === "dark" ? t : "system";
}

function apply(mode: Mode) {
  const root = document.documentElement;
  try {
    if (mode === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", mode);
  } catch {}
  if (mode === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", mode);
  // keep the browser bar in step with an explicit choice; system restores the media-keyed metas
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    if (m.dataset.media === undefined) { m.dataset.media = m.media; m.dataset.color = m.content; }
    m.media = mode === "system" ? m.dataset.media : "";
    m.content = mode === "system" ? m.dataset.color ?? m.content : THEME_COLOR[mode];
  });
}

export default function ThemeToggle() {
  const [mode, setMode] = useState<Mode>("system");
  useEffect(() => {
    const m = read();
    setMode(m);
    if (m !== "system") apply(m);
  }, []);

  const next = NEXT[mode];
  return (
    <button
      type="button"
      className="theme-toggle"
      aria-label={`Theme: ${LABEL[mode]}. Switch to ${LABEL[next].toLowerCase()}`}
      title={`Theme: ${LABEL[mode]}`}
      onClick={() => { apply(next); setMode(next); }}
    >
      <svg className="ti ti-system" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="7.5" fill="none" stroke="currentColor" strokeWidth="2" />
        <path d="M10 2.5a7.5 7.5 0 0 1 0 15z" fill="currentColor" />
      </svg>
      <svg className="ti ti-light" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="4" fill="currentColor" />
        <path d="M10 1v3M10 16v3M1 10h3M16 10h3M3.6 3.6l2.1 2.1M14.3 14.3l2.1 2.1M3.6 16.4l2.1-2.1M14.3 5.7l2.1-2.1" stroke="currentColor" strokeWidth="2" />
      </svg>
      <svg className="ti ti-dark" viewBox="0 0 20 20" aria-hidden="true">
        <path d="M16.5 12.6A7.5 7.5 0 0 1 7.4 3.5a7.5 7.5 0 1 0 9.1 9.1z" fill="currentColor" />
      </svg>
      <span className="tt-text" aria-hidden="true">
        Theme: <span className="ti ti-system">System</span><span className="ti ti-light">Light</span><span className="ti ti-dark">Dark</span>
      </span>
    </button>
  );
}
