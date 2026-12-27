import { notFound } from "next/navigation";
import { gameConfig } from "@/lib/games";
import { JsonLd, crumbs } from "@/lib/seo";
import DailyModes from "@/components/daily/DailyModes";

// Static shell: the puzzle number, countdown and progress are worked out in the browser.
export const revalidate = 86400;
export const generateStaticParams = async () => [];

export async function generateMetadata({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  return {
    title: `Endstep Daily: ${c.name}`,
    description: `A new ${c.name} puzzle every day at 00:00 UTC. Guess the card from its stats or its art, or name the player who won a major.`,
    alternates: { canonical: `/${game}/daily` },
  };
}

export default async function Daily({ params }: { params: Promise<{ game: string }> }) {
  const { game } = await params;
  const c = gameConfig(game);
  if (!c.daily) notFound();
  return (
    <>
      <JsonLd data={crumbs([[c.name, `/${game}`], ["Daily", `/${game}/daily`]])} />
      <h1>Endstep Daily</h1>
      <DailyModes game={game} />
    </>
  );
}
