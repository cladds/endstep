"use client";
import Link from "@/components/Link";
import { useEffect, useState } from "react";
import { useUser } from "@/components/useUser";
import { supabaseBrowser } from "@/lib/supabase/client";

// Per-visitor bits of a player page (edit wording, claim link, pending claim notice), resolved in
// the browser so the page itself is cached for everyone.
function useClaim(playerId: string, claimedBy: string | null) {
  const { user } = useUser();
  const [pending, setPending] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("claim") === "sent") setPending(true);
  }, []);
  useEffect(() => {
    if (!user || claimedBy) return;
    supabaseBrowser().from("player_claims").select("status").eq("player_id", playerId).eq("profile_id", user.id).eq("status", "pending").maybeSingle()
      .then(({ data }) => { if (data) setPending(true); });
  }, [user, claimedBy, playerId]);
  return { mine: !!claimedBy && claimedBy === user?.id, pending: pending && !claimedBy };
}

export default function PlayerClaimBits({ playerId, slug, claimedBy }: { playerId: string; slug: string; claimedBy: string | null }) {
  const { mine, pending } = useClaim(playerId, claimedBy);
  return (
    <>
      {" · "}<Link href={`/edit/player/${playerId}`}>{mine ? "Edit your profile" : "Edit"}</Link>
      {!claimedBy && !pending && <>{" · "}<Link href={`/players/${slug}/claim`}>Is this you? Claim it</Link></>}
    </>
  );
}

export function ClaimPendingNote({ playerId, claimedBy }: { playerId: string; claimedBy: string | null }) {
  const { pending } = useClaim(playerId, claimedBy);
  return pending ? <p className="upcoming-note">Your claim is waiting for a moderator. We&apos;ll let you know here once it&apos;s checked.</p> : null;
}
