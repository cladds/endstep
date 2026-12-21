"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";

export const ROUND_SELECT =
  "id, round, table_no, player_a, player_b, winner, result, " +
  "pa:players!matches_player_a_fkey(slug, name), pb:players!matches_player_b_fkey(slug, name), " +
  "ha:archetypes!matches_archetype_a_fkey(slug, name), hb:archetypes!matches_archetype_b_fkey(slug, name)";

type Round = { n: number; label: string };

// Round picker for an event. The page (cached at the CDN) renders the last round; other rounds load
// straight from Supabase in the browser so ?round=N never needs a server render.
export default function EventRounds({ game, eventId, rounds, initialRound, initialPairings }: {
  game: string; eventId: string; rounds: Round[]; initialRound: number; initialPairings: any[];
}) {
  const [round, setRound] = useState(initialRound);
  const [pairings, setPairings] = useState<any[]>(initialPairings);

  const pick = async (n: number, push = true) => {
    setRound(n);
    if (push) {
      const u = new URL(window.location.href);
      u.searchParams.set("round", String(n));
      window.history.replaceState(window.history.state, "", u.pathname + u.search + "#rounds");
    }
    if (n === initialRound) { setPairings(initialPairings); return; }
    const { data } = await supabaseBrowser().from("matches").select(ROUND_SELECT).eq("event_id", eventId).eq("round", n).is("deleted_at", null)
      .order("table_no", { ascending: true, nullsFirst: false }).order("id");
    setPairings(data ?? []);
  };

  // old shared links: /events/x?round=3
  useEffect(() => {
    const wanted = Number(new URLSearchParams(window.location.search).get("round"));
    if (wanted && wanted !== initialRound && rounds.some((r) => r.n === wanted)) pick(wanted, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <nav className="chips rounds" aria-label="Round">
        {rounds.map((r) => (
          <a key={r.n} href="#rounds" rel="nofollow" onClick={(e) => { e.preventDefault(); pick(r.n); }} className={r.n === round ? "chip on" : "chip"}>{r.label}</a>
        ))}
      </nav>
      <div className="table-wrap">
        <table className="pairings">
          <thead><tr><th>Player</th><th>Playing</th><th className="result">Result</th><th>Player</th><th>Playing</th></tr></thead>
          <tbody>
            {[...pairings].sort((x: any, y: any) => Number(x.result === "bye" || !x.player_b) - Number(y.result === "bye" || !y.player_b)).map((m: any) => {
              const bye = m.result === "bye" || !m.player_b;
              const who = (p: any, id: string | null) => p ? <Link href={`/players/${p.slug}`}>{m.winner && m.winner === id ? <strong>{p.name}</strong> : p.name}</Link> : "-";
              const hero = (h: any) => h ? <Link href={`/${game}/archetypes/${h.slug}`}>{h.name}</Link> : "";
              const score = m.result === "a" ? "1-0" : m.result === "b" ? "0-1" : m.result === "draw" ? "Draw" : "-";
              return (
                <tr key={m.id}>
                  <td>{who(m.pa, m.player_a)}</td>
                  <td>{hero(m.ha)}</td>
                  <td className="result">{bye ? "Bye" : m.pa && m.pb ? <Link href={`/players/${m.pa.slug}/vs/${m.pb.slug}`}>{score}</Link> : score}</td>
                  <td>{bye ? <span className="meta">Bye</span> : who(m.pb, m.player_b)}</td>
                  <td>{bye ? "" : hero(m.hb)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
