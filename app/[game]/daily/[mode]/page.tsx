import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { gameConfig } from "@/lib/games";
import { JsonLd, crumbs } from "@/lib/seo";
import { MODES, isMode } from "@/lib/daily";
import DailyGame from "@/components/daily/DailyGame";
import DeepCut from "@/components/daily/DeepCut";

// Static shell (ISR); the game runs in the browser and checks answers through /api/daily/*.
export const revalidate = 86400;
export const generateStaticParams = async () => [];

type Params = Promise<{ game: string; mode: string }>;
const TABS: [string, string][] = [["deepcut", "Deep Cut"], ...Object.entries(MODES).map(([m, c]): [string, string] => [m, c.label])];
const DESC: Record<string, (name: string) => string> = {
  deepcut: (g) => `7 ${g} prompts a day, 25 seconds each. Name a hero, player, card or country; the rarer your right answer, the more it scores.`,
  card: (g) => `Guess today's ${g} card in 8 tries. Each guess shows its class, type, pitch, cost, power, defense, set and rarity against the answer.`,
  art: (g) => `Name today's ${g} card from a close crop of its art. 6 guesses; the crop widens after each miss.`,
  champion: (g) => `Name the ${g} major winner in 8 tries, from their country, hero, year, event and record.`,
};
const ok = (m: string) => m === "deepcut" || isMode(m);
const label = (m: string) => TABS.find(([k]) => k === m)?.[1] ?? m;

export async function generateMetadata({ params }: { params: Params }) {
  const { game, mode } = await params;
  if (!ok(mode)) return {};
  const c = gameConfig(game);
  return {
    title: mode === "deepcut" ? `Deep Cut: ${c.name} daily trivia` : `Endstep Daily ${label(mode).toLowerCase()}: ${c.name}`,
    description: DESC[mode](c.name),
    alternates: { canonical: `/${game}/daily/${mode}` },
  };
}

export default async function DailyMode({ params }: { params: Params }) {
  const { game, mode } = await params;
  const c = gameConfig(game);
  if (!c.daily || !ok(mode)) notFound();
  return (
    <>
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Daily", `/${game}/daily`], [label(mode), `/${game}/daily/${mode}`]])} />
      <nav className="dl-tabs" aria-label="Daily modes">
        <Link href={`/${game}/daily`}>All modes</Link>
        {TABS.map(([m, l]) => (
          <Link key={m} href={`/${game}/daily/${m}`} className={m === mode ? "on" : undefined} aria-current={m === mode ? "page" : undefined}>{l}</Link>
        ))}
      </nav>
      <h1>{mode === "deepcut" ? "Deep Cut" : `Daily ${label(mode).toLowerCase()}`}</h1>
      {mode === "deepcut" ? <DeepCut game={game} /> : <DailyGame game={game} mode={mode as keyof typeof MODES} />}
    </>
  );
}
