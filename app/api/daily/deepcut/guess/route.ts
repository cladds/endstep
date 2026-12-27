import { NextResponse } from "next/server";
import { deepCutDay, entity } from "@/lib/daily-data";
import { puzzleNumber } from "@/lib/daily";
import { extremes, factText, score } from "@/lib/deepcut";

// Scores one Deep Cut answer against the day's cached prompts: no database reads. Body: { n, i: prompt
// index, id: answer id, or "" when time ran out }. Returns the score, the answer's rarity, and the most
// common and a rare right answer.
const no = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { n?: unknown; i?: unknown; id?: unknown } | null;
  const n = Number(body?.n), i = Number(body?.i);
  const id = typeof body?.id === "string" ? body.id.slice(0, 200) : "";
  if (!Number.isInteger(n) || n < 1 || n > puzzleNumber(Date.now())) return no("no such puzzle");
  const prompts = await deepCutDay(n);
  const p = prompts[i];
  if (!Number.isInteger(i) || !p) return no("no such prompt");
  const { common, rare } = extremes(p.answers);
  const show = async (x: string) => ({ ...(await entity(p.cat, x)), fact: factText(p, x), score: score(p.answers, x) });
  const valid = Boolean(id) && id in p.answers;
  return NextResponse.json({
    valid, score: valid ? score(p.answers, id) : 0,
    answer: id ? { ...(await entity(p.cat, id)), fact: valid ? factText(p, id) : null } : null,
    common: await show(common), rare: rare !== common ? await show(rare) : null,
    count: Object.keys(p.answers).length,
  }, { headers: { "cache-control": "no-store" } });
}
