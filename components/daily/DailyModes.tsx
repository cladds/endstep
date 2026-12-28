"use client";
import Link from "@/components/Link";
import { useEffect, useState } from "react";
import { MODES, liveStreak, validSave, type Mode } from "@/lib/daily";
import { PROMPTS, SECONDS, MAX_SCORE, validDeepStats, validRun, type DeepStats } from "@/lib/deepcut";
import { readStats, saveKey, useToday } from "@/components/daily/DailyGame";

const BLURB: Record<Mode, string> = {
  card: "Name the card. Each guess shows how close its stats are.",
  art: "Name the card from a crop of its art. The crop widens after each miss.",
  champion: "Name the player who won a major. The clues come from their biggest win.",
};
// little tile strips that say what each mode looks like, drawn in the game's own colours
const STRIP: Record<Mode, string[]> = {
  card: ["miss", "near", "hit", "miss", "hit"],
  art: ["miss", "miss", "hit"],
  champion: ["near", "hit", "miss", "hit"],
};

type Status = { text: string; done: boolean; streak: number };
const get = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? "null") as T | null; } catch { return null; } };

/** Deep Cut first and biggest, then the three guessing modes, each with how today's puzzle is going here. */
export default function DailyModes({ game }: { game: string }) {
  const today = useToday();
  const [status, setStatus] = useState<Partial<Record<Mode | "deepcut", Status>>>({});
  const n = today?.n;
  useEffect(() => {
    if (n == null) return;
    const out: Partial<Record<Mode | "deepcut", Status>> = {};
    for (const m of Object.keys(MODES) as Mode[]) {
      const saved = get<{ n: number; rows: unknown[]; done: boolean; won: boolean }>(saveKey(game, m));
      const s = validSave(saved, m) ? saved : null;
      const streak = liveStreak(readStats(game, m), n);
      if (s?.n !== n || !s.rows.length) out[m] = { text: "Not played", done: false, streak };
      else if (!s.done) out[m] = { text: `${s.rows.length} of ${MODES[m].max} guesses`, done: false, streak };
      else out[m] = { text: s.won ? `Solved in ${s.rows.length}` : "Missed", done: true, streak };
    }
    const run = get<{ n: number; phase: string; results: { score: number }[] }>(`endstep-daily:${game}:deepcut`);
    const d = validRun(run) ? run : null;
    const dst = get<DeepStats>(`endstep-daily-stats:${game}:deepcut`);
    const ds = validDeepStats(dst) ? dst : null;
    const total = d?.results.reduce((t, r) => t + r.score, 0) ?? 0;
    out.deepcut = {
      text: d?.n !== n || d.phase === "intro" ? "Not played" : d.phase === "done" ? `${total} / ${PROMPTS * MAX_SCORE}` : `${d.results.length} of ${PROMPTS} done`,
      done: d?.n === n && d.phase === "done", streak: ds && ds.last >= n - 1 ? ds.streak : 0,
    };
    setStatus(out);
  }, [n, game]);
  const dc = status.deepcut;
  return (
    <>
      <p className="dl-bar dl-bar-top">
        <span className="dl-num">{today ? `#${today.n}` : "\u00a0"}</span>
        <span className="dl-next">New puzzles in <b>{today?.left ?? "--:--:--"}</b></span>
      </p>
      <Link href={`/${game}/daily/deepcut`} className={`dl-feature${dc?.done ? " done" : ""}`}>
        <span className="dl-feature-tag">New</span>
        <span className="dl-feature-name">Deep Cut</span>
        <span className="dl-feature-facts"><b>{PROMPTS}</b> prompts<b>{SECONDS}</b> seconds<b>{PROMPTS * MAX_SCORE}</b> points</span>
        <span className="dl-feature-blurb">Name a hero, player, card or country that fits. Any right answer scores; the rarer it is in our results, the more it&apos;s worth.</span>
        <span className="dl-feature-foot">
          <span className="dl-feature-cta">{dc?.done ? "See today's score" : dc && dc.text !== "Not played" ? "Carry on" : "Play"}</span>
          <span>{dc?.text ?? "\u00a0"}</span>
          {dc?.streak ? <span>Streak {dc.streak}</span> : null}
        </span>
      </Link>
      <div className="dl-modes">
        {(Object.keys(MODES) as Mode[]).map((m) => {
          const s = status[m];
          return (
            <Link key={m} href={`/${game}/daily/${m}`} className={`dl-mode${s?.done ? " done" : ""}`}>
              <span className="dl-mode-strip" aria-hidden="true">{STRIP[m].map((t, i) => <i key={i} className={`dl-${t}`} />)}</span>
              <span className="dl-mode-name">{MODES[m].label}</span>
              <span className="dl-mode-blurb">{BLURB[m]}</span>
              <span className="dl-mode-foot">
                <span>{s?.text ?? "\u00a0"}</span>
                {s?.streak ? <span>Streak {s.streak}</span> : null}
              </span>
            </Link>
          );
        })}
      </div>
    </>
  );
}
