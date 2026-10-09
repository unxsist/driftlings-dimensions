// The Godot port's sound bank: the web build's procedural audio (packages/audio) rendered offline
// in headless Chromium into Ogg Vorbis files under godot/assets/audio, with a manifest the game
// reads (godot/assets/audio/bank.json). Music loops seamlessly (its reverb tail folded onto its
// start); effects and voices come in a few takes (they're random), stingers per world (in its key).
//   node scripts/port/audio-bank.mjs [music|sfx|voice|stinger …]
import { build } from "../../node_modules/.pnpm/esbuild@0.28.1/node_modules/esbuild/lib/main.js";
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";

const OUT = "godot/assets/audio";
const TMP = `${homedir()}/.cache/driftlings-audio`;
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });
const want = new Set(process.argv.slice(2));
const all = want.size === 0;

/** The worlds that play: the five, the main menu's title island, the galaxy. */
const WORLDS = ["meadow", "crystal", "cloud", "mushroom", "cove", "title", "constellation"];
/** The effects the game plays (play/simEvents.ts, play/session.ts, the menus). */
const SFX = ["assign", "bash", "blockerPlant", "brick", "collectGem", "collectGolden", "dig", "exitSaved", "explode", "gravityFlip", "land", "nuke", "paddle", "pause", "perspectiveAlign",
  "raft", "rewind", "shift", "signpost", "spawnDoor", "splash", "splatPoof", "teleport", "uiBack", "uiClick", "uiHover", "unpause", "tideIn", "tideOut"];
/** Effects in the world's key (pitch snapped to its scale): one set per world. */
const KEYED = new Set(["exitSaved", "brick"]);
const VOICES = ["hup", "wheee", "ohno", "yay", "letsgo", "hmm", "yawn"];
const STINGERS = ["win", "lose", "secret", "star"];
const TAKES = 3, VOICE_SEEDS = 6;

const js = await build({ entryPoints: ["scripts/port/audio/entry.ts"], bundle: true, write: false, format: "iife", target: "es2022" });
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", headless: true, args: ["--autoplay-policy=no-user-gesture-required"] });
const page = await browser.newPage();
await page.setContent(`<script>${js.outputFiles[0].text}</script>`);

const bank = { music: {}, ambience: {}, sfx: {}, voice: {}, stinger: {} };
async function job(j, file) {
  const r = await page.evaluate((j) => globalThis.renderJob(j), j);
  const wavFile = `${TMP}/x.wav`;
  writeFileSync(wavFile, Buffer.from(r.wav, "base64"));
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", wavFile, "-c:a", "libvorbis", "-q:a", j.kind === "music" ? "5" : "4", `${OUT}/${file}.ogg`]);
  process.stdout.write(`${file} (${r.seconds.toFixed(1)} s)\n`);
  return r;
}

if (all || want.has("music")) {
  for (const w of WORLDS) {
    await job({ kind: "music", world: w, sections: 8 }, `music_${w}`);
    bank.music[w] = `music_${w}`;
    await job({ kind: "ambience", world: w, seconds: 40 }, `amb_${w}`);
    bank.ambience[w] = `amb_${w}`;
  }
}
if (all || want.has("sfx")) {
  for (const name of SFX) {
    const worlds = KEYED.has(name) ? WORLDS.slice(0, 5) : ["meadow"];
    for (const w of worlds) {
      const files = [];
      for (let k = 0; k < TAKES; k++) {
        const file = `sfx_${name}${KEYED.has(name) ? `_${w}` : ""}_${k}`;
        await job({ kind: "sfx", name, world: w, pitch: 1 }, file);
        files.push(file);
      }
      bank.sfx[KEYED.has(name) ? `${name}:${w}` : name] = files;
    }
  }
}
if (all || want.has("voice")) {
  for (const v of VOICES) {
    bank.voice[v] = [];
    for (let s = 0; s < VOICE_SEEDS; s++) {
      const file = `voice_${v}_${s}`;
      await job({ kind: "voice", voice: v, seed: 1000 + s * 7919 }, file);
      bank.voice[v].push(file);
    }
  }
}
if (all || want.has("stinger")) {
  for (const s of STINGERS) for (const w of WORLDS.slice(0, 5)) {
    const file = `stinger_${s}_${w}`;
    await job({ kind: "stinger", stinger: s, world: w, level: 1 }, file);
    bank.stinger[`${s}:${w}`] = file;
  }
}
await browser.close();
rmSync(`${TMP}/x.wav`, { force: true });
if (all) writeFileSync(`${OUT}/bank.json`, JSON.stringify(bank, null, 1) + "\n");
