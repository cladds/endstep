const names = new Intl.DisplayNames(["en"], { type: "region" });

/** Flag emoji for an ISO 3166-1 alpha-2 code. */
export function flag(code: string | null | undefined): string {
  if (!code || !/^[A-Za-z]{2}$/.test(code)) return "";
  return String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

export function countryName(code: string | null | undefined): string {
  if (!code) return "";
  try { return names.of(code.toUpperCase()) ?? code; } catch { return code; }
}

export function money(n: number | null | undefined): string {
  return n ? `$${Math.round(n).toLocaleString("en-US")}` : "";
}

// LSS organised play regions
const AMERICAS = "US CA MX BR AR CL CO PE UY PY BO EC VE CR PA GT SV HN NI DO PR JM TT CU".split(" ");
const APAC = "AU NZ JP KR CN TW HK MO SG MY TH PH ID VN IN KH BN MN LK BD PK FJ NC PF GU".split(" ");
export function region(code: string | null | undefined): string {
  if (!code) return "";
  const c = code.toUpperCase();
  if (AMERICAS.includes(c)) return "Americas";
  if (APAC.includes(c)) return "Asia-Pacific";
  return "Europe";
}

/** [2021, 2022, 2024, 2025, 2026] -> "2021 - 2022, 2024 - Present" */
export function yearsActive(years: number[], current = new Date().getFullYear()): string {
  const ys = [...new Set(years)].sort((a, b) => a - b);
  const runs: [number, number][] = [];
  for (const y of ys) {
    const last = runs.at(-1);
    if (last && y === last[1] + 1) last[1] = y; else runs.push([y, y]);
  }
  return runs.map(([a, b]) => {
    const end = b >= current - 1 ? "Present" : String(b);
    return a === b && end !== "Present" ? String(a) : `${a} - ${end}`;
  }).join(", ");
}
