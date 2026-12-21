// Top cut bracket for the event page. Pure, no "@/" imports, so lib/bracket.test.ts runs under node.
// Two sources: real top-cut matches (stage "top_cut"), laid out as a tree from the final backwards,
// or, with no matches, the placings (1st/2nd, 3rd-4th, 5th-8th) grouped by the round each player went out in.

export type CutMatch = {
  id: string; round: number | null; player_a: string | null; player_b: string | null;
  winner: string | null; result: string | null; score?: string | null;
};
export type BracketRound<M> = { label: string; matches: M[] };
export type MatchBracket<M> = { rounds: BracketRound<M>[]; tree: boolean; size: number };

/** "Final", "Semifinals", "Quarterfinals", "Round of 16", counted from the last round. */
export const roundLabel = (fromEnd: number) =>
  ["Final", "Semifinals", "Quarterfinals"][fromEnd] ?? `Round of ${2 ** (fromEnd + 1)}`;

/** Who won a match: the winner column, else the a/b result. */
export const matchWinner = (m: CutMatch): string | null =>
  m.winner ?? (m.result === "a" ? m.player_a : m.result === "b" ? m.player_b : null);

/**
 * Rounds of a top cut, final last. When every player in a round can be traced back to exactly one
 * match in the round before, the matches are ordered so pairs feed the next round (tree: true) and
 * the page can draw connectors. Otherwise each round keeps its stored order and tree is false.
 */
export function bracketFromMatches<M extends CutMatch>(all: M[]): MatchBracket<M> | null {
  const ms = all.filter((m) => m.round != null && m.result !== "bye" && m.player_a && m.player_b);
  if (!ms.length) return null;
  const nums = [...new Set(ms.map((m) => m.round as number))].sort((a, b) => a - b);
  const byRound = nums.map((n) => ms.filter((m) => m.round === n));
  const label = (i: number) => roundLabel(nums.length - 1 - i);
  const plain = (): MatchBracket<M> => ({
    rounds: byRound.map((matches, i) => ({ label: label(i), matches })), tree: false, size: byRound[0].length * 2,
  });

  const last = byRound[byRound.length - 1];
  if (last.length !== 1) return plain();
  const ordered: M[][] = [last];
  for (let r = byRound.length - 2; r >= 0; r--) {
    const pool = [...byRound[r]];
    const next: M[] = [];
    for (const m of ordered[0]) {
      for (const p of [m.player_a, m.player_b]) {
        const i = pool.findIndex((x) => x.player_a === p || x.player_b === p);
        if (i < 0) return plain();
        next.push(pool.splice(i, 1)[0]);
      }
    }
    if (pool.length) return plain();
    ordered.unshift(next);
  }
  return { rounds: ordered.map((matches, i) => ({ label: label(i), matches })), tree: true, size: ordered[0].length * 2 };
}

export type PlacingGroup<R> = { label: string; rows: R[] };

/**
 * The top 8 grouped by where each player went out, for events with no top-cut matches:
 * Quarterfinals (5th-8th), Semifinals (3rd-4th), Final (1st then 2nd). Nothing unless there is a 1st.
 * Says nothing about who played whom.
 */
export function placingGroups<R extends { placement: number | null }>(rows: R[]): PlacingGroup<R>[] {
  const at = (lo: number, hi: number) => rows.filter((r) => r.placement != null && r.placement >= lo && r.placement <= hi)
    .sort((a, b) => (a.placement as number) - (b.placement as number));
  const final = at(1, 2);
  if (!final.some((r) => r.placement === 1)) return [];
  const groups = [
    { label: "Quarterfinals", rows: at(5, 8) },
    { label: "Semifinals", rows: at(3, 4) },
    { label: "Final", rows: final },
  ];
  return groups.filter((g) => g.rows.length > 0);
}
