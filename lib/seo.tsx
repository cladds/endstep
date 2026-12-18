// Structured data for search engines. Rendered as a <script type="application/ld+json">.
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

export const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki";

/** BreadcrumbList for Google's breadcrumb trail. Items are [name, path]. */
export const crumbs = (items: [string, string][]) => ({
  "@context": "https://schema.org", "@type": "BreadcrumbList",
  itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${SITE}${path}` })),
});
