import Script from "next/script";

// Cookieless page analytics (Umami Cloud). The website id is public; env can override it.
// Outbound buy clicks are tagged with data-umami-event on the links themselves.
export default function Analytics() {
  const id = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID || "0fb816c9-5ab2-4d9e-b780-5656bb0564c6";
  const src = process.env.NEXT_PUBLIC_UMAMI_SCRIPT_URL ?? "https://cloud.umami.is/script.js";
  return <Script src={src} data-website-id={id} data-domains="endstep.wiki" strategy="afterInteractive" />;
}
