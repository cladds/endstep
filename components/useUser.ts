"use client";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabaseBrowser } from "@/lib/supabase/client";

// Who is signed in, read in the browser so public pages can stay cached at the CDN.
// The browser client also keeps the session cookie fresh (autoRefreshToken).
export type Me = { user: User | null; role: string | null; ready: boolean };

let loading: Promise<Me> | null = null;
function load(): Promise<Me> {
  return (loading ??= (async () => {
    const sb = supabaseBrowser();
    const { data: { session } } = await sb.auth.getSession();
    const user = session?.user ?? null;
    if (!user) return { user: null, role: null, ready: true };
    const { data } = await sb.from("profiles").select("role").eq("id", user.id).maybeSingle();
    return { user, role: (data?.role as string | undefined) ?? null, ready: true };
  })().catch(() => ({ user: null, role: null, ready: true })));
}

export function useUser(): Me {
  const [me, setMe] = useState<Me>({ user: null, role: null, ready: false });
  useEffect(() => {
    let live = true;
    load().then((m) => live && setMe(m));
    const { data: sub } = supabaseBrowser().auth.onAuthStateChange((evt) => {
      if (evt === "SIGNED_IN" || evt === "SIGNED_OUT") { loading = null; load().then((m) => live && setMe(m)); }
    });
    return () => { live = false; sub.subscription.unsubscribe(); };
  }, []);
  return me;
}

export const isStaffRole = (role: string | null) => role === "admin" || role === "moderator";
