import { answerId, cardData } from "@/lib/daily-data";
import { msToNext, puzzleNumber } from "@/lib/daily";

// The art puzzle's card scan, passed through rather than linked, so the scan's file name (the card's
// printing code) isn't in the page. Nothing is stored; the CDN keeps a copy per puzzle.
export async function GET(req: Request) {
  const n = Number(new URL(req.url).searchParams.get("n"));
  const today = puzzleNumber(Date.now());
  if (!Number.isInteger(n) || n < 1 || n > today) return new Response("no such puzzle", { status: 404 });
  const id = await answerId("art", n);
  const src = id ? (await cardData()).art[id]?.image : null;
  if (!src) return new Response("no art", { status: 404 });
  const up = await fetch(src);
  if (!up.ok || !up.body) return new Response("art unavailable", { status: 502 });
  // today's image until the next puzzle, past ones for a week
  const secs = n === today ? Math.max(60, Math.floor(msToNext(Date.now()) / 1000)) : 604800;
  return new Response(up.body, {
    headers: {
      "content-type": up.headers.get("content-type") ?? "image/webp",
      "cache-control": `public, max-age=${secs}`,
      "netlify-cdn-cache-control": `public, durable, s-maxage=${secs}`,
    },
  });
}
