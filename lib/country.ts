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
