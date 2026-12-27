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
  /** decklists live on this site and we store only the link (results.decklist_url) */
  listsOn?: string;
  /** legal and data credit lines the footer shows on this game's pages */
  notices?: string[];
  /** round-by-round match data exists, so ratings and matchups have something to show */
  matches?: boolean;
  /** Endstep Daily guessing game at /<game>/daily */
  daily?: boolean;
};

export const GAMES: Record<string, GameConfig> = {
  fab: {
    name: "Flesh and Blood", unit: "hero", units: "heroes",
    top: { label: "Worlds, Pro Tours and Callings", tiers: ["world_championship", "pro_tour", "calling"] },
    major: { label: "Major events", tiers: ["world_championship", "pro_tour", "nationals", "calling", "battle_hardened", "showdown"] },
    champions: [
      { tier: "world_championship", label: "World champions" }, { tier: "pro_tour", label: "Pro Tour champions" },
      { tier: "nationals", label: "National champions" }, { tier: "calling", label: "Calling champions" },
    ],
    intro: "Callings, Battle Hardened, Pro Tours, Nationals and Worlds, back to 2019.",
    matches: true,
    daily: true,
  },
  ptcg: {
    name: "Pokémon TCG", unit: "deck", units: "decks",
    top: { label: "Worlds, Internationals and Nationals", tiers: ["world_championship", "international", "national"] },
    major: { label: "Major events", tiers: ["world_championship", "international", "national", "regional", "special_event"] },
    champions: [
      { tier: "world_championship", label: "World champions" }, { tier: "international", label: "International champions" },
      { tier: "national", label: "National champions" }, { tier: "regional", label: "Regional champions" },
    ],
    intro: "Regionals, Internationals and Worlds.",
    listsOn: "Limitless",
  },
  mtg: {
    name: "Magic: The Gathering", unit: "archetype", units: "archetypes",
    top: { label: "Worlds and Pro Tours", tiers: ["world_championship", "pro_tour"] },
    major: { label: "Major events", tiers: ["world_championship", "pro_tour", "spotlight", "regional_championship"] },
    champions: [
      { tier: "world_championship", label: "World champions" }, { tier: "pro_tour", label: "Pro Tour champions" },
      { tier: "spotlight", label: "Spotlight Series champions" }, { tier: "regional_championship", label: "Regional champions" },
    ],
    intro: "Pro Tours, Worlds, Spotlight Series and Regional Championships.",
    notices: [
      "Endstep is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.",
      "Card data and images from Scryfall (scryfall.com). Card images are copyright Wizards of the Coast; Endstep is not produced by or endorsed by Scryfall.",
    ],
  },
  ygo: {
    name: "Yu-Gi-Oh! TCG", unit: "deck", units: "decks",
    top: { label: "Worlds, WCQs and YCS", tiers: ["world_championship", "wcq", "ycs"] },
    major: { label: "Major events", tiers: ["world_championship", "wcq", "ycs", "regional", "ots"] },
    champions: [
      { tier: "world_championship", label: "World champions" }, { tier: "wcq", label: "WCQ champions" }, { tier: "ycs", label: "YCS champions" },
    ],
    intro: "YCS, WCQs and Worlds, in Advanced and Genesys.",
    notices: [
      "Yu-Gi-Oh! is a trademark of Konami Digital Entertainment. Card names and text ©Studio Dice/SHUEISHA, TV TOKYO, KONAMI. Endstep is not produced by, endorsed by or affiliated with Konami.",
      "Card data from YGOPRODeck (ygoprodeck.com).",
    ],
  },
};

const FALLBACK: GameConfig = {
  name: "", unit: "deck", units: "decks",
  top: { label: "World Championships", tiers: ["world_championship"] },
  major: { label: "Major events", tiers: ["world_championship"] },
  champions: [{ tier: "world_championship", label: "World champions" }],
  intro: "",
};

export const gameConfig = (id: string): GameConfig => GAMES[id] ?? FALLBACK;
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/**
 * Column and heading word for what players brought, on pages that mix games (players, teams):
 * the game's own word when every row is one game ("Hero", "Archetype"), "Deck" when mixed.
 */
export function unitFor(gameIds: Iterable<string | null | undefined>, plural = false): string {
  const ids = [...new Set([...gameIds].filter(Boolean))] as string[];
  if (ids.length === 1) return cap(plural ? gameConfig(ids[0]).units : gameConfig(ids[0]).unit);
  return ids.length ? (plural ? "Decks" : "Deck") : (plural ? "Heroes" : "Hero");
}
