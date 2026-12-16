import Script from "next/script";

// Cookieless page analytics (Umami). Off until NEXT_PUBLIC_UMAMI_WEBSITE_ID is set.
// Outbound buy clicks are tagged with data-umami-event on the links themselves.
export default function Analytics() {
  const id = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID;
  if (!id) return null;
  const src = process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL ?? "https://cloud.umami.is/script.js";
  return <Script src={src} data-website-id={id} data-domains="endstep.wiki" strategy="afterInteractive" />;
}
