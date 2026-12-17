import { NextResponse } from "next/server";
import { supabaseServer } from "@/lib/supabase/server";

// Suggestions for the header search box. Not logged (that happens on full searches).
export async function GET(req: Request) {
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").slice(0, 100);
  if (q.trim().length < 2) return NextResponse.json([]);
  const supabase = await supabaseServer();
  const { data } = await supabase.rpc("search", { q, game: url.searchParams.get("game") || null, n: 8 });
  return NextResponse.json(data ?? [], { headers: { "cache-control": "private, max-age=30" } });
}
