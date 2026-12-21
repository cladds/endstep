// The commit this deploy was built from (Netlify sets COMMIT_REF at build). The post-deploy
// cache warm (.github/workflows/warm.yml) polls it to know when the new deploy is live.
export const dynamic = "force-static";
export function GET() {
  return new Response(process.env.COMMIT_REF ?? "unknown", { headers: { "content-type": "text/plain", "cache-control": "no-store" } });
}
