// Contact sheets for the Mushroom forest's calm pass (scripts/mushcalm-capture.mjs's shots).
//   node scripts/mushcalm-sheet.mjs <pass>            the worlds side by side: docs/mushroom-calm/sheet-<pass>-{play,diorama}.jpg
//   node scripts/mushcalm-sheet.mjs <before> <after>  before | after per shot: docs/mushroom-calm/vs-<after>-{play,diorama,tab}.jpg
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

const DIR = "docs/mushroom-calm";
const FONT = "/System/Library/Fonts/Supplemental/Arial Bold.ttf";
const MUSHROOM = ["lantern-glade", "moonlit-spires", "glowcap-village", "hollow-lanterns"];
const OTHERS = ["brookside-stroll", "prism-hall", "temple-of-winds", "cove-coral-crown"];
const [a, b] = process.argv.slice(2);

/** A grid of labelled tiles (label, file), `cols` wide. */
function sheet(tiles, cols, out) {
  const args = [];
  for (const [label, file] of tiles) if (existsSync(file)) args.push("-label", label, file);
  if (!args.length) return;
  execFileSync("magick", ["montage", "-font", FONT, "-pointsize", "18", "-fill", "#f7e4c2", "-background", "#2a1c14", ...args, "-tile", `${cols}x`, "-geometry", "720x450+4+4", "-quality", "84", out]);
  console.log("sheet", out);
}

if (!b) {
  for (const view of ["play", "diorama"]) sheet([...MUSHROOM, ...OTHERS].map((l) => [`${a} · ${l}`, `${DIR}/${a}/${l}-${view}.jpg`]), 4, `${DIR}/sheet-${a}-${view}.jpg`);
} else {
  for (const view of ["play", "diorama", "play-tab"]) {
    const tiles = [];
    for (const l of [...MUSHROOM, ...OTHERS]) {
      tiles.push([`${a} · ${l}`, `${DIR}/${a}/${l}-${view}.jpg`], [`${b} · ${l}`, `${DIR}/${b}/${l}-${view}.jpg`]);
    }
    sheet(tiles, 2, `${DIR}/vs-${b}-${view.replace("play-", "")}.jpg`);
  }
  sheet(["mushroom", "meadow"].flatMap((w) => [[`${a} · galaxy ${w}`, `${DIR}/${a}/galaxy-${w}.jpg`], [`${b} · galaxy ${w}`, `${DIR}/${b}/galaxy-${w}.jpg`]]), 2, `${DIR}/vs-${b}-galaxy.jpg`);
}
