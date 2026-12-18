import Analytics from "@/components/Analytics";
import GameNav from "@/components/GameNav";
import HeaderSearch from "@/components/HeaderSearch";
import type { Metadata } from "next";
import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import Logo from "@/components/Logo";
import { CONTACT_EMAIL, SOCIAL } from "@/lib/site";
import { isStaff } from "@/lib/staff";
import "@fontsource/barlow/400.css";
import "@fontsource/barlow/500.css";
import "@fontsource/barlow/600.css";
import "@fontsource/barlow-condensed/700.css";
import "@fontsource/barlow-condensed/800.css";
import "@fontsource/barlow-condensed/800-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Endstep: the TCG results wiki", template: "%s | Endstep" },
  description: "Endstep (endstep.wiki) is a free, community-edited wiki of trading card game tournament results: winners, top 8 decklists, hero and deck meta, player earnings and coverage. Flesh and Blood first, Pokémon next.",
  applicationName: "Endstep",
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
  const { data: games } = await supabase.from("games").select("id, name, archetype_label, is_active").order("is_active", { ascending: false }).order("name");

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
            <GameNav games={games ?? []} staff={staff} />
            <HeaderSearch />
            {user ? <span className="signed-in">Signed in</span> : <Link href="/login" className="btn">Sign in</Link>}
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
          <p className="footer-shop">
            <a href={`/go?m=tcgplayer&u=${encodeURIComponent("https://www.tcgplayer.com/search/flesh-and-blood-tcg/product")}&from=footer`} rel="sponsored nofollow" data-umami-event="shop-footer">Shop cards on TCGplayer</a>
          </p>
          <p>
            Endstep is an unofficial fan site and is not affiliated with or endorsed by any game publisher.
            Flesh and Blood&trade; is a trademark of Legend Story Studios&reg;. Pok&eacute;mon is a trademark of Nintendo, Creatures and GAME FREAK.
            Card names and images are &copy; their respective owners. Results are added and checked by players.
          </p>
          <p className="footer-links">
            <a href="/disclosure">Affiliate links</a>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
            <a href="/events">Event calendar</a>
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
