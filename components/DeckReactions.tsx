import { revalidatePath } from "next/cache";
import { supabaseServer } from "@/lib/supabase/server";
import SignInPrompt from "@/components/SignInPrompt";

const TAGS: [string, string][] = [["fun", "Fun"], ["toxic", "Toxic"], ["budget", "Budget"], ["spicy", "Spicy"], ["beginner", "Beginner friendly"]];
const SHOW_AT = 3; // a tag shows its count publicly from this many

async function react(resultId: string, path: string, kind: string, on: boolean) {
  "use server";
  const supabase = await supabaseServer();
  const { error } = await supabase.rpc("react", { p_result: resultId, p_kind: kind, p_on: on });
  if (error) throw new Error(error.message);
  revalidatePath(path);
}

// Private votes, public totals. Nobody can see who voted.
export default async function DeckReactions({ resultId, path }: { resultId: string; path: string }) {
  const supabase = await supabaseServer();
  const [{ data: { user } }, { data: t }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.from("deck_reactions").select("*").eq("result_id", resultId).maybeSingle(),
  ]);
  const [{ data: myVote }, { data: myTags }] = user
    ? await Promise.all([
        supabase.from("deck_votes").select("vote").eq("result_id", resultId).eq("profile_id", user.id).maybeSingle(),
        supabase.from("deck_tags").select("tag").eq("result_id", resultId).eq("profile_id", user.id),
      ])
    : [{ data: null }, { data: [] as { tag: string }[] }];
  const mine = new Set((myTags ?? []).map((x) => x.tag));
  const ups = t?.ups ?? 0, downs = t?.downs ?? 0, votes = ups + downs;
  const voters = Math.max(votes, 1);
  const label = TAGS.filter(([k]) => (t?.[k] ?? 0) >= SHOW_AT && (t?.[k] ?? 0) / voters > 0.5).map(([, l]) => l);
  const act = (kind: string, on: boolean) => react.bind(null, resultId, path, kind, on);

  return (
    <aside className="panel reactions">
      <h3>What players think</h3>
      <p>
        {votes ? <><strong>{Math.round((100 * ups) / votes)}% liked</strong> <span className="meta">· {votes} {votes === 1 ? "vote" : "votes"}</span></> : <span className="meta">No votes yet.</span>}
        {label.length > 0 && <><br />Community says: <strong>{label.join(", ")}</strong></>}
      </p>
      {user ? (
        <form className="react-row">
          <button formAction={act("up", myVote?.vote !== 1)} className={myVote?.vote === 1 ? "react on" : "react"} aria-pressed={myVote?.vote === 1} title="Like">👍 {ups || ""}</button>
          <button formAction={act("down", myVote?.vote !== -1)} className={myVote?.vote === -1 ? "react on" : "react"} aria-pressed={myVote?.vote === -1} title="Dislike">👎 {downs || ""}</button>
          <span className="react-tags">
            {TAGS.map(([k, l]) => {
              const n = t?.[k] ?? 0;
              return (
                <button key={k} formAction={act(k, !mine.has(k))} className={mine.has(k) ? "react tag on" : "react tag"} aria-pressed={mine.has(k)}>
                  {l}{n >= SHOW_AT ? ` ${n}` : ""}
                </button>
              );
            })}
          </span>
          <span className="meta" style={{ fontSize: 12 }}>Only totals are public. Nobody sees how you voted.</span>
        </form>
      ) : (
        <>
          <p className="meta">{TAGS.filter(([k]) => (t?.[k] ?? 0) >= SHOW_AT).map(([k, l]) => `${l} ${t?.[k]}`).join(" · ")}</p>
          <SignInPrompt action="vote on this deck" next={path} feature="deck-reactions" />
        </>
      )}
    </aside>
  );
}
