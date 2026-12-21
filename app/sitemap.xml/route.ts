// Sitemap index: the URLs are split over /sitemap/0..3.xml (see app/sitemap.ts).
const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki";

export const dynamic = "force-static";

export function GET() {
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[0, 1, 2, 3].map((i) => `  <sitemap><loc>${SITE}/sitemap/${i}.xml</loc></sitemap>`).join("\n")}
</sitemapindex>
`;
  return new Response(body, { headers: { "Content-Type": "application/xml" } });
}
