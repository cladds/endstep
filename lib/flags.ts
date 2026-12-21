// Vendored flag files in public/flags, from flag-icons 7.9.0 (MIT, public/flags/LICENSE-flag-icons.txt), 4x3,
// minified with svgo. Flags with detailed coats of arms (20 to 180 KB as SVG) are shipped as 60x45 PNG renders.
// To add a country: copy flags/4x3/<cc>.svg from the flag-icons package into public/flags and add the code here.
export const FLAG_SVG = new Set("ae al am ar at au az ba bd be bg br by ca ch cl cn co cr cu cy cz de dk ee eg fi fm fr gb-eng gb-sct gb-wls gb ge gr gu hk hn hu id ie il im in is it jm jp ke kh kr kw kz lb li lk lt lu lv ma mc md mk mn mo my nc ng nl no nz pa pe pf ph pk pl pr pt qa ro ru sa se sg si sk th tn tr tt tw ua us uy ve vn xk za".split(" "));
export const FLAG_PNG = new Set("ad bn bo do ec es fj gb-nir gt hr je me mt mx ni py rs sm sv".split(" "));

/** Path of the vendored flag for an ISO 3166-1 alpha-2 code (or gb-eng style subdivision), or null. */
export function flagSrc(code: string | null | undefined): string | null {
  if (!code) return null;
  const c = code.toLowerCase();
  if (FLAG_SVG.has(c)) return `/flags/${c}.svg`;
  if (FLAG_PNG.has(c)) return `/flags/${c}.png`;
  return null;
}
