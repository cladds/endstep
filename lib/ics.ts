import { SITE } from "@/lib/seo";

// iCalendar (RFC 5545) for event feeds. All-day events: DTEND is the day after the last day.
export type IcsEvent = {
  id: string; game_id: string; slug: string; name: string;
  start_date: string; end_date?: string | null;
  city?: string | null; country?: string | null; venue?: string | null;
  info_url?: string | null; tier_label?: string | null;
};

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/([,;])/g, "\\$1");
const day = (d: string) => d.replaceAll("-", "");
const nextDay = (d: string) => {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10).replaceAll("-", "");
};
// lines over 75 octets fold onto continuation lines starting with a space
const fold = (line: string) => {
  const out: string[] = [];
  let s = line;
  while (Buffer.byteLength(s) > 75) {
    let n = 75;
    while (Buffer.byteLength(s.slice(0, n)) > 75) n--;
    out.push(s.slice(0, n));
    s = " " + s.slice(n);
  }
  out.push(s);
  return out.join("\r\n");
};

export function ics(name: string, events: IcsEvent[]): string {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Endstep//endstep.wiki//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(name)}`, "X-PUBLISHED-TTL:PT12H",
  ];
  for (const e of events) {
    if (!e.start_date) continue;
    const url = `${SITE}/${e.game_id}/events/${e.slug}`;
    const where = [e.venue, e.city, e.country].filter(Boolean).join(", ");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${e.id}@endstep.wiki`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${day(e.start_date)}`,
      `DTEND;VALUE=DATE:${nextDay(e.end_date ?? e.start_date)}`,
      `SUMMARY:${esc(e.name)}`,
      ...(where ? [`LOCATION:${esc(where)}`] : []),
      `DESCRIPTION:${esc([e.tier_label, `Results and coverage: ${url}`, e.info_url ? `Event info: ${e.info_url}` : null].filter(Boolean).join("\n"))}`,
      `URL:${url}`,
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}

export function icsResponse(body: string, filename: string) {
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${filename}"`,
      "Cache-Control": "public, max-age=3600, s-maxage=3600",
      // calendar apps poll these; serve from Netlify's durable cache, not a function run per poll
      "Netlify-CDN-Cache-Control": "public, durable, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}

export const ICS_SELECT = "id, game_id, slug, name, start_date, end_date, city, country, venue, info_url, tiers(label)";
export const toIcs = (rows: any[]): IcsEvent[] => rows.map((r) => ({ ...r, tier_label: r.tiers?.label ?? null }));
