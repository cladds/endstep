// Hero art crops: for each Flesh and Blood archetype, take ONE canonical printing of its hero card
// (standard foiling, regular art, no promo or Marvel), cut a square face (96 and 192 px) and a wide
// banner (900x300) from the art box, and store them as WebP. Writes lib/art-manifest.json, which
// maps every scan URL a page might hold for that hero to the crop.
//
//   node --experimental-strip-types scripts/art/crop-archetypes.ts             crop into public/art/ (gitignored)
//   node --experimental-strip-types scripts/art/crop-archetypes.ts --upload    crop and upload to Storage bucket "art"
//   node --experimental-strip-types scripts/art/crop-archetypes.ts --limit 5   first N archetypes only
//   node --experimental-strip-types scripts/art/crop-archetypes.ts --force     re-crop even if the file exists
//
// Env: NEXT_PUBLIC_SUPABASE_URL (or SUPABASE_URL) and NEXT_PUBLIC_SUPABASE_ANON_KEY to read.
//      --upload also needs SUPABASE_SERVICE_ROLE_KEY (Storage writes only; no table writes).
// Then set NEXT_PUBLIC_ART_BASE: "/art" locally, or the bucket's public URL in Netlify.
//
// Only Flesh and Blood: LSS's asset terms allow card images in card databases and fan sites with
// "© Legend Story Studios" shown. Pokémon scans are not copied (no image licence); they stay
// hotlinked and are cropped in CSS. See docs/DATA.md "Hero art".
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";
import { createClient } from "@supabase/supabase-js";
import { ART_BOX, BANNER, FACE_SIZES, artKey, canonicalPrinting, type ArtManifest } from "../../lib/art-core.ts";

const require = createRequire(import.meta.url);
let sharp: any;
try { sharp = require("sharp"); } catch {
  console.error("sharp is not installed. Run: npm i -D sharp");
  process.exit(1);
}

const ROOT = new URL("../../", import.meta.url).pathname;
const OUT = join(ROOT, "public/art");
const MANIFEST = join(ROOT, "lib/art-manifest.json");
const BUCKET = "art";

const args = process.argv.slice(2);
const upload = args.includes("--upload");
const force = args.includes("--force");
const limit = Number(args[args.indexOf("--limit") + 1]) || Infinity;

const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = upload ? process.env.SUPABASE_SERVICE_ROLE_KEY : (process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
if (!url || !key) {
  console.error(upload ? "Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY for --upload" : "Needs NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY");
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false } });

const { data: rows, error } = await db
  .from("archetypes")
  .select("slug, card_id, cards(printings)")
  .eq("game_id", "fab")
  .is("deleted_at", null)
  .not("card_id", "is", null)
  .order("slug");
if (error) throw error;

/** The scan URL cardImage() in lib/cards.ts returns: the last printing with an image. */
function lastScan(printings: any[]): string | null {
  for (let i = printings.length - 1; i >= 0; i--) if (printings[i]?.image_url) return printings[i].image_url;
  return null;
}

/** Crop a fraction rectangle (x, y, w of width; h from the aspect) out of a scan. */
function region(meta: { width: number; height: number }, box: { x: number; y: number; w: number }, aspect: number) {
  const left = Math.round(box.x * meta.width);
  const top = Math.round(box.y * meta.height);
  const width = Math.min(Math.round(box.w * meta.width), meta.width - left);
  const height = Math.min(Math.round(width / aspect), meta.height - top);
  return { left, top, width, height };
}

async function put(path: string, buf: Buffer) {
  if (upload) {
    const { error } = await db.storage.from(BUCKET).upload(path, buf, { contentType: "image/webp", cacheControl: "31536000", upsert: true });
    if (error) throw new Error(`upload ${path}: ${error.message}`);
  } else {
    const file = join(OUT, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, buf);
  }
}

const old: ArtManifest = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, "utf8")) : { v: 1, faces: {} };
const faces: ArtManifest["faces"] = {};
let made = 0, skipped = 0, failed = 0;

for (const a of (rows ?? []).slice(0, limit) as any[]) {
  const printings: any[] = a.cards?.printings ?? [];
  const p = canonicalPrinting(printings);
  if (!p?.image_url) { console.log(`- ${a.slug}: no scan`); continue; }
  const src = p.image_url as string;
  const k = `fab/${a.slug}`;
  // content hash of the source URL: a new canonical scan gets new file names, so year-long caching is safe
  const h = createHash("sha1").update(src).digest("hex").slice(0, 8);
  const entry = { k, h };
  const keys = [artKey(src), lastScan(printings) && artKey(lastScan(printings)!)].filter(Boolean) as string[];

  const prev = old.faces[artKey(src)];
  // local runs skip crops already on disk; uploads always write (about 450 small files)
  if (!force && !upload && existsSync(join(OUT, `${k}-${h}-banner.webp`))) {
    for (const x of keys) faces[x] = entry;
    skipped++;
    continue;
  }

  try {
    const res = await fetch(src);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const img = sharp(Buffer.from(await res.arrayBuffer()));
    const meta = await img.metadata();
    const face = region(meta, ART_BOX.fab.face, 1);
    for (const px of FACE_SIZES) {
      const buf = await sharp(await img.clone().extract(face).toBuffer()).resize(px, px, { fit: "cover" }).webp({ quality: 78 }).toBuffer();
      await put(`${k}-${h}-${px}.webp`, buf);
    }
    const ban = region(meta, ART_BOX.fab.banner, BANNER.w / BANNER.h);
    const banner = await sharp(await img.clone().extract(ban).toBuffer()).resize(BANNER.w, BANNER.h, { fit: "cover" }).webp({ quality: 72 }).toBuffer();
    await put(`${k}-${h}-banner.webp`, banner);
    for (const x of keys) faces[x] = entry;
    made++;
    console.log(`+ ${a.slug} <- ${artKey(src)}`);
  } catch (e: any) {
    failed++;
    console.log(`! ${a.slug}: ${e.message}`);
    if (prev) for (const x of keys) faces[x] = prev; // keep the old crop rather than drop the face
  }
}

const sorted = Object.fromEntries(Object.entries(faces).sort(([x], [y]) => x.localeCompare(y)));
writeFileSync(MANIFEST, JSON.stringify({ v: 1, faces: sorted }, null, 0).replace(/},"/g, '},\n"') + "\n");
console.log(`made ${made}, kept ${skipped}, failed ${failed}; manifest ${Object.keys(sorted).length} keys -> ${MANIFEST}`);
console.log(upload ? `Uploaded to bucket "${BUCKET}". Set NEXT_PUBLIC_ART_BASE=${url}/storage/v1/object/public/${BUCKET}` : `Written to public/art/. Set NEXT_PUBLIC_ART_BASE=/art to use them locally.`);
