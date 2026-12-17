// Per-game wording and tier groupings, so shared pages don't assume Flesh and Blood.
export type GameConfig = {
  name: string;
  /** what a player brings: "hero" or "deck" */
  unit: string;
  units: string;
  /** tier sets for the meta page and hub: biggest events, and everything sanctioned above locals */
  top: { label: string; tiers: string[] };
  major: { label: string; tiers: string[] };
  /** champion sections, biggest first */
  champions: { tier: string; label: string }[];
  intro: string;
};

export const GAMES: Record<string, GameConfig> = {
  fab: {
    name: "Flesh and Blood", unit: "hero", units: "heroes",
    top: { label: "Worlds, Pro Tours and Callings", tiers: ["world_championship", "pro_tour", "calling"] },
    major: { label: "Major events", tiers: ["world_championship", "pro_tour", "nationals", "calling", "battle_hardened", "showdown"] },
    champions: [
      { tier: "world_championship", label: "World Champions" }, { tier: "pro_tour", label: "Pro Tour champions" },
      { tier: "nationals", label: "National champions" }, { tier: "calling", label: "Calling champions" },
    ],
    intro: "Results from Callings, Battle Hardened, Pro Tours, Nationals and Worlds: who placed, which hero they played, and their decklists.",
  },
  ptcg: {
    name: "Pokémon TCG", unit: "deck", units: "decks",
    top: { label: "Worlds, Internationals and Nationals", tiers: ["world_championship", "international", "national"] },
    major: { label: "Major events", tiers: ["world_championship", "international", "national", "regional", "special_event"] },
    champions: [
      { tier: "world_championship", label: "World Champions" }, { tier: "international", label: "International champions" },
      { tier: "national", label: "National champions" }, { tier: "regional", label: "Regional champions" },
    ],
    intro: "Results from Regionals, Internationals and Worlds: who placed, which deck they played, and links to their lists.",
  },
};

const FALLBACK: GameConfig = {
  name: "", unit: "deck", units: "decks",
  top: { label: "World Championships", tiers: ["world_championship"] },
  major: { label: "Major events", tiers: ["world_championship"] },
  champions: [{ tier: "world_championship", label: "World Champions" }],
  intro: "",
};

export const gameConfig = (id: string): GameConfig => GAMES[id] ?? FALLBACK;
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
