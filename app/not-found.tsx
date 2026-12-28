import Link from "@/components/Link";
import HeaderSearch from "@/components/HeaderSearch";

export const metadata = { title: "Not found", robots: { index: false } };

export default function NotFound() {
  return (
    <div className="status-page">
      <p className="status-code">404</p>
      <h1>Nothing here</h1>
      <p>The link may be old, or the page was merged into another one. Try a search.</p>
      <div className="status-search"><HeaderSearch /></div>
      <p className="status-actions">
        <Link href="/fab">Flesh and Blood</Link>
        <Link href="/ptcg">Pokémon</Link>
        <Link href="/events">Event calendar</Link>
        <Link href="/fab/players">Players</Link>
      </p>
    </div>
  );
}
