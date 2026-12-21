// One Piece official event schedule pages (en.onepiece-cardgame.com/events/...): facts only.
// The site footer says "All images, text and data on this website may not be reproduced without
// permission", so we take the bare facts (date, city, country, organiser, tier) and cite the page.
// No descriptions, prize text or images. Pure functions, no I/O.

export type OpOfficialEvent = {
  region: string;          // "North America" | "Europe" | "Oceania" | "Latin America"
  organiser: string | null;
  start: string;           // YYYY-MM-DD
  end: string;
  venueText: string;       // raw venue line, used only to work out city and country
  city: string | null;
  country: string | null;  // ISO 3166-1 alpha-2
  venue: string | null;    // venue name only, no street address
};

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const REGIONS = ["North America", "Europe", "Oceania", "Latin America"];
const STOP = /^(Advanced Application Method|Application Period|Format|Prize|Side Event|Please wait)/i;

/** HTML -> lines of text (scripts and styles dropped, entities decoded, zero-width spaces removed) */
export function pageLines(html: string): string[] {
  return html
    .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(tr|p|li|h\d|div|dt|dd)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#0?39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/[\u200b\u00a0\u3000]/g, " ")
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** "March 21-22, 2026" | "August 15-16 2026" | "July 30 - August 2, 2026" | "January 9, 2027" -> [start, end] */
export function parseDateRange(s: string): [string, string] | null {
  const m = s.match(/([A-Za-z]+)\.?\s+(\d{1,2})(?:\s*[-–~]\s*(?:([A-Za-z]+)\.?\s+)?(\d{1,2}))?,?\s+(\d{4})/);
  if (!m) return null;
  const mo1 = MONTHS.findIndex((x) => x.startsWith(m[1].toLowerCase().slice(0, 3)));
  const mo2 = m[3] ? MONTHS.findIndex((x) => x.startsWith(m[3].toLowerCase().slice(0, 3))) : mo1;
  if (mo1 < 0 || mo2 < 0) return null;
  const y2 = Number(m[5]), y1 = mo1 > mo2 ? y2 - 1 : y2;
  const iso = (y: number, mo: number, d: string) => `${y}-${String(mo + 1).padStart(2, "0")}-${d.padStart(2, "0")}`;
  return [iso(y1, mo1, m[2]), iso(y2, mo2, m[4] ?? m[2])];
}

// City and country from the venue line. Ordered: first match wins. Cities in their English names.
const PLACES: [RegExp, string, string][] = [
  [/Oklahoma City/i, "Oklahoma City", "US"], [/Indianapolis/i, "Indianapolis", "US"], [/Kissimmee/i, "Kissimmee", "US"],
  [/\bHampton\b/i, "Hampton", "US"], [/Pomona/i, "Pomona", "US"], [/Knoxville/i, "Knoxville", "US"], [/Peoria/i, "Peoria", "US"],
  [/Monroeville/i, "Monroeville", "US"], [/Mesquite/i, "Mesquite", "US"], [/Orlando|Orange County Convention/i, "Orlando", "US"],
  [/Los Angeles/i, "Los Angeles", "US"], [/Dallas/i, "Dallas", "US"],
  [/Calgary/i, "Calgary", "CA"], [/Gatineau/i, "Gatineau", "CA"], [/Niagara Falls/i, "Niagara Falls", "CA"], [/Montr[eé]al/i, "Montreal", "CA"],
  [/Toronto/i, "Toronto", "CA"],
  [/Zagreb/i, "Zagreb", "HR"], [/Malm[öo]/i, "Malmö", "SE"], [/Utrecht/i, "Utrecht", "NL"], [/Athens/i, "Athens", "GR"],
  [/Praha|Prague/i, "Prague", "CZ"], [/London|ExCel/i, "London", "GB"], [/Porto/i, "Porto", "PT"], [/Bordeaux/i, "Bordeaux", "FR"],
  [/Bristol/i, "Bristol", "GB"], [/\bElx\b|Elche/i, "Elche", "ES"], [/Munich|München/i, "Munich", "DE"], [/Rungis/i, "Rungis", "FR"],
  [/Bonn/i, "Bonn", "DE"], [/Lille/i, "Lille", "FR"], [/Warszawa|Warsaw/i, "Warsaw", "PL"], [/Sabadell/i, "Sabadell", "ES"],
  [/Venice|Venezia/i, "Venice", "IT"], [/Lucca/i, "Lucca", "IT"], [/Lab[eè]ge|Toulouse/i, "Toulouse", "FR"],
  [/Bielefeld/i, "Bielefeld", "DE"], [/Wolverhampton/i, "Wolverhampton", "GB"], [/Sofia/i, "Sofia", "BG"],
  [/Auckland/i, "Auckland", "NZ"], [/Brisbane/i, "Brisbane", "AU"], [/Hurstville|Sydney/i, "Sydney", "AU"],
  [/Docklands|Flemington|Melbourne/i, "Melbourne", "AU"], [/Perth/i, "Perth", "AU"],
  [/Mexico City|Ciudad de M[eé]xico|CDMX/i, "Mexico City", "MX"], [/Naucalpan/i, "Naucalpan", "MX"], [/Monterrey/i, "Monterrey", "MX"],
  [/M[eé]rida/i, "Mérida", "MX"], [/Puebla/i, "Puebla", "MX"], [/Santiago/i, "Santiago", "CL"], [/S[aã]o Paulo/i, "São Paulo", "BR"],
];

export function place(venueText: string): { city: string | null; country: string | null } {
  for (const [re, city, country] of PLACES) if (re.test(venueText)) return { city, country };
  return { city: null, country: null };
}

/** Venue name only: the first comma part, unless it is a street address. */
function venueName(v: string): string | null {
  const first = v.split(",")[0].replace(/\s*-\s*.*$/, "").trim();
  return !first || /^\d/.test(first) ? null : first;
}

/**
 * The "Event Schedule and Tournament Organizer" block of a Regionals, Treasure Cup or Finals page:
 * region headings, then per event an organiser line, "Date: ..." and "Venue: ..." (the organiser
 * and date can share a line on Finals pages; some venues have no "Venue:" label).
 */
export function parseSchedule(html: string): OpOfficialEvent[] {
  const lines = pageLines(html);
  const start = lines.findIndex((l) => /^Event Schedule/i.test(l));
  if (start < 0) return [];
  const out: OpOfficialEvent[] = [];
  let region = "";
  let organiser: string | null = null;
  let pending: { start: string; end: string; organiser: string | null } | null = null;
  const flush = (venueText: string) => {
    if (!pending) return;
    out.push({ region, organiser: pending.organiser, start: pending.start, end: pending.end, venueText, venue: venueName(venueText), ...place(venueText) });
    pending = null;
  };
  for (const l of lines.slice(start + 1)) {
    if (STOP.test(l)) { flush(""); if (!/^Please wait/i.test(l)) break; else continue; }
    if (REGIONS.includes(l)) { flush(""); region = l; organiser = null; continue; }
    if (/^\[Season \d\]$/.test(l)) continue;
    const date = l.match(/^(.*?)\bDate:\s*(.+)$/i);
    if (date) {
      flush("");
      const d = parseDateRange(date[2]);
      const org = date[1].trim() || organiser;
      if (d) pending = { start: d[0], end: d[1], organiser: org };
      continue;
    }
    const venue = l.match(/^Venue:?\s*(.*)$/i);
    if (venue && pending) { flush(venue[1].trim()); continue; }
    // an unlabelled address straight after the date (e.g. "1101 W McKinley Ave, Pomona, CA 91768, USA")
    if (pending && /^\d+ .+,/.test(l)) { flush(l); continue; }
    if (/^(Link|Registration|\*|Get Tickets|BCG Fest|Bandai Card Games Fest|Flame|Treasure Cup|Oceania Finals|Gen Con Details)/i.test(l)) continue;
    // anything else is the next organiser's name
    if (!pending && l.length < 60) organiser = l.replace(/\s*\(.*\)\s*$/, "").trim();
    else if (pending && l.length < 60 && !l.includes(":")) { flush(""); organiser = l; }
  }
  flush("");
  return out;
}
