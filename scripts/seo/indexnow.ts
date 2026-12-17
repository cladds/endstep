// Tell Bing (and other IndexNow engines) about new or changed pages. Bing's index also feeds
// ChatGPT search and Copilot. The key is public by design: it is served at /5e597fb8361026285c3fd4a2993a2e05.txt.
//
//   node --experimental-strip-types scripts/seo/indexnow.ts            # every URL in the sitemap
//   node --experimental-strip-types scripts/seo/indexnow.ts <url>...    # just these
const KEY = "5e597fb8361026285c3fd4a2993a2e05";
const HOST = "endstep.wiki";

async function main() {
  let urls = process.argv.slice(2);
  if (!urls.length) {
    const xml = await (await fetch(`https://${HOST}/sitemap.xml`)).text();
    urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  }
  for (let i = 0; i < urls.length; i += 10000) {
    const r = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList: urls.slice(i, i + 10000) }),
    });
    console.log(`${Math.min(i + 10000, urls.length)}/${urls.length}: ${r.status} ${r.statusText}`);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
