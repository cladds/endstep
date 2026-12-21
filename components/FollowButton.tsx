"use client";
import { useEffect, useState } from "react";
import SignInPrompt from "@/components/SignInPrompt";
import { useUser } from "@/components/useUser";
import { supabaseBrowser } from "@/lib/supabase/client";

export type FollowKind = "player" | "archetype" | "event" | "game";

// Follow toggle for a player, hero/archetype, event or game. Public pages stay cached: the count
// and the signed-in state load in the browser. Signed out, a tap shows the sign-in prompt.
export default function FollowButton({ kind, targetId, path, count }: { kind: FollowKind; targetId: string; path: string; count?: number }) {
  const { user, ready } = useUser();
  const [n, setN] = useState<number | null>(count ?? null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const sb = supabaseBrowser();
    if (count === undefined) {
      sb.from("follow_counts").select("followers").eq("kind", kind).eq("target_id", targetId).maybeSingle()
        .then(({ data }) => setN(data?.followers ?? 0));
    }
    if (!user) { setOn(false); return; }
    sb.from("follows").select("kind").eq("user_id", user.id).eq("kind", kind).eq("target_id", targetId).maybeSingle()
      .then(({ data }) => setOn(!!data));
  }, [user, kind, targetId, count]);

  const toggle = async () => {
    if (!user) { setAsk(true); return; }
    if (busy) return;
    const was = on;
    setBusy(true); setErr(null);
    setOn(!was); setN((c) => Math.max(0, (c ?? 0) + (was ? -1 : 1)));
    const { data, error } = await supabaseBrowser().rpc("toggle_follow", { p_kind: kind, p_target: targetId });
    if (error) {
      setOn(was); setN((c) => Math.max(0, (c ?? 0) + (was ? 1 : -1)));
      setErr(error.message);
    } else if (typeof data === "boolean" && data === was) {
      // another tab changed it first: trust the server and reload the count
      setOn(data);
      const { data: c } = await supabaseBrowser().from("follow_counts").select("followers").eq("kind", kind).eq("target_id", targetId).maybeSingle();
      setN(c?.followers ?? 0);
    }
    setBusy(false);
  };

  return (
    <span className="follow">
      <button
        type="button"
        className={on ? "react on" : "react"}
        aria-pressed={on}
        disabled={busy || !ready}
        onClick={toggle}
        data-umami-event="follow"
        data-umami-event-kind={kind}
        style={{ whiteSpace: "nowrap", minHeight: 32 }}
      >
        {on ? "Following" : "Follow"}{n ? ` · ${n.toLocaleString("en-GB")}` : ""}
      </button>
      {err && <span className="meta" style={{ fontSize: 12, marginLeft: 6 }}>{err}</span>}
      {ask && !user && <SignInPrompt action="follow and get alerts" next={path} feature={`follow-${kind}`} />}
    </span>
  );
}
