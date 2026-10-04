// Cut the trailer: the shots (render.mjs) laid on the music's beat grid with soft crossfades, the
// soundtrack rendered offline from the game's own audio (audio-render.ts) with the game's sounds
// on the picture's events, loudness normalised, encoded.
//   node scripts/trailer/edit.mjs [main|short|all] [--out dir] [--final dir]
// Shots are read from <out>/shots; the finished films go to <final> (docs/trailer by default).
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, launch, BASE } from "./lib.mjs";

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const OUT = opt("--out", process.env.TRAILER_OUT ?? "/tmp/driftlings-trailer");
const FINAL = opt("--final", join(ROOT, "docs/trailer"));
const which = args.find((a) => ["main", "short", "all"].includes(a)) ?? "all";
const SHOTS = join(OUT, "shots");
mkdirSync(FINAL, { recursive: true });
mkdirSync(join(OUT, "edit"), { recursive: true });

// ─── The beat grid ───────────────────────────────────────────────────────────
/** The Meadow theme: 92 beats a minute, four to the bar. */
const BAR = (60 / 92) * 4;

/**
 * An edit: clips on the timeline. Each clip says which shot, where on the timeline it takes over
 * (`at`, seconds: the middle of the crossfade into it), the shot's own time at that moment (`src`),
 * and how long the crossfade into it is (`x`, seconds; 0: a cut). A clip runs until the next one.
 */
function cut(clips, end) {
  return clips.map((c, i) => {
    const next = clips[i + 1];
    const xNext = next?.x ?? 0;
    const start = c.at - (c.x ?? 0) / 2;
    const stop = next ? next.at + xNext / 2 : end;
    return { ...c, x: c.x ?? 0, xNext, start, stop, srcStart: c.src - (c.at - start), srcStop: c.src + (stop - c.at) };
  });
}

// ─── The main cut (about 82 s) ───────────────────────────────────────────────
/** The title theme (the main menu's): 66 beats a minute. It opens the trailer, four bars long. */
const TBAR = (60 / 66) * 4;
/** Where the Meadow theme comes in (its first downbeat): after the title theme's four bars. */
const M0 = 4 * TBAR;
const m = (bars) => M0 + bars * BAR;
const MAIN_END = m(25.3);
const MAIN = cut([
  // Dawn at the campfire (the title theme).
  { shot: "a1-dawn", at: 0, src: 0 },
  { shot: "a2-campfire", at: 1.5 * TBAR, src: 0.45, x: 0.8 },
  { shot: "a3-portal", at: 2.5 * TBAR, src: 0.45, x: 0.8 },
  // They set off: a skill for each obstacle, a bar each (the Meadow theme comes in).
  { shot: "b1-builder", at: m(0), src: 0.15, x: 0.2 },
  { shot: "b2-basher", at: m(1), src: 0.68, x: 0.2 },
  { shot: "b3-climber", at: m(2), src: 0.4, x: 0.2 },
  { shot: "b4-kite", at: m(3), src: 0.5, x: 0.2 },
  { shot: "b5-guide", at: m(4), src: 0.4, x: 0.2 },
  // Through every world, the day passing, with close looks between.
  { shot: "c1-windmill", at: m(5), src: 0.2, x: 0.35 },
  { shot: "c1-ducks", at: m(6), src: 0.5, x: 0.3 },
  { shot: "d1-felt", at: m(6.5), src: 0.5, x: 0.3 },
  { shot: "c2-prism", at: m(7), src: 0.25, x: 0.3 },
  { shot: "c2-warp", at: m(8), src: 0.4, x: 0.3 },
  { shot: "d3-waterfall", at: m(8.5), src: 0.5, x: 0.3 },
  { shot: "c3-whale", at: m(9), src: 0.3, x: 0.4 },
  { shot: "d5-farisles", at: m(10.5), src: 0.5, x: 0.4 },
  { shot: "c4-tide", at: m(11), src: 0.7, x: 0.35 },
  { shot: "d4-spirit", at: m(12), src: 0.4, x: 0.35 },
  { shot: "c5-village", at: m(13), src: 0.5, x: 0.35 },
  // The galaxy, then home.
  { shot: "g1-galaxy", at: m(14), src: 0.4, x: 0.6 },
  { shot: "e1-home", at: m(16), src: 0.32, x: 0.6 },
  { shot: "e2-finish", at: m(17.5), src: 0.75, x: 0.4 },
  // Make your own, share them, and the end card.
  { shot: "f1-create", at: m(19.5), src: 0.3, x: 0.6 },
  { shot: "f2-hub", at: m(21.5), src: 0.3, x: 0.5 },
  { shot: "f3-end", at: m(23), src: 0.45, x: 0.8 },
], MAIN_END);

