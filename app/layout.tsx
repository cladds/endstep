import type { Metadata } from "next";
import Link from "next/link";
import { supabaseServer } from "@/lib/supabase/server";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Endstep", template: "%s | Endstep" },
  description: "TCG results and history: who won what, playing what.",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const supabase = await supabaseServer();
  const { data: { user } } = await supabase.auth.getUser();

  return (
    <html lang="en">
      <body>
        <header>
          <Link href="/" className="brand">Endstep</Link>
          <nav>
            <Link href="/fab/events">Events</Link>
            <Link href="/fab/archetypes">Heroes</Link>
            <Link href="/players">Players</Link>
            <Link href="/moderation">Review</Link>
          </nav>
          {user ? <span className="meta">Signed in</span> : <Link href="/login">Sign in</Link>}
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
