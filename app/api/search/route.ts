import { must } from "@/lib/must";
import { NextResponse } from "next/server";
import { supabasePublic } from "@/lib/supabase/public";

// Suggestions for the header search box. Not logged (that happens on full searches).
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 100);
  if (q.trim().length < 2) return NextResponse.json([]);
  const supabase = supabasePublic();
  const { data } = await must(supabase.rpc("search", { q, game: url.searchParams.get("game") || null, n: 8 }), "search");
  return NextResponse.json(data ?? [], {
    // the header search now calls Supabase from the browser; this stays for old clients, cached at the CDN
    headers: { "cache-control": "public, max-age=300", "netlify-cdn-cache-control": "public, durable, s-maxage=3600, stale-while-revalidate=86400" },
  });
}
