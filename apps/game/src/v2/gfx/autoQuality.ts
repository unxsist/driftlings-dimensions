import { PRESETS, hadSavedSettings, settings, updateSettings, type Preset } from "../ui/settings";
import { SAVE_PREFIX } from "../ui/saves";
import { touchScreen } from "../ui/kit";

/**
 * Picks a graphics preset for this device on the first launch, so a tablet or a modest laptop
 * starts smooth and a strong desktop starts beautiful. A first guess comes from what the device
 * says about itself (WebGL only, a touch screen); then, once the scene is up, the real frame
 * rate is measured and the preset stepped down until it holds 45 fps. Players who already have
 * settings saved, or who change the preset themselves, are never second-guessed.
 *
 * Its state (localStorage `driftlings.autoQuality`): absent before the first launch,
 * "measuring" until a verdict, then "done" (or "skipped" for players who came with settings).
 */
const KEY = SAVE_PREFIX + "autoQuality";
const LADDER: Exclude<Preset, "custom">[] = ["low", "medium", "high", "ultra"];
/** Frame rate a preset must hold (median over a sample). */
const MIN_FPS = 45;
/** Seconds to let a scene settle after it appears or the preset changes (shaders compile). */
const SETTLE = 2.5;
const SAMPLE = 4;

function state(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return "skipped";
  }
}
function setState(v: string) {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* private mode: it'll guess again next visit */
  }
}

function applyPreset(p: Exclude<Preset, "custom">) {
  updateSettings((s) => Object.assign(s.graphics, PRESETS[p], { preset: p }));
}

/** The first guess, before anything is drawn. */
function guess(webgpu: boolean): Exclude<Preset, "custom"> {
  if (!webgpu) return "low";
  if (touchScreen()) return "medium";
  return "high";
}

/** Call once a page has its renderer. */
export function autoQuality(webgpu: boolean) {
  if (new URLSearchParams(location.search).has("noauto")) return;
  let st = state();
  if (st === null) {
    if (hadSavedSettings) return setState("skipped");
    setState((st = "measuring"));
    const g = guess(webgpu);
    if (settings().graphics.preset !== g) applyPreset(g);
  }
  if (st !== "measuring") return;
  measure();
}

function measure() {
  const times: number[] = [];
  let last = 0, settleUntil = 0, chosenBy: Preset = settings().graphics.preset;
  const loaded = () => !document.getElementById("loading") || document.getElementById("loading")!.classList.contains("gone");
  const tick = (now: number) => {
    const g = settings().graphics;
    // The player chose for themselves: their word stands.
    if (g.preset !== chosenBy) return setState("done");
    const dt = (now - last) / 1000;
    last = now;
    if (!loaded() || document.hidden || dt <= 0 || dt > 0.5) {
      settleUntil = now + SETTLE * 1000;
      times.length = 0;
    } else if (now > settleUntil) times.push(dt);
    if (times.length && times.reduce((a, b) => a + b, 0) >= SAMPLE) {
      const sorted = [...times].sort((a, b) => a - b), median = sorted[sorted.length >> 1]!;
      const fps = 1 / median, at = LADDER.indexOf(g.preset as Exclude<Preset, "custom">);
      if (fps < MIN_FPS && at > 0) {
        applyPreset(LADDER[at - 1]!);
        chosenBy = settings().graphics.preset;
        times.length = 0;
        settleUntil = now + SETTLE * 1000;
        console.info(`[quality] ${Math.round(fps)} fps on ${g.preset}: trying ${chosenBy}`);
      } else {
        console.info(`[quality] ${Math.round(fps)} fps on ${g.preset}: keeping it`);
        return setState("done");
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame((t) => {
    last = t;
    settleUntil = t + SETTLE * 1000;
    requestAnimationFrame(tick);
  });
}
