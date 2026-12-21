// Standings and round CSVs from tournament software, Bandai TCG+ first. Game-agnostic: columns are
// found through a mapping (header aliases per field), with presets for known exports and a custom
// mapping for anything else. Pure functions, no I/O.
//
// Bandai TCG+ standings export (as read by DigiLab, github.com/lopezmichael/digilab-app,
// server/submit-upload-server.R): Ranking, Membership Number, User Name, Win Points, OMW %, OOMW %,
// Memo, Deck URLs. No record and no rounds: W/L/D come from the points (3 a win, 1 a draw) and the
// round count. TCG+ has no round-by-round export, so rounds come from a separate CSV (a TO's own
// sheet or other software) with its own mapping.
//
// Membership numbers are account ids, not public data: they are read only to tell apart two
// players with the same name in one file, and never leave this module.
// Local copies of core.ts helpers (lib/ files stay import-free so both Next and node scripts load them).
// lib/import/tcgplus-csv.test.ts checks they match core.ts.
/** lowercase, strip accents, unify apostrophes, collapse spaces */
function normalise(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ð/g, "d")
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}
/** Minimal CSV/TSV parser: quotes, escaped quotes, tab or comma, blank lines skipped. */
function parseDelimited(text: string): string[][] {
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

/** for the parity test only */
export const _copies = { normalise, parseDelimited };

export type StandingField = "placement" | "name" | "member" | "points" | "record" | "wins" | "losses" | "draws" | "omw" | "oomw" | "archetype" | "deck_url" | "country";
export type MatchField = "round" | "table" | "player_a" | "player_b" | "winner" | "score_a" | "score_b";
export type Mapping<F extends string> = Partial<Record<F, string[]>>;   // field -> header aliases, first hit wins

export const STANDING_FIELDS: { field: StandingField; label: string; required?: boolean }[] = [
  { field: "placement", label: "Place", required: true }, { field: "name", label: "Player", required: true },
  { field: "member", label: "Member number (not stored)" }, { field: "points", label: "Match points" }, { field: "record", label: "Record (W-L-D)" },
  { field: "wins", label: "Wins" }, { field: "losses", label: "Losses" }, { field: "draws", label: "Draws" },
  { field: "omw", label: "OMW %" }, { field: "oomw", label: "OOMW %" }, { field: "archetype", label: "Deck / leader / hero" },
  { field: "deck_url", label: "Decklist link" }, { field: "country", label: "Country" },
];
export const MATCH_FIELDS: { field: MatchField; label: string; required?: boolean }[] = [
  { field: "round", label: "Round", required: true }, { field: "table", label: "Table" },
  { field: "player_a", label: "Player 1", required: true }, { field: "player_b", label: "Player 2 (empty or BYE for a bye)" },
  { field: "winner", label: "Winner (name, 1/2, A/B, draw)" }, { field: "score_a", label: "Player 1 games" }, { field: "score_b", label: "Player 2 games" },
];

export const STANDING_PRESETS: Record<string, { label: string; mapping: Mapping<StandingField> }> = {
  tcgplus: {
    label: "Bandai TCG+ export",
    mapping: {
      placement: ["Ranking", "Rank"], name: ["User Name", "Username", "Player Name"], member: ["Membership Number", "Member Number", "Member ID"],
      points: ["Win Points", "Points"], omw: ["OMW %", "OMW%", "OMW"], oomw: ["OOMW %", "OOMW%", "OOMW"],
      archetype: ["Memo", "Leader", "Deck"], deck_url: ["Deck URLs", "Deck URL", "Deck Link"],
    },
  },
  generic: {
    label: "Spreadsheet (Place, Player, Deck, Record, ...)",
    mapping: {
      placement: ["Place", "Placement", "Rank", "Ranking", "Standing", "#"], name: ["Player", "Name", "Player Name", "User Name"],
      points: ["Points", "Match Points"], record: ["Record", "W-L-D", "W-L-T", "W/L/D"], wins: ["Wins", "W"], losses: ["Losses", "L"], draws: ["Draws", "Ties", "D", "T"],
      omw: ["OMW %", "OMW", "Opp Win %"], archetype: ["Deck", "Leader", "Hero", "Archetype", "Legend"],
      deck_url: ["Decklist", "Decklist URL", "Deck URL", "List"], country: ["Country", "Nation"],
    },
  },
};
export const MATCH_PRESETS: Record<string, { label: string; mapping: Mapping<MatchField> }> = {
  generic: {
    label: "Round, Table, Player 1, Player 2, Winner",
    mapping: {
      round: ["Round", "Rnd", "R"], table: ["Table", "Table Number"], player_a: ["Player 1", "Player1", "Player A", "P1"],
      player_b: ["Player 2", "Player2", "Player B", "P2", "Opponent"], winner: ["Winner", "Result"],
      score_a: ["Player 1 Wins", "P1 Games", "Score 1"], score_b: ["Player 2 Wins", "P2 Games", "Score 2"],
    },
  },
};

const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9%#]+/g, "");

/** Header index per field. A field's aliases are tried in order; matching ignores case, spaces and dots. */
export function resolveColumns<F extends string>(headers: string[], mapping: Mapping<F>): Partial<Record<F, number>> {
  const keys = headers.map(key);
  const out: Partial<Record<F, number>> = {};
  for (const [field, aliases] of Object.entries(mapping) as [F, string[]][]) {
    for (const a of aliases ?? []) {
      const i = keys.indexOf(key(a));
      if (i >= 0 && !Object.values(out).includes(i)) { out[field] = i; break; }
    }
  }
  return out;
}

/** Strip a UTF-8 BOM and Excel's "sep=," line. */
function clean(text: string) {
  return text.replace(/^\ufeff/, "").replace(/^sep=.\r?\n/i, "");
}

const intOrNull = (s: string | undefined) => (s != null && /^-?\d+$/.test(s.trim()) ? Number(s.trim()) : null);
const pctOrNull = (s: string | undefined) => {
  const m = s?.trim().match(/^(\d+(?:\.\d+)?)\s*%?$/);
  if (!m) return null;
  const v = Number(m[1]);
  return v <= 1 && !s!.includes("%") && s!.includes(".") ? Math.round(v * 10000) / 100 : v;   // 0.5833 -> 58.33
};

export type StandingOptions = { rounds?: number | null; winPoints?: number; drawPoints?: number };
export type StandingRow = {
  line: number; placement: number | null; name: string; points: number | null;
  wins: number | null; losses: number | null; draws: number | null; omw: number | null; oomw: number | null;
  archetype: string | null; deck_url: string | null; country: string | null;
  /** same name twice in the file: the rows are told apart by member number, a suffix is added */
  renamed?: boolean;
};
export type Parsed<R, F extends string> = { rows: R[]; errors: string[]; warnings: string[]; headers: string[]; columns: Partial<Record<F, number>> };

export function parseStandingsCsv(text: string, mapping: Mapping<StandingField>, opt: StandingOptions = {}): Parsed<StandingRow, StandingField> {
  const errors: string[] = [], warnings: string[] = [];
  const table = parseDelimited(clean(text));
  const headers = table[0] ?? [];
  const col = resolveColumns(headers, mapping);
  if (col.placement == null || col.name == null) {
    errors.push(`Couldn't find the ${col.placement == null ? "place" : "player"} column. Headers in the file: ${headers.join(", ") || "none"}. Pick the columns by hand.`);
    return { rows: [], errors, warnings, headers, columns: col };
  }
  const winPts = opt.winPoints ?? 3, drawPts = opt.drawPoints ?? 1;
  const rounds = opt.rounds && opt.rounds > 0 ? opt.rounds : null;
  const get = (cells: string[], f: StandingField) => (col[f] != null ? (cells[col[f]!] ?? "").trim() : "");
  let inferredDraws = false;

  const rows: StandingRow[] = [];
  const members = new Map<string, string>();   // normalised name -> first member number
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const name = get(cells, "name").replace(/\s+/g, " ");
    if (!name) { if (cells.some(Boolean)) errors.push(`Line ${line}: no player name`); return; }
    const placement = intOrNull(get(cells, "placement"));
    if (placement == null || placement < 1) errors.push(`Line ${line}: "${get(cells, "placement")}" is not a place number`);

    let wins = intOrNull(get(cells, "wins")), losses = intOrNull(get(cells, "losses")), draws = intOrNull(get(cells, "draws"));
    const rec = get(cells, "record").match(/^(\d+)\s*[-/]\s*(\d+)(?:\s*[-/]\s*(\d+))?$/);
    if (rec) { wins = Number(rec[1]); losses = Number(rec[2]); draws = rec[3] ? Number(rec[3]) : 0; }
    const points = intOrNull(get(cells, "points"));
    if (wins == null && points != null) {
      // TCG+ gives points only: 3 a win, 1 a draw. Draws are the remainder, so 4 points reads as 1-x-1.
      wins = Math.floor(points / winPts);
      draws = drawPts ? Math.floor((points % winPts) / drawPts) : 0;
      if (draws) inferredDraws = true;
      losses = rounds != null ? Math.max(0, rounds - wins - draws) : null;
      if (rounds != null && wins + draws > rounds) errors.push(`Line ${line}: ${points} points is more than ${rounds} rounds allow`);
    }

    const url = get(cells, "deck_url").split(/\s+/)[0] ?? "";
    const deck_url = /^https:\/\/\S+$/i.test(url) ? url : null;
    if (url && !deck_url) warnings.push(`Line ${line}: the decklist link isn't an https:// link, left out`);
    const cc = get(cells, "country").toUpperCase();
    const country = /^[A-Z]{2}$/.test(cc) ? cc : null;
    if (cc && !country) warnings.push(`Line ${line}: country "${cc}" isn't a 2-letter code, left out`);
    const arch = get(cells, "archetype");

    const row: StandingRow = {
      line, placement, name, points, wins, losses, draws, omw: pctOrNull(get(cells, "omw")), oomw: pctOrNull(get(cells, "oomw")),
      archetype: arch && arch.toLowerCase() !== "undefined" ? arch : null, deck_url, country,
    };
    // same name twice: fine when member numbers differ (two real people), otherwise a duplicate row
    const n = normalise(name), member = get(cells, "member");
    if (members.has(n)) {
      if (member && members.get(n) && member !== members.get(n)) { row.name = `${name} (${placement ?? line})`; row.renamed = true; warnings.push(`Line ${line}: a second player called ${name}; added as "${row.name}", rename before importing if you know them`); }
      else errors.push(`Line ${line}: ${name} is listed twice`);
    } else members.set(n, member);
    rows.push(row);
  });

  if (!rows.length && !errors.length) errors.push("No players found in the file.");
  if (rows.some((r) => r.points != null && r.losses == null && r.wins != null) && rounds == null)
    warnings.push("Losses are unknown without the number of Swiss rounds. Fill it in to get full records.");
  if (inferredDraws) warnings.push("Draws were worked out from points (3 a win, 1 a draw). Check records that show a draw.");
  const places = rows.map((r) => r.placement).filter((p): p is number => p != null);
  if (new Set(places).size !== places.length) warnings.push("Some places are shared. That's fine for top cut brackets, otherwise check the file.");
  return { rows, errors, warnings, headers, columns: col };
}

