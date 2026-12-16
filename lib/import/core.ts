// Importer core: pure functions shared by the paste importer and any future scraper.
// No database access here. See docs/DATA.md for the matching rules.

/** lowercase, strip accents, unify apostrophes, collapse spaces */
export function normalise(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ð/g, "d")
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

export function slugify(s: string): string {
  return normalise(s).replace(/'/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/** Pick a slug not in `taken`, adding -2, -3 ... */
export function uniqueSlug(base: string, taken: Set<string>): string {
  let slug = base || "player";
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
  taken.add(slug);
  return slug;
}

/** Minimal CSV/TSV parser: quotes, escaped quotes, tab or comma, blank lines skipped. */
export function parseDelimited(text: string): string[][] {
  const delim = text.split("\n").some((l) => l.includes("\t")) ? "\t" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === delim) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell.trim()); cell = "";
      if (row.some((c) => c !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell.trim());
  if (row.some((c) => c !== "")) rows.push(row);
  return rows;
}

/** "1" -> 1st; "3-4" -> placement 3, "Top 4"; "Top 8" -> placement 5, "Top 8" */
export function parsePlacement(s: string): { placement: number | null; label: string | null } {
  const t = s.trim().toLowerCase().replace(/(st|nd|rd|th)$/, "");
  let m = t.match(/^(\d+)$/);
  if (m) return { placement: Number(m[1]), label: null };
  m = t.match(/^(\d+)\s*[-–]\s*(\d+)$/);
  if (m) return { placement: Number(m[1]), label: `Top ${m[2]}` };
  m = t.match(/^top\s*(\d+)$/);
  if (m) { const n = Number(m[1]); return { placement: Math.floor(n / 2) + 1, label: `Top ${n}` }; }
  return { placement: null, label: s.trim() || null };
}

/** "7-2", "7-2-1", "7/2" -> wins, losses, draws */
export function parseRecord(s: string): { wins: number | null; losses: number | null; draws: number | null } {
  const m = s.trim().match(/^(\d+)\s*[-/]\s*(\d+)(?:\s*[-/]\s*(\d+))?$/);
  if (!m) return { wins: null, losses: null, draws: null };
  return { wins: Number(m[1]), losses: Number(m[2]), draws: m[3] ? Number(m[3]) : null };
}

export type ResultInput = {
  line: number;
  placement: number | null;
  placement_label: string | null;
  player: string;
  hero: string;
  wins: number | null;
  losses: number | null;
  draws: number | null;
  decklist_url: string | null;
  country: string | null;
};

const HEADER = /^(place|placement|rank|#)$/i;

/** Columns: placement, player, hero, record, decklist url, country (last three optional). */
export function parseResults(text: string): { rows: ResultInput[]; errors: string[] } {
  const rows: ResultInput[] = [];
  const errors: string[] = [];
  parseDelimited(text).forEach((cells, i) => {
    const line = i + 1;
    if (i === 0 && HEADER.test(cells[0] ?? "")) return;
    const [place = "", player = "", hero = "", record = "", url = "", country = ""] = cells;
    if (!player) { errors.push(`Line ${line}: missing the player name`); return; }
    if (!hero) { errors.push(`Line ${line}: missing the hero for ${player}`); return; }
    const p = parsePlacement(place);
    const cleanUrl = url && /^https?:\/\//i.test(url) ? url : null;
    if (url && !cleanUrl) errors.push(`Line ${line}: the decklist link should start with https://`);
    const cc = country.trim().toUpperCase();
    if (cc && !/^[A-Z]{2}$/.test(cc)) errors.push(`Line ${line}: use a 2-letter country code, like GB or US`);
    rows.push({
      line, ...p, placement_label: p.label, player, hero, ...parseRecord(record),
      decklist_url: cleanUrl, country: /^[A-Z]{2}$/.test(cc) ? cc : null,
    } as ResultInput);
  });
  const seen = new Set<string>();
  for (const r of rows) {
    const k = normalise(r.player);
    if (seen.has(k)) errors.push(`Line ${r.line}: ${r.player} is listed twice`);
    seen.add(k);
  }
  return { rows, errors };
}

export type Named = { id: string; name: string; slug?: string };

/** Heroes match on full normalised name or slug only. Unknown heroes are never created. */
export function matchHero<T extends Named>(text: string, heroes: T[]): T | null {
  const n = normalise(text);
  const s = slugify(text);
  return heroes.find((h) => normalise(h.name) === n || h.slug === s) ?? null;
}

export type PlayerRow = { id: string; name: string; slug: string; country: string | null; aliases?: string[] };
export type PlayerMatch =
  | { kind: "existing"; player: PlayerRow }
  | { kind: "new" }
  | { kind: "possible_duplicate"; candidates: PlayerRow[] };

/**
 * Exact normalised name (or alias) + same country, or either side has no country = existing.
 * Same name, different country = new player, flagged as a possible duplicate.
 */
export function matchPlayer(name: string, country: string | null, players: PlayerRow[]): PlayerMatch {
  const n = normalise(name);
  const same = players.filter((p) => normalise(p.name) === n || (p.aliases ?? []).some((a) => normalise(a) === n));
  if (!same.length) return { kind: "new" };
  const fits = same.filter((p) => !country || !p.country || p.country === country);
  if (fits.length === 1) return { kind: "existing", player: fits[0] };
  return { kind: "possible_duplicate", candidates: same };
}
