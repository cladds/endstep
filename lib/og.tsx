// Shared bits for generated share images (1200x630): fonts, colours and the frame with the logo.
// Satori needs flex layout on every element with more than one child, and TTF/WOFF fonts.
import type { ReactNode } from "react";
import { MARK_PATH } from "@/components/Logo";

export const OG_SIZE = { width: 1200, height: 630 };
// a day at the CDN (durable: shared by every edge node), then served stale for a month while it
// re-renders in the background; results rarely change after an event
export const OG_CACHE = { "cache-control": "public, max-age=86400", "netlify-cdn-cache-control": "public, durable, s-maxage=86400, stale-while-revalidate=2592000" };
export const C = { red: "#E5262E", champion: "#FFD23F", black: "#111214", table: "#F2F2F4", slate: "#5B616B", rule: "#2A2C30", off: "#A3A8B0", white: "#FFFFFF" };

// Google Fonts serves TTF to clients that don't advertise woff2 support.
async function font(family: string, weight: number, italic = false) {
  const css = await (await fetch(`https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}:${italic ? "ital," : ""}wght@${italic ? "1," : ""}${weight}`, { cache: "force-cache" })).text();
  const url = css.match(/src: url\((.+?)\) format\('(?:truetype|opentype)'\)/)?.[1];
  if (!url) throw new Error(`font ${family} ${weight}`);
  return (await fetch(url, { cache: "force-cache" })).arrayBuffer();
}
export async function ogFonts() {
  const [display, bold, body] = await Promise.all([font("Barlow Condensed", 800, true), font("Barlow Condensed", 700), font("Barlow", 500)]);
  return [
    { name: "Display", data: display, weight: 800 as const, style: "italic" as const },
    { name: "Condensed", data: bold, weight: 700 as const, style: "normal" as const },
    { name: "Body", data: body, weight: 500 as const, style: "normal" as const },
  ];
}

export function Frame({ children, kicker, url }: { children: ReactNode; kicker?: string; url?: boolean }) {
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: C.black, color: C.white, padding: "44px 56px", fontFamily: "Body" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <svg width={40} height={40} viewBox="0 0 40 40"><path transform="rotate(12 20 20)" d={MARK_PATH} fill={C.red} /></svg>
          <span style={{ fontFamily: "Display", fontSize: 34, letterSpacing: 1 }}>ENDSTEP</span>
          {url && <span style={{ fontFamily: "Condensed", fontSize: 22, letterSpacing: 1, color: C.off, marginLeft: 6 }}>endstep.wiki</span>}
        </div>
        {kicker && <span style={{ fontFamily: "Condensed", fontSize: 22, letterSpacing: 2, color: C.off, textTransform: "uppercase" }}>{kicker}</span>}
      </div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, marginTop: 24 }}>{children}</div>
    </div>
  );
}

/** Card art as a PNG data URL (the renderer can't read WebP, which FaB images use). Null on any failure. */
export async function art(url: string | null | undefined, width = 360): Promise<string | null> {
  if (!url) return null;
  try {
    const r = await fetch(url, { cache: "force-cache" });
    if (!r.ok) return null;
    const sharp = (await import("sharp")).default;
    const png = await sharp(Buffer.from(await r.arrayBuffer())).resize({ width }).png().toBuffer();
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    return null;
  }
}
export const fit = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
