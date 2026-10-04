// A contact sheet from images: node scripts/trailer/sheet.mjs <out.jpg> <cols> <width> <img…>
// (ImageMagick: rows of `cols` thumbnails `width` px wide, with a small gap.)
import { execFileSync } from "node:child_process";

const [out, cols, width, ...imgs] = process.argv.slice(2);
const n = Number(cols), w = Number(width);
const rows = [];
for (let i = 0; i < imgs.length; i += n) rows.push(imgs.slice(i, i + n));
const args = [];
for (const r of rows) {
  args.push("(");
  for (const f of r) args.push("(", f, "-resize", `${w}x`, "-bordercolor", "#2a1a2e", "-border", "3", ")");
  args.push("+append", ")");
}
args.push("-background", "#2a1a2e", "-append", "-quality", "88", out);
execFileSync("magick", args, { stdio: "inherit" });
console.log(out);
