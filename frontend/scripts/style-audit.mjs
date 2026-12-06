// Style audit for app/globals.css (docs/ui-unify.md, phase 1 step 5).
// Prints distinct colour literals, font sizes, radii and uppercase labels; exits 1 above the limits.
//   node scripts/style-audit.mjs [-v] [path/to/file.css]
// Counting rules: comments are ignored; hex and rgb()/rgba()/hsl() literals are normalised and de-duplicated;
// font sizes are the sizes in font-size and the font shorthand (inherit and SVG user-unit sizes below 6px are
// not counted); radii are the distinct non-zero values in the border-*radius properties.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const file = process.argv.slice(2).find((a) => !a.startsWith("-")) || join(here, "..", "app", "globals.css");
const verbose = process.argv.includes("-v");
const css = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

const norm = (s) => s.toLowerCase().replace(/\s+/g, "");

const colours = new Set();
for (const m of css.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\([^)]*\)/g)) {
  let c = norm(m[0]);
  if (/^#[0-9a-f]{3}$/.test(c)) c = "#" + [...c.slice(1)].map((x) => x + x).join("");
  colours.add(c);
}

const sizes = new Set();
const addSize = (v) => {
  v = norm(v.replace(/!important/, ""));
  if (v === "inherit") return;
  const px = v.match(/^(\d*\.?\d+)px$/);
  if (px && Number(px[1]) < 6) return; // SVG user units
  sizes.add(v);
};
for (const m of css.matchAll(/(?:^|[;{\s])font-size\s*:\s*([^;}]+)/g)) addSize(m[1]);
for (const m of css.matchAll(/(?:^|[;{\s])font\s*:\s*([^;}]+)/g)) {
  const sz = m[1].match(/(?:^|\s)(var\(--fs-\d\)|\d*\.?\d+(?:px|rem|em|pt)|inherit)(?:\/|\s|$)/);
  if (sz) addSize(sz[1]);
}

const radii = new Set();
for (const m of css.matchAll(/border(?:-(?:top|bottom)-(?:left|right))?-radius\s*:\s*([^;}]+)/g)) {
  for (const t of m[1].replace(/!important/, "").trim().split(/\s+/)) if (!/^0(px)?$/.test(t)) radii.add(t);
}

const upper = (css.match(/text-transform\s*:\s*uppercase/g) || []).length;

const limits = { colours: 20, sizes: 6, radii: 3, uppercase: 0 };
const counts = { colours: colours.size, sizes: sizes.size, radii: radii.size, uppercase: upper };
console.log(`colour literals: ${counts.colours} (limit ${limits.colours})`);
console.log(`font sizes:      ${counts.sizes} (limit ${limits.sizes})${verbose ? "  " + [...sizes].join(" ") : ""}`);
console.log(`radii:           ${counts.radii} (limit ${limits.radii})${verbose ? "  " + [...radii].join(" ") : ""}`);
console.log(`uppercase:       ${counts.uppercase} (limit ${limits.uppercase})`);
if (verbose) console.log([...colours].sort().join(" "));
const bad = Object.keys(limits).filter((k) => counts[k] > limits[k]);
if (bad.length) { console.error(`style-audit FAILED: ${bad.join(", ")}`); process.exit(1); }
console.log("style-audit ok");
