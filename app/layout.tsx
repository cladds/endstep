import Analytics from "@/components/Analytics";
import type { Metadata } from "next";
import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import Logo from "@/components/Logo";
import { SOCIAL } from "@/lib/site";
import { isStaff } from "@/lib/staff";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-condensed/800.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Endstep", template: "%s | Endstep" },
  description: "TCG results and history. Who made the cut, what they played.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki"),
  openGraph: { images: ["/og.png"], siteName: "Endstep", type: "website" },
  twitter: { card: "summary_large_image" },
  // Google Search Console: set GOOGLE_SITE_VERIFICATION to the content value Google gives you
  verification: process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : undefined,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();
  const staff = user ? await isStaff() : false;

  return (
    <html lang="en">
      <head>
        {/* TCGplayer affiliate (Impact) site verification */}
        <meta name="impact-site-verification" {...({ value: "d5b39373-7b2a-4a80-a73c-7d8b697ce7da" } as object)} content="d5b39373-7b2a-4a80-a73c-7d8b697ce7da" />
      </head>
      <body>
        <header className="site-header">
          <div className="inner">
            <Link href="/" aria-label="Endstep home"><Logo size={40} /></Link>
            <nav>
              <Link href="/fab/events">Events</Link>
              <Link href="/fab/archetypes">Heroes</Link>
              <Link href="/fab/decks">Decks</Link>
              <Link href="/fab/meta">Meta</Link>
              <Link href="/fab/champions">Champions</Link>
              <Link href="/players">Players</Link>
              <Link href="/teams">Teams</Link>
              {staff && <Link href="/moderation">Review</Link>}
            </nav>
            {user ? <span className="meta" style={{ color: "var(--nav-off)" }}>Signed in</span> : <Link href="/login" className="btn">Sign in</Link>}
          </div>
        </header>
        <main>{children}</main>
        <footer>
          {SOCIAL.length > 0 && (
            <p style={{ display: "flex", gap: 16, flexWrap: "wrap", margin: "0 0 8px" }}>
              {SOCIAL.map((s) => (
                <a key={s.name} href={s.url} rel="me noopener" target="_blank">{s.name} {s.handle}</a>
              ))}
            </p>
          )}
          Endstep is an unofficial fan site, not affiliated with or endorsed by any game publisher.
          Results are added and checked by players.{" "}<a href="/disclosure">Affiliate links</a>.
        </footer>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "Organization",
              name: "Endstep",
              url: "https://endstep.wiki",
              logo: "https://endstep.wiki/og.png",
              sameAs: SOCIAL.map((s) => s.url),
            }),
          }}
        />
        <Analytics />
      </body>
    </html>
  );
}
