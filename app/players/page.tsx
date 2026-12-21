import { redirect } from "next/navigation";
import { gamesList, safe } from "@/lib/summary";

// The directory is per game now (app/[game]/players). Old links and searches land on the first
// live game's list, filters kept.
export const dynamic = "force-dynamic";

export default async function Players({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const games = await safe(gamesList, [], "games");
  const game = games.find((g) => g.is_active)?.id ?? "fab";
  const qs = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string")).toString();
  redirect(`/${game}/players${qs ? `?${qs}` : ""}`);
}
