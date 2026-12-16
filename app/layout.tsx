import type { Metadata } from "next";
import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import Logo from "@/components/Logo";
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
  openGraph: { images: ["/og.png"] },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();

  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="inner">
            <Link href="/" aria-label="Endstep home"><Logo size={40} /></Link>
            <nav>
              <Link href="/fab/events">Events</Link>
              <Link href="/fab/archetypes">Heroes</Link>
              <Link href="/players">Players</Link>
              <Link href="/moderation">Review</Link>
            </nav>
            {user ? <span className="meta" style={{ color: "var(--nav-off)" }}>Signed in</span> : <Link href="/login" className="btn">Sign in</Link>}
          </div>
        </header>
        <main>{children}</main>
        <footer>
          Endstep is an unofficial fan site, not affiliated with or endorsed by any game publisher.
          Content is community edited.
        </footer>
      </body>
    </html>
  );
}
