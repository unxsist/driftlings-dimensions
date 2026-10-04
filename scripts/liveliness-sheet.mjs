// Contact sheets for the liveliness pass (scripts/liveliness-capture.mjs's and liveliness-moments.mjs's shots).
//   node scripts/liveliness-sheet.mjs
// Writes docs/liveliness/vs-busiest.jpg (before | after, the busiest moment of each sampled
// level's minute) and docs/liveliness/moments.jpg (the moments caught on camera).
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";

const DIR = "docs/liveliness";
const FONT = "/System/Library/Fonts/Supplemental/Arial Bold.ttf";
const LEVELS = ["first-steps", "brookside-stroll", "lantern-terraces", "glimmer-mine", "geode-deeps", "updraft-steps", "temple-of-winds", "lantern-glade", "glowcap-village", "cove-low-tide", "cove-coral-crown"];

/** A grid of labelled tiles (label, file), `cols` wide. */
function sheet(tiles, cols, out) {
  const args = [];
  for (const [label, file] of tiles) if (existsSync(file)) args.push("-label", label, file);
  if (!args.length) return;
  execFileSync("magick", ["montage", "-font", FONT, "-pointsize", "18", "-fill", "#f7e4c2", "-background", "#2a1c14", ...args, "-tile", `${cols}x`, "-geometry", "720x450+4+4", "-quality", "84", out]);
  console.log("sheet", out);
}

const moving = (pass, lv) => {
  try {
    const s = JSON.parse(execFileSync("cat", [`${DIR}/${pass}/sample.json`]).toString())[lv];
    return s ? ` · ${s.moving} moving in view` : "";
  } catch {
    return "";
  }
};
sheet(LEVELS.flatMap((lv) => [[`before · ${lv}${moving("before", lv)}`, `${DIR}/before/${lv}-busiest.jpg`], [`after · ${lv}${moving("after", lv)}`, `${DIR}/after/${lv}-busiest.jpg`]]), 2, `${DIR}/vs-busiest.jpg`);
if (existsSync(`${DIR}/moments`)) {
  const shots = readdirSync(`${DIR}/moments`).filter((f) => f.endsWith(".jpg")).sort();
  sheet(shots.map((f) => [f.replace(".jpg", ""), `${DIR}/moments/${f}`]), 3, `${DIR}/moments.jpg`);
}
