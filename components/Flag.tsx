import { countryName } from "@/lib/country";
import { flagSrc } from "@/lib/flags";

// Country flag next to a player. Stable interface. Vendored flag-icons files (lib/flags.ts) at 20x14
// for the default size 16; a country without a file shows its two-letter code in a flat box.
export default function Flag({ code, size = 16 }: { code: string | null | undefined; size?: number }) {
  if (!code) return null;
  const name = countryName(code);
  const w = Math.round(size * 1.25), h = Math.round(size * 0.875);
  const src = flagSrc(code);
  // eslint-disable-next-line @next/next/no-img-element
  if (src) return <img className="flag" src={src} alt={name} title={name} width={w} height={h} loading="lazy" decoding="async" style={{ width: w, height: h }} />;
  return <span className="flag flag-code" role="img" aria-label={name} title={name} style={{ minWidth: w, height: h, fontSize: Math.round(h * 0.7) }}>{code.toUpperCase()}</span>;
}
