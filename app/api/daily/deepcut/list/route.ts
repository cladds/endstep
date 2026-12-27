import { NextResponse } from "next/server";
import { deepCutLists } from "@/lib/daily-data";

// Autocomplete for Deep Cut: heroes and players with a major top 8, their countries, and every card name.
export async function GET() {
  return NextResponse.json(await deepCutLists(), {
    headers: { "cache-control": "public, max-age=3600", "netlify-cdn-cache-control": "public, durable, s-maxage=86400, stale-while-revalidate=86400" },
  });
}
