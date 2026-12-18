import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// keeps the Supabase session cookie fresh on every request
export async function middleware(req: NextRequest) {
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
  matcher: ["/((?!_next/static|_next/image|favicon.ico|go|sitemap.xml|robots.txt|.*\\.ics$).*)"],
};
