"use client";
import { useEffect, useState } from "react";
import SignInPrompt from "@/components/SignInPrompt";
import { useUser } from "@/components/useUser";
import { supabaseBrowser } from "@/lib/supabase/client";

const TAGS: [string, string][] = [["fun", "Fun"], ["toxic", "Toxic"], ["budget", "Budget"], ["spicy", "Spicy"], ["beginner", "Beginner friendly"]];
const SHOW_AT = 3; // a tag shows its count publicly from this many

export type Totals = Record<string, number | null | undefined>;

export default function DeckReactionsPanel({ resultId, path, initial }: { resultId: string; path: string; initial: Totals }) {
  const { user, ready } = useUser();
  const [t, setT] = useState<Totals>(initial);
  const [vote, setVote] = useState<number | null>(null);
  const [mine, setMine] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    const sb = supabaseBrowser();
    Promise.all([
      sb.from("deck_votes").select("vote").eq("result_id", resultId).eq("profile_id", user.id).maybeSingle(),
      sb.from("deck_tags").select("tag").eq("result_id", resultId).eq("profile_id", user.id),
      sb.from("deck_reactions").select("*").eq("result_id", resultId).maybeSingle(),
    ]).then(([v, tags, tot]) => {
      setVote(v.data?.vote ?? null);
      setMine(new Set((tags.data ?? []).map((x) => x.tag)));
      if (tot.data) setT(tot.data);
    });
  }, [user, resultId]);

  const act = async (kind: string, on: boolean) => {
    if (busy) return;
    setBusy(true);
    const sb = supabaseBrowser();
    const { error } = await sb.rpc("react", { p_result: resultId, p_kind: kind, p_on: on });
    if (!error) {
      if (kind === "up" || kind === "down") setVote(on ? (kind === "up" ? 1 : -1) : null);
      else setMine((m) => { const n = new Set(m); if (on) n.add(kind); else n.delete(kind); return n; });
      const { data } = await sb.from("deck_reactions").select("*").eq("result_id", resultId).maybeSingle();
      setT(data ?? {});
    }
    setBusy(false);
  };

  const n = (k: string) => Number(t[k] ?? 0);
  const ups = n("ups"), downs = n("downs"), votes = ups + downs;
  const voters = Math.max(votes, 1);
  const label = TAGS.filter(([k]) => n(k) >= SHOW_AT && n(k) / voters > 0.5).map(([, l]) => l);

  return (
    <aside className="panel reactions">
      <h3>What players think</h3>
      <p>
        {votes ? <><strong>{Math.round((100 * ups) / votes)}% liked</strong> <span className="meta">· {votes} {votes === 1 ? "vote" : "votes"}</span></> : <span className="meta">No votes yet.</span>}
        {label.length > 0 && <><br />Players tagged it: <strong>{label.join(", ")}</strong></>}
      </p>
      {user ? (
        <div className="react-row">
          <button type="button" disabled={busy} onClick={() => act("up", vote !== 1)} className={vote === 1 ? "react on" : "react"} aria-pressed={vote === 1} title="Like">👍 {ups || ""}</button>
          <button type="button" disabled={busy} onClick={() => act("down", vote !== -1)} className={vote === -1 ? "react on" : "react"} aria-pressed={vote === -1} title="Dislike">👎 {downs || ""}</button>
          <span className="react-tags">
            {TAGS.map(([k, l]) => (
              <button type="button" key={k} disabled={busy} onClick={() => act(k, !mine.has(k))} className={mine.has(k) ? "react tag on" : "react tag"} aria-pressed={mine.has(k)}>
                {l}{n(k) >= SHOW_AT ? ` ${n(k)}` : ""}
              </button>
            ))}
          </span>
          <span className="meta" style={{ fontSize: 12 }}>Only totals are public. Nobody sees how you voted.</span>
        </div>
      ) : (
        <>
          <p className="meta">{TAGS.filter(([k]) => n(k) >= SHOW_AT).map(([k, l]) => `${l} ${n(k)}`).join(" · ")}</p>
          {ready && <SignInPrompt action="vote on this deck" next={path} feature="deck-reactions" />}
        </>
      )}
    </aside>
  );
}
