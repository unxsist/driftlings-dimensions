import type { DirectionalLight, WebGPURenderer } from "three/webgpu";
import { look } from "../gfx/pipeline";
import { audio } from "../../audio";
import { applyUiPrefs } from "./kit";
import { onSettings, settings, type Settings } from "./settings";

/**
 * Put the settings into effect — now, and again whenever they change: render resolution,
 * the post look (bloom, tilt-shift, god rays, vignette), shadows, the audio mix, UI size and
 * motion. Returns a frame gate for the fps cap: call it each frame, draw only when it says so.
 */
export function bindSettings(o: { renderer: WebGPURenderer; sun?: DirectionalLight }) {
  const apply = (s: Settings) => {
    const g = s.graphics;
    const ratio = Math.min(devicePixelRatio, 2) * g.resolution;
    if (Math.abs(o.renderer.getPixelRatio() - ratio) > 1e-3) {
      o.renderer.setPixelRatio(ratio);
      o.renderer.setSize(innerWidth, innerHeight, false);
    }
    look.bloomStrength.value = g.bloom;
    look.tilt.value = g.tiltShift;
    look.godrays.value = g.godrays;
    look.vignette.value = g.vignette;
    if (o.sun) o.sun.castShadow = g.shadows;
    audio.setVolumes({ master: s.audio.master, music: s.audio.music, sfx: s.audio.sfx, voice: s.audio.voices });
    applyUiPrefs({ uiScale: s.access.uiScale, reduceMotion: s.access.reduceMotion });
  };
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
    /** Draw this frame? (the fps cap) */
    frame(now: number): boolean {
      const cap = settings().graphics.fpsCap;
      if (!cap) return true;
      if (now - lastFrame < 1000 / cap - 2) return false;
      lastFrame = now;
      return true;
    },
    /** Re-apply the audio mix (after audio starts on the first click). */
    audio: () => apply(settings()),
  };
}
