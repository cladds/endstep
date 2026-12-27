import { NextResponse } from "next/server";
import { deepCutDay } from "@/lib/daily-data";
import { puzzleNumber } from "@/lib/daily";

// The day's prompts, without answers. Fixed once worked out, so the CDN keeps them a week.
export async function GET(req: Request) {
  const n = Number(new URL(req.url).searchParams.get("n"));
  if (!Number.isInteger(n) || n < 1 || n > puzzleNumber(Date.now())) return NextResponse.json({ error: "no such puzzle" }, { status: 404 });
  const prompts = (await deepCutDay(n)).map((p) => ({ text: p.text, kind: p.cat, answers: Object.keys(p.answers).length }));
  return NextResponse.json({ n, prompts }, {
    headers: { "cache-control": "public, max-age=3600", "netlify-cdn-cache-control": "public, durable, s-maxage=604800" },
  });
}
