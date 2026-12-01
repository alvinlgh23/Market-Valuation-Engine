// Generates the PWA / home-screen PNG icons from app/icon.svg. Run once: node scripts/make-app-icons.mjs
// Output is committed; re-run only if icon.svg changes.
import sharp from "sharp";
import { readFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const svg = readFileSync(join(root, "app/icon.svg"));
const BG = "#000000";
mkdirSync(join(root, "public/icons"), { recursive: true });

// Rounded-corner icon (purpose "any"): the SVG as-is, rasterised at size.
async function plain(size, out) {
  await sharp(svg, { density: 72 * (size / 40) * 2 }).resize(size, size).png().toFile(join(root, out));
}

// Opaque, full-bleed square: the glyph on solid black, no transparency (iOS paints transparency black anyway,
// and masks the corners itself). `inner` is the fraction of the canvas the artwork occupies.
async function opaque(size, inner, out) {
  const art = Math.round(size * inner);
  const glyph = await sharp(svg, { density: 72 * (art / 40) * 2 }).resize(art, art).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 3, background: BG } })
    .composite([{ input: glyph, gravity: "centre" }])
    .flatten({ background: BG })
    .removeAlpha()
    .png()
    .toFile(join(root, out));
}

await plain(192, "public/icons/icon-192.png");
await plain(512, "public/icons/icon-512.png");
// Maskable: artwork inside the central 80% safe zone; use 70% so the rounded tile never gets clipped.
await opaque(512, 0.7, "public/icons/icon-maskable-512.png");
await opaque(180, 1, "app/apple-icon.png");
console.log("icons written");