const MAIN_AUDIO = {
  duration: MAIN_END + 1.5,
  music: [
    { world: "title", start: 0, fadeIn: 2.5, end: M0 + 1.2, fadeOut: 1.6, stems: [{ t: 0, set: { base: 1, melody: 1, rhythm: 0.5, tension: 0, triumph: 0 } }] },
    {
      world: "meadow", start: M0, fadeIn: 0.25, end: MAIN_END + 1.2, fadeOut: 4.5,
      stems: [
        { t: 0, set: { base: 1, rhythm: 1, melody: 1, tension: 0, triumph: 0 } },
        { t: m(16) - 0.3, tau: 0.8, set: { triumph: 1 } },
        { t: m(19.5), tau: 1.2, set: { triumph: 0.5 } },
        { t: m(23), tau: 1.5, set: { rhythm: 0.45, triumph: 0.8 } },
      ],
    },
  ],
  // A star chimes as the logo settles over the portal.
  stingers: [{ t: 3 * TBAR, kind: "star", level: 3 }],
};

// ─── The 30-second cut ───────────────────────────────────────────────────────
const S0 = 0;
const s = (bars) => S0 + bars * BAR;
const SHORT_END = s(11.6);
const SHORT = cut([
  { shot: "a2-campfire", at: 0, src: 0.4 },
  { shot: "a3-portal", at: s(1.25), src: 1.6, x: 0.5 },
  { shot: "b1-builder", at: s(2.5), src: 0.15, x: 0.2 },
  { shot: "b4-kite", at: s(3.5), src: 0.9, x: 0.2 },
  { shot: "c1-windmill", at: s(4), src: 0.2, x: 0.3 },
  { shot: "c2-prism", at: s(5), src: 0.45, x: 0.3 },
  { shot: "c3-whale", at: s(5.5), src: 0.6, x: 0.3 },
  { shot: "c5-village", at: s(6.25), src: 0.8, x: 0.3 },
  { shot: "e1-home", at: s(7), src: 0.2, x: 0.4 },
  { shot: "e2-finish", at: s(8), src: 1.8, x: 0.3 },
  { shot: "f3-end", at: s(9.25), src: 0.35, x: 0.6 },
], SHORT_END);

const SHORT_AUDIO = {
  duration: SHORT_END + 1.5,
  music: [{
    world: "meadow", start: S0, fadeIn: 1.2, end: SHORT_END + 1.2, fadeOut: 3.5,
    stems: [
      { t: 0, set: { base: 1, rhythm: 0.6, melody: 1, tension: 0, triumph: 0 } },
      { t: s(2.5) - 0.2, tau: 0.4, set: { rhythm: 1 } },
      { t: s(7) - 0.3, tau: 0.8, set: { triumph: 1 } },
      { t: s(9.25), tau: 1.5, set: { rhythm: 0.5, triumph: 0.7 } },
    ],
  }],
  stingers: [],
};

