import { NextResponse } from "next/server";
import { answerId, cardData, champData, cardReveal, champReveal } from "@/lib/daily-data";
import { compareCards, compareChamps, isMode, MODES, puzzleNumber } from "@/lib/daily";

// Checks one guess against the day's answer on the server, so the answer never ships to the browser.
// Body: { n: puzzle number, guess: id (art: a card name), count: guesses so far including this one, token?: practice game }.
// The answer comes back only on a win or after the last guess.
const no = (error: string, status = 400) => NextResponse.json({ error }, { status, headers: { "cache-control": "no-store" } });

export async function POST(req: Request, { params }: { params: Promise<{ mode: string }> }) {
  const { mode } = await params;
  if (!isMode(mode)) return no("unknown mode", 404);
  const body = await req.json().catch(() => null) as { n?: unknown; guess?: unknown; count?: unknown; token?: unknown } | null;
  const n = Number(body?.n), count = Number(body?.count);
  const guess = typeof body?.guess === "string" ? body.guess.slice(0, 200) : "";
  const token = typeof body?.token === "string" && /^[\w-]{8,64}$/.test(body.token) ? body.token : undefined;
  if (!guess || !Number.isInteger(count) || count < 1) return no("bad guess");
  // no peeking at tomorrow
  if (!token && (!Number.isInteger(n) || n < 1 || n > puzzleNumber(Date.now()))) return no("no such puzzle");
  if (token && mode !== "card") return no("practice is card mode only");

  const id = await answerId(mode, n, token);
  if (!id) return no("no puzzle today", 503);
  const last = count >= MODES[mode].max;

  let out: Record<string, unknown>;
  if (mode === "champion") {
    const { byId } = await champData();
    const g = byId.get(guess), a = byId.get(id);
    if (!g || !a) return no(g ? "answer missing" : "not a major winner", g ? 503 : 400);
    const win = g.id === a.id;
    out = { tiles: compareChamps(g, a), win, ...(win || last ? { answer: champReveal(a) } : {}) };
  } else {
    const { byId, names, art } = await cardData();
    const a = byId.get(id);
    if (!a) return no("answer missing", 503);
    if (mode === "art") {
      const win = guess === a.name;
      if (!win && !names.has(guess)) return no("not a card");
      out = { tiles: [{ v: guess, s: win ? "hit" : "miss" }], win, ...(win || last ? { answer: { ...cardReveal(a, art[a.id]), name: a.name } } : {}) };
    } else {
      const g = byId.get(guess);
      if (!g) return no("not a card");
      const win = g.id === a.id;
      out = { tiles: compareCards(g, a), win, ...(win || last ? { answer: cardReveal(a, art[a.id]) } : {}) };
    }
  }
  return NextResponse.json(out, { headers: { "cache-control": "no-store" } });
}
