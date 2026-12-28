import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { gameConfig } from "@/lib/games";
import { faqJsonLd, type FaqItem } from "@/lib/meta-faq";
import { MIN_MATCHES, MAX_RD } from "@/lib/ratings-bar";
import { DEFAULT_RATING } from "@/lib/glicko2";

export const revalidate = 86400;

// expected score for a rating gap, the same curve the ratings use for predictions
const expect = (gap: number) => Math.round(100 / (1 + 10 ** (-gap / 400)));

export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  return {
    title: `How ${c.name} ratings work`,
    description: `How the Endstep rating for ${c.name} players is worked out: Glicko-2 over sanctioned paper matches, what the ± means, and who gets listed.`,
    alternates: { canonical: `/${game}/ratings/how-it-works` },
  };
}

export default async function HowRatingsWork({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  if (!c.matches) notFound();
  const unit = c.unit;

  const faq: FaqItem[] = [
    { q: "What is the rating?",
      a: `A number for how strong a player has been in sanctioned paper ${c.name} matches. Everyone starts at ${DEFAULT_RATING}. Beat someone rated above you and you gain a lot; lose to someone rated below you and you drop a lot. Results against evenly matched players move it less.` },
    { q: "Is it Elo?",
      a: "It's Glicko-2, a newer version of the same idea used in chess. The difference is the ± next to every rating: how sure the system is. A player with few recent matches has a wide ±, so their rating moves faster until it settles." },
    { q: "What does the ± mean?",
      a: `Roughly the range the true rating probably sits in. ±40 is a well-known player; ±150 is a guess. The ± grows while a player is away from events and shrinks as they play.` },
    { q: "What counts?",
      a: `Every round of every sanctioned paper event we have round-by-round results for, Swiss and top cut. Byes don't count. Draws count as half a win. Online events don't count. The ${unit} a player brought makes no difference to the rating.` },
    { q: "When does it update?",
      a: "Once per event, after the event is imported. All of a player's rounds at one event are rated together, against opponents' ratings from before the event." },
    { q: "Who gets listed?",
      a: `Players with ${MIN_MATCHES} or more rated matches and a ± of ${MAX_RD} or less. Everyone else still has a rating; it isn't shown until it's reliable enough to rank.` },
    { q: "What does a gap of 100 or 200 points mean?",
      a: `It's the expected result between two players. 100 points apart, the higher rated player is expected to win about ${expect(100)}% of matches. 200 points, about ${expect(200)}%. 400 points, about ${expect(400)}%.` },
    { q: "What are rank moves and peak?",
      a: "The arrow next to a rank compares it with the board 30 days ago. Peak is the highest rating a player has reached while listed." },
    { q: "What's missing?",
      a: `Events without published round-by-round results aren't rated, so older events and smaller ones count less than they should. If an event is missing, it can be added on the wiki.` },
  ];

  return (
    <article className="prose" style={{ maxWidth: 760 }}>
      <p className="meta"><Link href={`/${game}/ratings`}>{c.name} ratings</Link></p>
      <h1>How ratings work</h1>
      {faq.map((f) => (
        <section key={f.q}>
          <h2>{f.q}</h2>
          <p>{f.a}</p>
        </section>
      ))}
      <h2>Example</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>Rating gap</th><th>Higher rated player wins</th></tr></thead>
        <tbody>
          {[0, 50, 100, 200, 300, 400].map((g) => <tr key={g}><td>{g}</td><td>{expect(g)}%</td></tr>)}
        </tbody>
      </table></div>
      <p className="meta">
        The calculation is open: <a href="https://github.com/cladds/endstep/blob/main/scripts/compute-ratings.ts">scripts/compute-ratings.ts</a>.
      </p>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd(faq)) }} />
    </article>
  );
}
