import GameNotices from "@/components/GameNotices";
import Analytics from "@/components/Analytics";
import GameNav from "@/components/GameNav";
import HeaderSearch from "@/components/HeaderSearch";
import type { Metadata, Viewport } from "next";
import Link from "@/components/Link";
import { gamesList, safe } from "@/lib/summary";
import HeaderAuth from "@/components/HeaderAuth";
import Logo from "@/components/Logo";
import Ticker from "@/components/Ticker";
import { Suspense } from "react";
import MobileMenu from "@/components/MobileMenu";
import ThemeToggle from "@/components/ThemeToggle";
import { CONTACT_EMAIL, SOCIAL } from "@/lib/site";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-condensed/800.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Endstep: the TCG results wiki", template: "%s | Endstep" },
  description: "Trading card game tournament results: winners, top 8 decklists, hero and deck meta, player earnings and coverage. Flesh and Blood and Pokémon, edited by players.",
  applicationName: "Endstep",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki"),
  openGraph: { images: ["/og.png"], siteName: "Endstep", type: "website" },
  twitter: { card: "summary_large_image" },
  alternates: { types: { "application/rss+xml": [{ url: "/news/feed.xml", title: "Endstep TCG news" }] } },
  // Google Search Console: set GOOGLE_SITE_VERIFICATION to the content value Google gives you
  verification: process.env.GOOGLE_SITE_VERIFICATION ? { google: process.env.GOOGLE_SITE_VERIFICATION } : undefined,
};

// Both schemes: the browser bar matches the header (black in light, ink in dark).
export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#111214" },
    { media: "(prefers-color-scheme: dark)", color: "#070809" },
  ],
};

// Runs before first paint: applies a stored light/dark choice. No stored choice = follow the
// system via CSS. Pages are ISR, so this has to happen in the browser, not from a cookie.
const THEME_SCRIPT = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // no cookies here: reading the session would make every page dynamic (a function run per view).
  // Signed-in bits (Sign in link, staff links) resolve in the browser instead.
  // cached: every render of every page needs it
  const games = await safe(gamesList, [], "games list");

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        {/* TCGplayer affiliate (Impact) site verification */}
        <meta name="impact-site-verification" {...({ value: "d5b39373-7b2a-4a80-a73c-7d8b697ce7da" } as object)} content="d5b39373-7b2a-4a80-a73c-7d8b697ce7da" />
      </head>
      <body>
        <header className="site-header">
          <div className="inner">
            <Link href="/" aria-label="Endstep home"><Logo size={40} /></Link>
            <MobileMenu>
              <GameNav games={games ?? []} />
              <HeaderSearch hidden={(games ?? []).filter((g) => !g.is_active).map((g) => g.id)} />
              <HeaderAuth />
              <ThemeToggle />
            </MobileMenu>
          </div>
        </header>
        <Suspense fallback={null}>
          {/* live games only: hidden previews must not appear in the page source */}
          <Ticker games={(games ?? []).filter((g) => g.is_active).map((g) => g.id)} active={(games ?? []).filter((g) => g.is_active).map((g) => g.id)} />
        </Suspense>
        <main>{children}</main>
        <footer>
          {SOCIAL.length > 0 && (
            <p style={{ display: "flex", gap: 16, flexWrap: "wrap", margin: "0 0 8px" }}>
              {SOCIAL.map((s) => (
                <a key={s.name} href={s.url} rel="me noopener" target="_blank">{s.name} {s.handle}</a>
              ))}
            </p>
          )}
          <p className="footer-shop">
            <a href={`/go?m=tcgplayer&u=${encodeURIComponent("https://www.tcgplayer.com/search/flesh-and-blood-tcg/product")}&from=footer`} rel="sponsored nofollow" data-umami-event="shop-footer">Shop cards on TCGplayer</a>
          </p>
          <p>
            Endstep is an unofficial fan site and is not affiliated with or endorsed by any game publisher.
            Endstep is in no way affiliated with Legend Story Studios. Legend Story Studios&reg;, Flesh and Blood&trade;, and set names are trademarks of Legend Story Studios.
            Flesh and Blood characters, cards, logos, and art are property of Legend Story Studios; card images and art &copy; Legend Story Studios.
            Pok&eacute;mon is a trademark of Nintendo, Creatures and GAME FREAK.
            Other card names and images are &copy; their respective owners. Results are added and checked by players.
          </p>
          <GameNotices />
          <p className="footer-links">
            <a href="/disclosure">Affiliate links</a>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
            <a href="/events">Event calendar</a>
            <a href="/news">News</a>
            <a href="/about">About</a>
            <a href={`mailto:${CONTACT_EMAIL}`}>Contact</a>
            <a href="https://github.com/cladds/endstep">Source code</a>
          </p>
        </footer>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            // Tells search engines and AI answer engines what "Endstep" is, separate from the
            // Magic: The Gathering end step and unrelated apps with the same name.
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@graph": [
                {
                  "@type": "Organization", "@id": "https://endstep.wiki/#org",
                  name: "Endstep", alternateName: ["endstep.wiki", "Endstep Wiki"], url: "https://endstep.wiki",
                  logo: "https://endstep.wiki/og.png",
                  description: "Community-edited wiki of trading card game tournament results, decklists, meta and player earnings.",
                  sameAs: ["https://github.com/cladds/endstep", ...SOCIAL.map((s) => s.url)],
                  email: CONTACT_EMAIL,
                },
                {
                  "@type": "WebSite", "@id": "https://endstep.wiki/#site",
                  name: "Endstep", alternateName: "endstep.wiki", url: "https://endstep.wiki", publisher: { "@id": "https://endstep.wiki/#org" },
                  description: "TCG tournament results wiki: Flesh and Blood events, winners, decklists, hero meta and player winnings.",
                  inLanguage: "en",
                  potentialAction: { "@type": "SearchAction", target: "https://endstep.wiki/search?q={search_term_string}", "query-input": "required name=search_term_string" },
                },
              ],
            }),
          }}
        />
        <Analytics />
      </body>
    </html>
  );
}
