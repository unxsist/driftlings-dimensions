// Render the trailer's shots frame by frame (1920×1080, 60 fps, the game on the virtual clock).
//   node scripts/trailer/render.mjs [--scout] [--out dir] <shot|all> [shot…]
// --scout steps through each shot but only saves stills (its first, middle and last frames) to
// <out>/scout/, to check framing before a full render. Full renders go to <out>/shots/<name>.mp4.
// Needs the game's dev server (TRAILER_BASE, default http://localhost:5202). One browser at a time.
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { launch, open, ready, freeze, encoder, grab, still, FPS } from "./lib.mjs";
import { SHOTS } from "./shots.mjs";

const args = process.argv.slice(2);
const scout = args.includes("--scout");
const outAt = args.indexOf("--out");
const OUT = outAt >= 0 ? args[outAt + 1] : process.env.TRAILER_OUT ?? "/tmp/driftlings-trailer";
const names = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--out");
const list = names.includes("all") ? SHOTS : names.map((n) => SHOTS.find((s) => s.name === n) ?? (() => { throw new Error("no shot " + n); })());
mkdirSync(join(OUT, scout ? "scout" : "shots"), { recursive: true });

/** Frames of camera warm-up before a shot's first recorded frame (the TAA history settles). */
const WARM = 24;
const timesFile = join(OUT, "render-times.json");
const times = existsSync(timesFile) ? JSON.parse(readFileSync(timesFile, "utf8")) : {};

const browser = await launch();
for (const shot of list) {
  const t0 = Date.now();
  const { ctx, page, cdp, logs } = await open(browser, shot.path, { saves: shot.saves, settings: shot.settings, route: shot.route ? (p) => shot.route(p, OUT) : undefined });
  try {
    await ready(page, shot.ready ?? "() => window.__cinema && (!window.__v2 || window.__v2.sim)", shot.settle ?? 2500);
    await freeze(page, cdp);
    const run = (js, arg) => page.evaluate(js, arg);
    const step = (n = 1, ms = 1000 / 60) => page.evaluate(async ([n, ms]) => { for (let i = 0; i < n; i++) await window.__clock.step(ms); }, [n, ms]);
    /** Play on (fast, then frame by frame) until the sim is `WARM` ticks short of `tick`. */
    const untilTick = async (tick) => {
      await page.evaluate(async ([tick, warm]) => {
        const sim = () => window.__v2.sim;
        while (sim().tick < tick - warm - 40 && !sim().finished) await window.__clock.step(50);
        while (sim().tick < tick - warm && !sim().finished) await window.__clock.step(1000 / 60);
      }, [tick, WARM]);
    };
    const h = { page, run, step, untilTick, WARM };
    if (shot.setup) await shot.setup(h);
    const keys = typeof shot.keys === "function" ? await shot.keys(h) : shot.keys;
    const frames = Math.round(shot.secs * FPS);
    // The camera holds at its first key while the picture settles, then the move starts.
    // (A shot without keys leaves the camera to the page: the editor's, the hub's.)
    if (keys) {
      const { at: _at, ...first } = keys[0];
      await run((k) => window.__cinema.cam(k), first);
    }
    if (shot.tod) await run(([a]) => window.__cinema.tod(a, a, 0), [shot.tod[0]]);
    await step(WARM);
    if (keys) await run(([k, e]) => window.__cinema.track(k, e), [keys, shot.ease ?? "inOut"]);
    if (shot.tod) await run(([a, b, s]) => window.__cinema.tod(a, b, s, "inOut"), [shot.tod[0], shot.tod[1], shot.secs]);
    if (shot.start) await shot.start(h);
    // The sim's events, by the frame they land on (the edit lays the game's sounds on them).
    await run(() => {
      window.__shotEvents = [];
      window.__shotFrame = 0;
      const ev = window.__v2?.session?.debug?.events;
      if (!ev || ev.__logged) return;
      ev.__logged = true;
      const orig = ev.handle.bind(ev);
      ev.handle = (evs) => {
        for (const e of evs) if (e.t !== "turn" && e.t !== "land") window.__shotEvents.push({ f: window.__shotFrame, ...e, pos: undefined });
        return orig(evs);
      };
    });
    const stills = scout ? new Set([0, Math.floor(frames / 2), frames - 1]) : null;
    const enc = scout ? null : encoder(join(OUT, "shots", `${shot.name}.mp4`));
    let empty = 0;
    for (let i = 0; i < frames; i++) {
      if (shot.frame) await shot.frame(h, i, frames);
      await page.evaluate((i) => (window.__shotFrame = i), i);
      // Title cards on their cue (shot.cards: { at: seconds, spec } shows one, { at, hide, fade } takes them away).
      for (const c of shot.cards ?? []) {
        if (Math.round(c.at * FPS) !== i) continue;
        if (c.hide) await run(([f]) => window.__cinema.uncard(undefined, f), [c.fade ?? 0.6]);
        else await run((sp) => window.__cinema.card(sp), c.spec);
      }
      // (A step that drew nothing would repeat the last picture: count them.)
      if (!(await page.evaluate(() => window.__clock.step().then(() => window.__clock.drawn)))) empty++;
      if (enc) await enc.write(await grab(cdp));
      else if (stills.has(i)) await still(cdp, join(OUT, "scout", `${shot.name}-${i === 0 ? "a" : i === frames - 1 ? "c" : "b"}.png`));
    }
    if (enc) await enc.close();
    if (!scout) writeFileSync(join(OUT, "shots", `${shot.name}.events.json`), JSON.stringify(await run(() => window.__shotEvents ?? [])));
    const secs = (Date.now() - t0) / 1000;
    if (!scout) times[shot.name] = { secs, frames };
    if (empty) logs.unshift(`[render] ${empty} steps drew nothing`);
    console.log(`${shot.name}: ${frames} frames in ${secs.toFixed(0)} s${logs.length ? "\n  " + logs.slice(0, 8).join("\n  ") : ""}`);
  } catch (e) {
    console.log(`${shot.name}: FAILED ${e.stack ?? e}\n  ${logs.slice(0, 8).join("\n  ")}`);
  }
  await ctx.close();
}
if (!scout) writeFileSync(timesFile, JSON.stringify(times, null, 1));
await browser.close();
