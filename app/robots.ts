import type { MetadataRoute } from "next";

const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/edit/", "/moderation", "/go", "/auth/", "/login"] },
    sitemap: `${SITE}/sitemap.xml`,
  };
}
