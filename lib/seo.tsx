// Structured data for search engines. Rendered as a <script type="application/ld+json">.
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />;
}

export const SITE = process.env.NEXT_PUBLIC_SITE_URL ?? "https://endstep.wiki";
