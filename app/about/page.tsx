import Link from "@/components/Link";
import { supabasePublic } from "@/lib/supabase/public";
import { fmtNum } from "@/lib/format";
import { must } from "@/lib/must";

export const revalidate = 3600;
export const metadata = {
  title: "About Endstep",
  description: "Endstep (endstep.wiki) is a free wiki of trading card game tournament results, decklists, meta and player earnings, edited by players.",
  alternates: { canonical: "/about" },
};

export default async function About() {
  const supabase = supabasePublic();
  const count = (t: string) => must(supabase.from(t).select("*", { count: "exact", head: true }).is("deleted_at", null), `about ${t}`);
  const [e, r, p, d] = await Promise.all([count("events"), count("results"), count("players"),
    must(supabase.from("results").select("*", { count: "exact", head: true }).is("deleted_at", null).not("deck", "is", null), "about counts")]);
  const n = (x: { count: number | null }) => fmtNum(x.count ?? 0);
  return (
    <article className="prose" style={{ maxWidth: 760 }}>
      <h1>About Endstep</h1>
      <p>
        <strong>Endstep</strong> (endstep.wiki) is a free, community-edited wiki of competitive trading card game results.
        It records who played in each tournament, where they finished, what they played and what they won, with a link to where every result was published.
        The name comes from the end step, the last step of a turn in many card games.
      </p>
      <h2>What's on it</h2>
      <ul>
        <li><Link href="/fab/events">Events</Link>: {n(e)} tournaments with standings, top cuts, prize payouts and coverage.</li>
        <li><Link href="/fab/players">Players</Link>: {n(p)} player pages with results, earnings, teams and head-to-head history.</li>
        <li><Link href="/fab/decks">Decklists</Link>: {n(d)} full decklists.</li>
        <li><Link href="/fab/meta">Meta</Link>: which heroes and decks are making top 8s and winning, by format and period.</li>
        <li><Link href="/fab/watch">Watch</Link>: official coverage and VODs, linked to the events they cover.</li>
      </ul>
      <p className="meta">{n(r)} results in total.</p>
      <h2>Games</h2>
      <p>
        Flesh and Blood is covered first and in the most depth, from 2019 to today. Pokémon TCG results come from Limitless. One Piece and Cyberpunk TCG are next.
      </p>
      <h2>Where the data comes from</h2>
      <p>
        Official event coverage and decklists, archived event pages, and results platforms such as Limitless. Imports run through the same edit history as
        community edits, and every result keeps its source link. Anyone can <Link href="/login">sign in with Discord</Link> and add or correct a result.
      </p>
      <h2>Independence</h2>
      <p>
        Endstep is independent. It is not affiliated with Legend Story Studios, The Pokémon Company, Bandai or any publisher. Some marketplace links earn a
        commission; see <Link href="/disclosure">affiliate links</Link>. The code is open on <a href="https://github.com/cladds/endstep">GitHub</a>.
      </p>
      <h2>Contact</h2>
      <p>
        Email <a href="mailto:contact@endstep.wiki">contact@endstep.wiki</a> or join the <a href="https://discord.gg/d7D7cJnJ53">Endstep Discord</a>.
      </p>
    </article>
  );
}
