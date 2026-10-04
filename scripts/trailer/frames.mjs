// Frames from videos, as a contact sheet (for reviewing shots and cuts):
//   node scripts/trailer/frames.mjs <sheet.jpg> <cols> <width> <video@seconds> [video@seconds…]
// `video@a:b:n` takes n frames evenly from a to b seconds.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const [out, cols, width, ...specs] = process.argv.slice(2);
const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "frames-"));
const files = [];
for (const spec of specs) {
  const at = spec.lastIndexOf("@");
  const video = spec.slice(0, at), t = spec.slice(at + 1);
  const times = t.includes(":") ? (() => {
    const [a, b, n] = t.split(":").map(Number);
    return Array.from({ length: n }, (_, k) => a + ((b - a) * k) / Math.max(1, n - 1));
  })() : [Number(t)];
  for (const s of times) {
    const f = join(dir, `${files.length}.png`);
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-ss", s.toFixed(3), "-i", video, "-frames:v", "1", f]);
    files.push(f);
  }
}
execFileSync("node", [join(import.meta.dirname, "sheet.mjs"), out, cols, width, ...files], { stdio: "inherit" });
rmSync(dir, { recursive: true, force: true });
