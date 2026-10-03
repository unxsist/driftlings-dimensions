import { loadTimes } from "../gfx/stats";
import { onModelProgress } from "../gfx/assets";

/**
 * The loading screen: the logo on a felt banner hung from a branch, a felt ribbon filling below
 * it, and what's happening now (markup in each page's HTML, styles in public/ui/loading.css).
 * Its markup is in each page's HTML (so it shows before any script has run); this fills the
 * bar from weighted stages, and fades it out once the first real frame is on screen.
 *
 *   const load = loading({ level: 2, models: 4, world: 3, shaders: 2 });
 *   load.begin("level", t("load.growing"));  …  load.end("level");
 */
export function loading<K extends string>(weights: Record<K, number>) {
  const el = document.getElementById("loading");
  const bar = el?.querySelector<HTMLElement>(".bar i") ?? null;
  const text = el?.querySelector<HTMLElement>("p") ?? null;
  const frac = Object.fromEntries(Object.keys(weights).map((k) => [k, 0])) as Record<K, number>;
  const started: Partial<Record<K, number>> = {};
  const sum = Object.values<number>(weights).reduce((a, b) => a + b, 0);
  let shown = 0;
  const paint = () => {
    let done = 0;
    for (const k in weights) done += weights[k] * Math.min(1, frac[k]);
    // Never go backwards (a stage that learns it's bigger than it thought).
    shown = Math.max(shown, done / sum);
    if (bar) bar.style.setProperty("--p", shown.toFixed(3));
  };
  const api = {
    /** A stage starts (and says what's happening, in the player's words: "Growing the island…"). */
    begin(k: K, label?: string) {
      started[k] = performance.now();
      if (label && text) text.textContent = label;
    },
    /** Part of a stage is done (0…1). */
    part(k: K, f: number) {
      frac[k] = Math.max(frac[k], f);
      paint();
    },
    end(k: K) {
      frac[k] = 1;
      const t = started[k];
      if (t !== undefined) loadTimes[k] = performance.now() - t;
      paint();
    },
    /** The model downloads fill this stage as their bytes arrive (and time it). */
    models(k: K) {
      const t0 = performance.now();
      const stop = onModelProgress((loaded, total) => {
        if (!total) return;
        api.part(k, loaded / total);
        if (loaded >= total) loadTimes[k] = performance.now() - t0;
      });
      return stop;
    },
    /** Everything's ready and a frame is on screen: fade the loading screen away. */
    finish() {
      for (const k in weights) frac[k] = 1;
      paint();
      loadTimes.total = performance.now();
      if (!el) return;
      el.classList.add("gone");
      setTimeout(() => el.remove(), 700);
    },
  };
  return api;
}