export type MatchRow = { line: number; round: number; table: number | null; a: string; b: string | null; result: "a" | "b" | "draw" | "bye" | null; score: string | null };

export function parseMatchesCsv(text: string, mapping: Mapping<MatchField>): Parsed<MatchRow, MatchField> {
  const errors: string[] = [], warnings: string[] = [];
  const table = parseDelimited(clean(text));
  const headers = table[0] ?? [];
  const col = resolveColumns(headers, mapping);
  if (col.round == null || col.player_a == null) {
    errors.push(`Couldn't find the ${col.round == null ? "round" : "player 1"} column. Headers in the file: ${headers.join(", ") || "none"}.`);
    return { rows: [], errors, warnings, headers, columns: col };
  }
  const get = (cells: string[], f: MatchField) => (col[f] != null ? (cells[col[f]!] ?? "").trim() : "");
  const rows: MatchRow[] = [];
  table.slice(1).forEach((cells, i) => {
    const line = i + 2;
    const round = intOrNull(get(cells, "round").replace(/^round\s*/i, ""));
    const a = get(cells, "player_a").replace(/\s+/g, " ");
    let b: string | null = get(cells, "player_b").replace(/\s+/g, " ") || null;
    if (!a && !b) return;
    if (round == null) { errors.push(`Line ${line}: "${get(cells, "round")}" is not a round number`); return; }
    if (!a) { errors.push(`Line ${line}: no player 1`); return; }
    if (b && /^(bye|-|none)$/i.test(b)) b = null;

    const sa = intOrNull(get(cells, "score_a")), sb = intOrNull(get(cells, "score_b"));
    const w = get(cells, "winner");
    let result: MatchRow["result"] = null;
    if (!b) result = "bye";
    else if (w) {
      const nw = normalise(w);
      if (/^(draw|tie|d|t)$/.test(nw)) result = "draw";
      else if (nw === normalise(a) || /^(1|a|p1|player 1)$/.test(nw)) result = "a";
      else if (nw === normalise(b) || /^(2|b|p2|player 2)$/.test(nw)) result = "b";
      else if (/^\d+\s*-\s*\d+(\s*-\s*\d+)?$/.test(w)) {
        const [x, y] = w.split("-").map((s) => Number(s.trim()));
        result = x > y ? "a" : y > x ? "b" : "draw";
      } else warnings.push(`Line ${line}: winner "${w}" is neither player, result left empty`);
    } else if (sa != null && sb != null) result = sa > sb ? "a" : sb > sa ? "b" : "draw";
    else warnings.push(`Line ${line}: no winner given`);

    rows.push({ line, round, table: intOrNull(get(cells, "table")), a, b, result, score: sa != null && sb != null ? `${sa}-${sb}` : null });
  });
  const seen = new Set<string>();
  for (const r of rows) for (const p of [r.a, r.b].filter(Boolean) as string[]) {
    const k = `${r.round}|${normalise(p)}`;
    if (seen.has(k)) errors.push(`Line ${r.line}: ${p} plays twice in round ${r.round}`);
    seen.add(k);
  }
  if (!rows.length && !errors.length) errors.push("No matches found in the file.");
  return { rows, errors, warnings, headers, columns: col };
}

/** Swiss rounds from the matches file, if there is one: the highest round number. */
export const roundsIn = (rows: MatchRow[]) => rows.reduce((m, r) => Math.max(m, r.round), 0) || null;

/** Mapping from the custom form: one comma-separated alias list per field, blank = use the preset's. */
export function customMapping<F extends string>(base: Mapping<F>, overrides: Partial<Record<F, string>>): Mapping<F> {
  const out: Mapping<F> = { ...base };
  for (const [f, v] of Object.entries(overrides) as [F, string | undefined][]) {
    const aliases = (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    if (aliases.length) out[f] = aliases;
  }
  return out;
}
