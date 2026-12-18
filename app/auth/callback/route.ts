import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  if (code) {
    const supabase = await supabaseServer();
    await supabase.auth.exchangeCodeForSession(code);
  }
  // where the user was before signing in (set by /login), same-site paths only
  const raw = req.headers.get("cookie")?.match(/(?:^|; )endstep_next=([^;]+)/)?.[1];
  const next = raw ? decodeURIComponent(raw) : "/";
  const res = NextResponse.redirect(new URL(/^\/(?![\/\\])/.test(next) ? next : "/", url.origin));
  res.cookies.set("endstep_next", "", { path: "/", maxAge: 0 });
  return res;
}
