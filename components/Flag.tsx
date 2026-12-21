import { flag, countryName } from "@/lib/country";

// Country flag next to a player. Stable interface; the art agent may swap the emoji for SVG files.
export default function Flag({ code, size = 16 }: { code: string | null | undefined; size?: number }) {
  if (!code) return null;
  return <span className="flag" role="img" aria-label={countryName(code)} title={countryName(code)} style={{ fontSize: size }}>{flag(code)}</span>;
}
