"use client";
import { useState } from "react";

/** Copies the page link (or opens the phone's share sheet). The link preview is the page's OG image. */
export default function ShareButton({ path, title }: { path: string; title: string }) {
  const [done, setDone] = useState(false);
  const go = async () => {
    const url = new URL(path, window.location.origin).toString();
    try {
      if (navigator.share && window.matchMedia("(pointer: coarse)").matches) await navigator.share({ title, url });
      else { await navigator.clipboard.writeText(url); setDone(true); setTimeout(() => setDone(false), 2000); }
    } catch { /* closed the share sheet */ }
  };
  return (
    <button type="button" className="ph-btn ph-share" onClick={go} aria-live="polite">
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1v8M3.5 4.5 7 1l3.5 3.5M1.5 8.5V13h11V8.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" /></svg>
      {done ? "Link copied" : "Share"}
    </button>
  );
}
