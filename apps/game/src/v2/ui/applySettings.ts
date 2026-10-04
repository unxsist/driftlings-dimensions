import { PCFShadowMap, PCFSoftShadowMap, type DirectionalLight, type WebGPURenderer } from "three/webgpu";
import { look, type Post } from "../gfx/pipeline";
import { audio } from "../audio";
import { applyUiPrefs } from "./kit";
import { actionOf, onSettings, settings, updateSettings, type Settings } from "./settings";
import { PerfStats } from "../gfx/stats";
import { countFrame } from "../net/telemetry";

/**
 * The game's own grade (the Sunset Portal look), under the player's colour settings. Haze scales
 * each world's own (`theme.haze`, times the level's `weather.haze`): 0.5625 keeps the Meadow's
 * (0.8) where it was when the slider ignored the world.
 */
// tilt: the miniature blur under the player's strength (the mockups keep the island crisp).
const GRADE = { saturation: 0.3, contrast: 1.1, bloom: 1, vignette: 0.85, exposure: 1.02, haze: 0.5625, tilt: 0.6 };

const SHADOW_SIZE = { off: 0, low: 1024, medium: 2048, high: 3072, ultra: 4096 } as const;

/**
 * Put the settings into effect — now, and again whenever they change (so the settings board
 * previews them live): the post chain (anti-aliasing, AO, depth of field, render scale…), the
 * look (bloom, god rays, vignette, grain, colour), shadows, grass and haze, the audio mix, UI
 * size and motion. Returns a frame gate for the fps cap and an FPS counter.
 */
export function bindSettings(o: {
  renderer: WebGPURenderer;
  sun?: DirectionalLight;
  post?: Post;
  world?: { setHaze?(k: number): void; setGrass?(k: number): void; grass?: { wind: { value: number } } };
}) {
  let shadowKey = "";
  const apply = (s: Settings) => {
    const g = s.graphics;
    const ratio = Math.min(devicePixelRatio, 2);
    if (Math.abs(o.renderer.getPixelRatio() - ratio) > 1e-3) {
      o.renderer.setPixelRatio(ratio);
      o.renderer.setSize(innerWidth, innerHeight, false);
    }
    o.post?.configure({ aa: g.antialias, ao: g.ao, dof: g.dof, godrays: g.godrays > 0 && g.shadows !== "off", sharpen: g.sharpen, renderScale: g.renderScale, upscaler: g.upscaler });
    look.bloomStrength.value = g.bloom * GRADE.bloom;
    look.tilt.value = g.dof === "off" ? 0 : g.dofStrength * (g.dof === "tilt" ? GRADE.tilt : 1);
    look.godrays.value = g.godrays;
    look.vignette.value = g.vignette * GRADE.vignette;
    look.vibrance.value = g.saturation + GRADE.saturation;
    look.contrast.value = g.contrast * GRADE.contrast;
    look.warmth.value = g.warmth;
    look.grain.value = g.grain;
    o.renderer.toneMappingExposure = g.exposure * GRADE.exposure;
    // Shadows: on/off, map size, soft or crisp (a changed size needs a fresh shadow map).
    const key = `${g.shadows}|${g.softShadows}`;
    if (o.sun && key !== shadowKey) {
      shadowKey = key;
      const size = SHADOW_SIZE[g.shadows] ?? 2048;
      o.sun.castShadow = size > 0;
      o.renderer.shadowMap.enabled = size > 0;
      o.renderer.shadowMap.type = g.softShadows ? PCFSoftShadowMap : PCFShadowMap;
      // (three.js resizes the shadow map itself when mapSize changes.)
      if (size > 0) o.sun.shadow.mapSize.set(size, size);
      o.sun.shadow.radius = g.softShadows ? 3 : 1;
    }
    // The world multiplies in its own haze and the level's (world/shell.ts).
    o.world?.setHaze?.(g.haze * GRADE.haze);
    o.world?.setGrass?.(g.grass);
    if (o.world?.grass) o.world.grass.wind.value = g.wind;
    stats.setMode(q.has("stats") && g.stats === "off" ? "full" : g.stats);
    audio.setVolumes({ master: s.audio.master, music: s.audio.music, sfx: s.audio.sfx, voice: s.audio.voices, ambience: s.audio.ambience });
    audio.setOptions?.({ spatial: s.audio.spatial, uiSounds: s.audio.menuSounds });
    applyUiPrefs({ uiScale: s.access.uiScale, reduceMotion: s.access.reduceMotion });
  };
  const stats = new PerfStats(o.renderer);
  const q = new URLSearchParams(location.search);
  // F3 cycles the stats panel: off → FPS → full.
  addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key !== "F3") return;
    e.preventDefault();
    const next = { off: "fps", fps: "full", full: "off" } as const;
    updateSettings((s) => (s.graphics.stats = next[s.graphics.stats]));
  });
  // The audio keys work on every page (mute, volume, music and ambience on and off). A toggled
  // channel remembers its level for when it comes back.
  const was = { master: 0, music: 0, ambience: 0 };
  const toggle = (s: Settings, k: keyof typeof was) => {
    if (s.audio[k] > 0) (was[k] = s.audio[k]), (s.audio[k] = 0);
    else s.audio[k] = was[k] || 0.7;
  };
  addEventListener("keydown", (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (e.metaKey || e.ctrlKey || e.altKey || t?.closest("input, textarea, [contenteditable]") || document.querySelector(".ls .kc.listening")) return;
    const a = actionOf(e.key);
    if (a === "mute") updateSettings((s) => toggle(s, "master"));
    else if (a === "musicToggle") updateSettings((s) => toggle(s, "music"));
    else if (a === "ambienceToggle") updateSettings((s) => toggle(s, "ambience"));
    else if (a === "volUp" || a === "volDown") updateSettings((s) => (s.audio.master = Math.round(Math.min(1, Math.max(0, s.audio.master + (a === "volUp" ? 0.1 : -0.1))) * 100) / 100));
  });
  apply(settings());
  onSettings(apply);
  addEventListener("resize", () => o.renderer.setSize(innerWidth, innerHeight, false));
  document.addEventListener("visibilitychange", () => {
    if (!settings().audio.muteInBackground) return;
    if (document.hidden) audio.suspend();
    else audio.resume();
  });
  let lastFrame = 0;
  return {
    /** Draw this frame? (the fps cap; also starts the frame for the performance stats) */
    frame(now: number): boolean {
      const cap = settings().graphics.fpsCap;
      if (cap && now - lastFrame < 1000 / cap - 2) return false;
      lastFrame = now;
      stats.begin(now);
      countFrame();
      return true;
    },
    /** The frame has been rendered (call after world.render() / pipeline.render()). */
    end: () => stats.end(),
    stats,
    /** Re-apply the audio mix (after audio starts on the first click). */
    audio: () => apply(settings()),
  };
}
