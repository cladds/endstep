// RSS 2.0 / Atom parsing for the news sync and dry run. Regex based like sync-videos (feeds are
// small and regular). Keeps only what we may show: title, link, date and a plain-text snippet.
// No imports: loaded by netlify/functions/sync-news.mts under node strip-types.

export type FeedItem = { title: string; url: string; published_at: string | null; snippet: string | null };

export const NEWS_UA = "EndstepNewsBot/1.0 (+https://endstep.wiki/about; headlines and links only)";
export const SNIPPET_MAX = 160;

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", ndash: "-", mdash: "-", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"' };

export function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => NAMED[n.toLowerCase()] ?? m);
}

/** Plain text: CDATA unwrapped, tags stripped (after one entity pass, for escaped HTML), whitespace collapsed. */
export function plain(s: string): string {
  return decode(decode(s).replace(/<[^>]*>/g, " ")).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

/** At most SNIPPET_MAX characters, cut on a word boundary. Drops WordPress "The post X appeared first on Y." */
export function snippet(s: string | null | undefined): string | null {
  if (!s) return null;
  let t = plain(s).replace(/\s*The post .* appeared first on .*$/i, "").replace(/\s*\[(…|\.\.\.|&hellip;)\]\s*$/, "").trim();
  if (!t) return null;
  if (t.length <= SNIPPET_MAX) return t;
  t = t.slice(0, SNIPPET_MAX - 1);
  const sp = t.lastIndexOf(" ");
  return (sp > 80 ? t.slice(0, sp) : t).replace(/[\s,;:.-]+$/, "") + "…";
}

const TRACKING = /^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|_hsenc|_hsmi|ref_src)$/i;
/** Canonical link: https only, tracking params removed. Null when not an http(s) URL. */
export function cleanUrl(raw: string, base?: string): string | null {
  try {
    const u = new URL(decode(raw).trim(), base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    for (const k of [...u.searchParams.keys()]) if (TRACKING.test(k)) u.searchParams.delete(k);
    u.hash = "";
    return u.toString();
  } catch { return null; }
}

const tag = (block: string, name: string) => block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i"))?.[1] ?? null;
const date = (s: string | null) => { if (!s) return null; const t = Date.parse(plain(s)); return Number.isNaN(t) ? null : new Date(t).toISOString(); };

export function parseFeed(xml: string, base?: string): FeedItem[] {
  const out: FeedItem[] = [];
  const atom = !/<item[\s>]/i.test(xml) && /<entry[\s>]/i.test(xml);
  const blocks = atom ? [...xml.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi)] : [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi)];
  for (const [b] of blocks) {
    const title = plain(tag(b, "title") ?? "");
    let link: string | null = null;
    if (atom) {
      const links = [...b.matchAll(/<link\b[^>]*>/gi)].map((m) => m[0]);
      const alt = links.find((l) => /rel=["']alternate["']/i.test(l)) ?? links.find((l) => !/rel=/i.test(l));
      link = alt?.match(/href=["']([^"']+)["']/i)?.[1] ?? null;
    } else {
      link = tag(b, "link");
      if (!link) { const g = tag(b, "guid"); if (g && /^\s*(<!\[CDATA\[)?https?:/i.test(g)) link = g; }
    }
    const url = link ? cleanUrl(plain(link), base) : null;
    if (!title || !url) continue;
    const published_at = atom ? date(tag(b, "published") ?? tag(b, "updated")) : date(tag(b, "pubDate") ?? tag(b, "dc:date"));
    const desc = atom ? (tag(b, "summary") ?? tag(b, "content")) : (tag(b, "description") ?? tag(b, "content:encoded"));
    out.push({ title: title.slice(0, 300), url, published_at, snippet: snippet(desc) });
  }
  return out;
}

/** Game for an item: the source's fixed game, else the first keyword hit in title then snippet. */
export function tagGame(
  src: { game_id: string | null; default_game?: string; require_match?: boolean },
  item: { title: string; snippet: string | null },
  keywords: [string, RegExp][],
): string | null | undefined {
  if (src.game_id) return src.game_id;
  for (const text of [item.title, item.snippet ?? ""]) for (const [id, re] of keywords) if (re.test(text)) return id;
  if (src.default_game) return src.default_game;
  return src.require_match ? undefined : null; // undefined = drop the item
}

/** GET with a 10s timeout and conditional headers. 304 means nothing new. */
export async function fetchFeed(url: string, prev: { etag?: string | null; last_modified?: string | null } = {}) {
  const headers: Record<string, string> = { "user-agent": NEWS_UA, accept: "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8" };
  if (prev.etag) headers["if-none-match"] = prev.etag;
  if (prev.last_modified) headers["if-modified-since"] = prev.last_modified;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000), redirect: "follow" });
  const body = res.status === 200 ? await res.text() : "";
  return { status: res.status, etag: res.headers.get("etag"), last_modified: res.headers.get("last-modified"), body, final_url: res.url };
}
