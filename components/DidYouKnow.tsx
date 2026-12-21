import Link from "next/link";
import { factsFor } from "@/lib/facts-cache";
import { pickDaily, type FactScope } from "@/lib/facts";
import "@/app/[game]/facts/facts.css";

// One to three facts about a player, hero, event or whole game, linking to the page that proves each.
// The pick changes once a day and is the same all day, so cached pages stay stable.
//   <DidYouKnow scope="player" id={player.id} />
//   <DidYouKnow scope="game" id={game} game={game} />
export default async function DidYouKnow({ scope, id, game, count = 2, skip = [] }: { scope: FactScope; id: string; game?: string; count?: number; skip?: string[] }) {
  // skip: fact kinds the page already shows elsewhere (the event callouts)
  const all = (await factsFor(scope, id)).filter((f) => !skip.includes(f.kind));
  const facts = pickDaily(all, Math.min(Math.max(count, 1), 3), `${scope}:${id}`);
  if (!facts.length) return null;
  return (
    <aside className="dyk" aria-label="Did you know">
      <div className="dyk-head">
        <span className="label">Did you know</span>
        {scope === "game" && game && <Link className="meta" href={`/${game}/facts`}>More facts</Link>}
      </div>
      <ul className="dyk-list">
        {facts.map((f) => <li key={f.key}><Link href={f.href}>{f.text}</Link></li>)}
      </ul>
    </aside>
  );
}
