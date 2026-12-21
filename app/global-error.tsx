"use client";

// Last resort when the root layout itself fails: no site CSS is available here, so styles are inline.
export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#111214", color: "#EDEDED", fontFamily: "system-ui, sans-serif" }}>
        <div style={{ maxWidth: 560, margin: "15vh auto", padding: "0 24px" }}>
          <p style={{ color: "#E5262E", fontWeight: 800, letterSpacing: "0.08em", textTransform: "uppercase", margin: 0 }}>Endstep</p>
          <h1 style={{ fontSize: 32, margin: "8px 0 12px" }}>The site didn&apos;t load</h1>
          <p style={{ color: "#A3A3A3" }}>Something went wrong on our side. It usually works on a second try.</p>
          <button type="button" onClick={() => reset()} style={{ background: "#E5262E", color: "#fff", border: 0, borderRadius: 6, padding: "10px 18px", fontWeight: 700, cursor: "pointer" }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
