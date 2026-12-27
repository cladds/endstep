import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Keeps the Supabase session cookie fresh, but only on the pages that read the session on the
// server (edit, moderation, stats, claim, import) and their server actions. Every other page is
// cached at the CDN and reads the session in the browser, where the Supabase client refreshes the
// token itself. On Netlify middleware is an edge function invocation per matched request, so a
// broad matcher costs credits on every page view even when it returns early.
// AI-training and SEO-tool crawlers: refused outright on the big page sets (players, cards, decks,
// events), so a bot that ignores robots.txt never reaches a server render. Search engines pass.
const BLOCKED = /GPTBot|ClaudeBot|anthropic-ai|CCBot|Bytespider|meta-externalagent|Amazonbot|AhrefsBot|SemrushBot|MJ12bot|DotBot|BLEXBot|DataForSeoBot|PetalBot|ImagesiftBot|Timpibot|Diffbot|cohere-ai|SeekportBot|serpstatbot|omgili|YandexBot|Baiduspider|Sogou|MojeekBot|SERanking|crawler/i;
// Bots that skip Cloudflare (stale DNS or the Netlify address) would render uncached pages on Netlify.
// Real visitors come through Cloudflare (cf-ray header); a bot without it gets a cheap temporary 503.
const BOT = /bot|crawl|spider|slurp|HeadlessChrome|python|curl|Go-http|node-fetch|axios/i;

export async function middleware(req: NextRequest) {
  const ua = req.headers.get("user-agent") ?? "";
  if (BLOCKED.test(ua)) return new NextResponse("Crawling not allowed. See /robots.txt", { status: 403 });
  if (!req.headers.get("cf-ray") && BOT.test(ua)) return new NextResponse("Please use https://endstep.wiki", { status: 503, headers: { "retry-after": "3600" } });
  // who still gets through, for the credit budget (read with: netlify logs --source edge-functions)
  console.log(`ua ${(ua.match(/[A-Za-z-]*bot|crawler|spider|slurp|HeadlessChrome|python|curl|Go-http|node-fetch|axios/i)?.[0] ?? (ua ? "browser" : "none")).toLowerCase()} ${req.nextUrl.pathname.split("/").slice(0, 3).join("/")}`);
  if (!/^\/(edit|moderation|stats)|\/claim$|\/import$/.test(req.nextUrl.pathname)) return NextResponse.next();
  let res = NextResponse.next({ request: req });
  // signed-out visitors (most traffic, all crawlers) have no session to refresh
  if (!req.cookies.getAll().some((c) => c.name.startsWith("sb-"))) return res;
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
          list.forEach(({ name, value }) => req.cookies.set(name, value));
          res = NextResponse.next({ request: req });
          list.forEach(({ name, value, options }) => res.cookies.set(name, value, options));
        },
      },
    },
  );
  // never let a slow auth call take the whole site down: give up after 3 seconds
  await Promise.race([supabase.auth.getUser(), new Promise((r) => setTimeout(r, 3000))]);
  return res;
}

export const config = {
  matcher: ["/edit/:path*", "/moderation", "/stats", "/:game/events/:slug/import",
    "/players/:path*", "/:game/cards/:path+", "/:game/decks/:path+", "/:game/events/:path+", "/:game/archetypes/:path+", "/teams/:path+"],
};