// ─── The game's sounds, on the picture's events ──────────────────────────────
/** What the game plays for an event (play/simEvents.ts), a little under the music. */
function soundsFor(e, chain) {
  switch (e.t) {
    case "work": return e.kind === "bridge" ? [{ sfx: "brick", volume: 0.7 }] : e.kind === "tunnel" ? [{ sfx: "bash", volume: 0.6 }] : [{ sfx: "dig", volume: 0.6 }];
    case "open": return [{ sfx: "collectGolden", pitch: 1.1, volume: 0.55 }];
    case "explode": return [{ sfx: "explode", volume: 0.5 }];
    case "guide": case "post": return [{ sfx: "signpost", volume: 0.8 }];
    case "soar": return [{ sfx: "gravityFlip", pitch: 1.15, volume: 0.6 }, { voice: "wheee", volume: 0.8 }];
    case "warp": return [{ sfx: "teleport", pitch: 0.8, volume: 0.7 }];
    case "prism": return [{ sfx: "collectGem", pitch: 1.2, volume: 0.7 }];
    case "light": return [{ sfx: "perspectiveAlign", volume: 0.5 }];
    case "door": return [{ sfx: "shift", volume: 0.6 }];
    case "lit": return [{ sfx: "collectGolden", pitch: 1.4, volume: 0.7 }];
    case "tide": return [{ sfx: e.high ? "tideIn" : "tideOut", volume: 0.8 }];
    case "wash": return [{ sfx: "splash", volume: 0.6 }, { voice: "wheee", volume: 0.7 }];
    case "bounce": return [{ sfx: "land", pitch: 1.7, volume: 0.5 }];
    case "saved": return [{ sfx: "exitSaved", pitch: 1 + Math.min(10, chain - 1) * 0.06, volume: 0.55 }, ...(e.id % 3 === 0 ? [{ voice: "yay", volume: 0.6 }] : [])];
    default: return [];
  }
}

/** The sound cues for an edit: each clip's events inside the part of the shot it shows. */
function cues(edit) {
  const sfx = [], voices = [], stingers = [];
  for (const c of edit) {
    const f = join(SHOTS, `${c.shot}.events.json`);
    if (!existsSync(f)) continue;
    const evs = JSON.parse(readFileSync(f, "utf8"));
    let chain = 0, last = -1e9;
    // Sounds only while the clip is the one on screen (from the middle of its crossfade in to the middle of the one out).
    const showA = c.srcStart + c.x / 2, showB = c.srcStop - c.xNext / 2;
    for (const e of evs) {
      const st = e.f / 60;
      if (e.t === "saved") {
        chain = e.tick - last <= 40 ? chain + 1 : 1;
        last = e.tick;
      }
      if (st < showA || st > showB) continue;
      const t = c.start + (st - c.srcStart);
      for (const s of soundsFor(e, chain)) {
        if (s.sfx) sfx.push({ t, name: s.sfx, pitch: s.pitch, volume: s.volume });
        else voices.push({ t: t + 0.05, kind: s.voice, seed: e.id ?? 1, volume: s.volume });
      }
    }
    // The win at the finish: just after the last Driftling home in the finish shot.
    if (c.shot === "e2-finish") {
      const lastSaved = evs.filter((e) => e.t === "saved").pop();
      if (lastSaved) stingers.push({ t: c.start + (lastSaved.f / 60 + 0.55 - c.srcStart), kind: "win" });
    }
  }
  // Not too many at once: at most one of a kind every 0.12 s.
  sfx.sort((a, b) => a.t - b.t);
  const kept = [];
  for (const s of sfx) if (!kept.some((k) => k.name === s.name && Math.abs(k.t - s.t) < 0.12)) kept.push(s);
  return { sfx: kept, voices: voices.slice(0, 40), stingers };
}

