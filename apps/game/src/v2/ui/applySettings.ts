import { PCFShadowMap, PCFSoftShadowMap, type DirectionalLight, type WebGPURenderer } from "three/webgpu";
import { look, type Post } from "../gfx/pipeline";
import { audio } from "../../audio";
import { applyUiPrefs } from "./kit";
import { onSettings, settings, type Settings } from "./settings";

/** The game's own grade (the Sunset Portal look), under the player's colour settings. */
const GRADE = { saturation: 0.3, contrast: 1.1, bloom: 1, vignette: 0.85, exposure: 1.02, haze: 0.45 };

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
    look.tilt.value = g.dof === "off" ? 0 : g.dofStrength;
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
    o.world?.setHaze?.(g.haze * GRADE.haze);
    o.world?.setGrass?.(g.grass);
    if (o.world?.grass) o.world.grass.wind.value = g.wind;
    fps.hidden = !g.showFps;
    audio.setVolumes({ master: s.audio.master, music: s.audio.music, sfx: s.audio.sfx, voice: s.audio.voices });
    applyUiPrefs({ uiScale: s.access.uiScale, reduceMotion: s.access.reduceMotion });
  };
  const fps = document.createElement("div");
  fps.style.cssText = "position:fixed;left:50%;bottom:4px;transform:translateX(-50%);z-index:60;font:12px ui-monospace,Menlo,monospace;color:#fff;background:rgba(40,25,50,.55);padding:1px 8px;border-radius:8px;pointer-events:none";
  document.body.appendChild(fps);
  apply(settings());
  onSettings(apply);
  addEventListener("resize", () => o.renderer.setSize(innerWidth, innerHeight, false));
  document.addEventListener("visibilitychange", () => {
    if (!settings().audio.muteInBackground) return;
    if (document.hidden) audio.suspend();
    else audio.resume();
  });
  let lastFrame = 0, frames = 0, fpsT = performance.now();
  return {
    /** Draw this frame? (the fps cap; also counts frames for the FPS readout) */
    frame(now: number): boolean {
      const cap = settings().graphics.fpsCap;
      if (cap && now - lastFrame < 1000 / cap - 2) return false;
      lastFrame = now;
      frames++;
      if (now - fpsT > 500) {
        if (!fps.hidden) fps.textContent = `${Math.round((frames * 1000) / (now - fpsT))} fps`;
        frames = 0;
        fpsT = now;
      }
      return true;
    },
    /** Re-apply the audio mix (after audio starts on the first click). */
    audio: () => apply(settings()),
  };
}
