// The trailer's contact sheet (one frame per shot, from the finished cut, labelled with the shot
// and its time) and its poster (a frame with the logo, at full resolution).
//   node scripts/trailer/contact.mjs [--out dir] [--final dir]
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ROOT } from "./lib.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const OUT = opt("--out", process.env.TRAILER_OUT ?? "/tmp/driftlings-trailer");
const FINAL = opt("--final", join(ROOT, "docs/trailer"));
const FONT = "/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf";
const film = join(FINAL, "driftlings-trailer.mp4");
const { edit } = JSON.parse(readFileSync(join(OUT, "edit", "main-plan.json"), "utf8"));
const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "contact-"));
const mmss = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, "0")}`;

// A frame from the middle of each clip as it shows in the cut (clear of its crossfades).
const tiles = edit.map((c, i) => {
  const a = c.start + c.x / 2, b = c.stop - (c.xNext ?? 0) / 2;
  const t = a + (b - a) * 0.55;
  const png = join(dir, `${i}.png`), tile = join(dir, `t${i}.png`);
  execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", t.toFixed(3), "-i", film, "-frames:v", "1", png]);
  execFileSync("magick", [png, "-resize", "480x270", "-gravity", "south", "-background", "#2a1a2e", "-splice", "0x30",
    "-font", FONT, "-pointsize", "17", "-fill", "#f9e6c8", "-annotate", "+0+6", `${i + 1}. ${c.shot}   ${mmss(a)}–${mmss(b)}`, tile]);
  return tile;
});
const rows = [];
for (let i = 0; i < tiles.length; i += 5) rows.push(tiles.slice(i, i + 5));
const margs = [];
for (const r of rows) margs.push("(", ...r.flatMap((f) => ["(", f, "-bordercolor", "#2a1a2e", "-border", "4", ")"]), "+append", ")");
execFileSync("magick", [...margs, "-background", "#2a1a2e", "-gravity", "west", "-append", "-quality", "86", join(FINAL, "contact.jpg")]);
console.log(join(FINAL, "contact.jpg"), `${tiles.length} shots`);

// The poster: the logo settled over the portal, the friends round the fire below it.
const portal = edit.find((c) => c.shot === "a3-portal");
const pt = portal.stop - (portal.xNext ?? 0) / 2 - 0.35;
execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", pt.toFixed(3), "-i", join(OUT, "edit", "main-picture.mp4"), "-frames:v", "1", "-q:v", "2", join(FINAL, "poster.jpg")]);
console.log(join(FINAL, "poster.jpg"), `at ${pt.toFixed(2)} s`);
rmSync(dir, { recursive: true, force: true });
