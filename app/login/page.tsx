"use client";
import { supabaseBrowser } from "@/lib/supabase/client";

export default function Login() {
  const signIn = async () => {
    await supabaseBrowser().auth.signInWithOAuth({
      provider: "discord",
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    });
  };

  return (
    <section className="panel" style={{ maxWidth: 420 }}>
      <h1>Sign in</h1>
      <p className="meta">Sign in with Discord to suggest edits. New accounts' edits are reviewed before they go live.</p>
      <button onClick={signIn}>Continue with Discord</button>
    </section>
  );
}