// ─── The soundtrack (offline, in the browser) ────────────────────────────────
async function soundtrack(name, plan) {
  const hash = createHash("sha1").update(JSON.stringify(plan)).digest("hex").slice(0, 12);
  const wav = join(OUT, "edit", `${name}-${hash}.wav`);
  if (existsSync(wav)) return wav;
  const browser = await launch();
  const page = await browser.newPage();
  await page.goto(`${BASE}/@fs${ROOT}/scripts/trailer/blank.html`);
  const url = `/@fs${ROOT}/scripts/trailer/audio-render.ts`;
  const t0 = Date.now();
  const b64 = await page.evaluate(async ([url, plan]) => (await import(url)).render(plan), [url, plan]);
  await browser.close();
  writeFileSync(wav, Buffer.from(b64, "base64"));
  console.log(`  soundtrack ${name}: ${plan.duration.toFixed(1)} s rendered in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return wav;
}

/** Two-pass loudness normalisation to −14 LUFS (true peak −1 dB). */
function loudnorm(input, output) {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-i", input, "-af", "loudnorm=I=-14:TP=-1:LRA=11:print_format=json", "-f", "null", "-"], { encoding: "utf8" });
  const a = r.stderr.lastIndexOf("{");
  const j = JSON.parse(r.stderr.slice(a, r.stderr.indexOf("}", a) + 1));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", input, "-af",
    `loudnorm=I=-14:TP=-1:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true:print_format=summary`,
    "-ar", "48000", output]);
  return j;
}

// ─── The picture ─────────────────────────────────────────────────────────────
function picture(edit, end, out, { fadeIn = 1.2, fadeOut = 2 } = {}) {
  const ins = [], parts = [];
  edit.forEach((c, i) => {
    ins.push("-i", join(SHOTS, `${c.shot}.mp4`));
    const len = c.stop - c.start;
    if (c.srcStart < -1e-3) throw new Error(`${c.shot}: starts ${(-c.srcStart).toFixed(2)} s before its shot does`);
    parts.push(`[${i}:v]trim=start=${c.srcStart.toFixed(4)}:duration=${len.toFixed(4)},setpts=PTS-STARTPTS,fps=60,format=yuv420p,settb=1/60[v${i}]`);
  });
  let last = "v0";
  edit.slice(1).forEach((c, k) => {
    const i = k + 1;
    const dur = Math.max(1 / 60, c.x);
    parts.push(`[${last}][v${i}]xfade=transition=fade:duration=${dur.toFixed(4)}:offset=${c.start.toFixed(4)}[x${i}]`);
    last = `x${i}`;
  });
  parts.push(`[${last}]trim=duration=${end.toFixed(4)},fade=t=in:st=0:d=${fadeIn},fade=t=out:st=${(end - fadeOut).toFixed(3)}:d=${fadeOut}[vout]`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...ins, "-filter_complex", parts.join(";"), "-map", "[vout]", "-c:v", "libx264", "-preset", "slow", "-crf", "10", "-pix_fmt", "yuv420p", "-r", "60", out], { stdio: "inherit" });
}

async function make(name, edit, end, audio) {
  const missing = edit.filter((c) => !existsSync(join(SHOTS, `${c.shot}.mp4`))).map((c) => c.shot);
  if (missing.length) throw new Error(`${name}: shots not rendered yet: ${missing.join(", ")}`);
  const short = [];
  for (const c of edit) {
    const d = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", join(SHOTS, `${c.shot}.mp4`)]).toString());
    if (c.srcStop > d + 1e-3) short.push(`${c.shot} needs ${c.srcStop.toFixed(2)} s, the shot is ${d.toFixed(2)} s`);
    if (c.srcStart < -1e-3) short.push(`${c.shot} starts ${(-c.srcStart).toFixed(2)} s before its shot`);
  }
  if (short.length) throw new Error(`${name}:\n  ${short.join("\n  ")}`);
  if (args.includes("--check")) return console.log(`${name}: fits`);
  const t0 = Date.now();
  const c = cues(edit);
  const plan = { ...audio, sfx: c.sfx, voices: c.voices, stingers: [...(audio.stingers ?? []), ...c.stingers] };
  writeFileSync(join(OUT, "edit", `${name}-plan.json`), JSON.stringify({ edit, plan }, null, 1));
  const wav = await soundtrack(name, plan);
  const norm = join(OUT, "edit", `${name}-norm.wav`);
  const ln = loudnorm(wav, norm);
  const vid = join(OUT, "edit", `${name}-picture.mp4`);
  picture(edit, end, vid);
  const file = join(FINAL, name === "main" ? "driftlings-trailer.mp4" : "driftlings-trailer-30s.mp4");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", vid, "-i", norm, "-map", "0:v", "-map", "1:a",
    "-c:v", "libx264", "-preset", "slow", "-crf", "18", "-profile:v", "high", "-level", "4.2", "-pix_fmt", "yuv420p", "-r", "60",
    "-c:a", "aac", "-b:a", "256k", "-ar", "48000", "-af", `afade=t=out:st=${(end - 1.5).toFixed(2)}:d=1.5`, "-t", end.toFixed(3), "-movflags", "+faststart", file]);
  console.log(`${name}: ${file} (${end.toFixed(1)} s, input ${ln.input_i} LUFS → −14) in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  return file;
}

if (which === "main" || which === "all") await make("main", MAIN, MAIN_END, MAIN_AUDIO);
if (which === "short" || which === "all") await make("short", SHORT, SHORT_END, SHORT_AUDIO);
export { MAIN, SHORT, MAIN_END, SHORT_END };
