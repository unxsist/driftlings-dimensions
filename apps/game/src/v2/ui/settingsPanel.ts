import "./settingsPanel.css";
import { ICONS, loadFonts, plain, spFlowers, spLantern } from "./kit";
import { BUTTON_ART } from "./icons";
import { ACTION_NAME, DEFAULTS, DEFAULT_KEYS, PRESETS, keyLabel, saveSettings, settings, type Action, type Preset, type Settings } from "./settings";

type Tab = "graphics" | "audio" | "controls" | "gameplay" | "access";
const TABS: { id: Tab; name: string; icon: string }[] = [
  { id: "graphics", name: "Graphics", icon: ICONS.eye },
  { id: "audio", name: "Audio", icon: ICONS.music },
  { id: "controls", name: "Controls", icon: ICONS.controller },
  { id: "gameplay", name: "Gameplay", icon: ICONS.driftling },
  { id: "access", name: "Accessibility", icon: ICONS.person },
];
const FILL = ["moss", "rose", "sky", "butter", "lilac", "peach"];
const SCHEME_HELP = {
  orbit: "Drag to turn round the view · scroll or pinch to zoom · right-drag or Shift-drag to pan · double-click the ground to look there.",
  strategy: "Right-drag to turn · scroll or pinch to zoom · Space-drag or the screen edges to pan.",
  glade: "Drag the ground to move it · right-drag to turn · scroll or pinch to zoom.",
};

let lastTab: Tab = "graphics";

/**
 * The settings board: felt tabs on a birch frame, stitched sliders with wooden leaf knobs,
 * felt toggles, wooden keycaps. Changes show at once (so you see and hear them); Apply keeps
 * them, Back (or Esc) puts things as they were.
 */
export function openSettings(opts: { onClose?(): void } = {}): () => void {
  loadFonts();
  const original = structuredClone(settings());
  let draft: Settings = structuredClone(original);
  let tab: Tab = lastTab;
  let listening: Action | null = null;

  const root = document.createElement("div");
  root.className = "ls lf";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", "Settings");
  document.body.appendChild(root);

  const preview = () => saveSettings(structuredClone(draft));
  const close = (keep: boolean) => {
    if (!keep) saveSettings(original);
    removeEventListener("keydown", onKey, true);
    root.remove();
    opts.onClose?.();
  };
  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (listening) {
      e.preventDefault();
      if (e.key !== "Escape") {
        const k = e.key.toLowerCase();
        // A key can only do one thing: whatever had it gives it up.
        for (const a of Object.keys(draft.controls.keys) as Action[]) if (draft.controls.keys[a] === k) draft.controls.keys[a] = "";
        draft.controls.keys[listening] = k;
        preview();
      }
      listening = null;
      render();
      return;
    }
    if (e.key === "Escape") close(false);
  };
  addEventListener("keydown", onKey, true);
  // Keep the game from seeing clicks and wheels on the board.
  for (const ev of ["pointerdown", "pointerup", "wheel", "dblclick", "contextmenu"]) root.addEventListener(ev, (e) => e.stopPropagation());
  root.addEventListener("pointerdown", (e) => {
    if (e.target === root) close(false);
  });

  // Felt sliders with a stitched coloured ribbon and a wooden leaf knob; felt toggles; felt pills.
  const slider = (key: string, v: number, min: number, max: number, color: string) =>
    `<div class="ss" tabindex="0" role="slider" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${v}" data-k="${key}" data-min="${min}" data-max="${max}">
      <div class="track sp-pill stone"></div><div class="fill sp-pill ${color}" style="width:calc(${((v - min) / (max - min)) * 100}% + 14px)"></div>
      <img class="knob" src="/ui/knob.png" alt="" style="left:${((v - min) / (max - min)) * 100}%"></div>`;
  const toggle = (key: string, on: boolean) =>
    `<button class="tg sp-pill ${on ? "moss on" : "stone"}" role="switch" aria-checked="${on}" data-t="${key}"><span class="lbl">${on ? "On" : "Off"}</span><img class="knob" src="/ui/knob.png" alt=""></button>`;
  const seg = (key: string, options: [string, string][], v: string) =>
    `<div class="sg" data-seg="${key}">${options.map(([id, name]) => `<button data-v="${id}" class="sp-pill ${id === v ? "moss on" : "stone"}">${name}</button>`).join("")}</div>`;
  let fi = 0;
  const srow = (icon: string, label: string, key: string, v: number, min: number, max: number, fmt: (v: number) => string, sub = "") =>
    `<div class="row sp-pill"><span class="ic">${plain(icon)}</span><span class="lbl">${label}${sub ? `<small>${sub}</small>` : ""}</span>${slider(key, v, min, max, FILL[fi++ % FILL.length]!)}<span class="val" data-val="${key}">${fmt(v)}</span></div>`;
  const trow = (icon: string, label: string, key: string, on: boolean, sub = "") =>
    `<div class="row wide sp-pill"><span class="ic">${plain(icon)}</span><span class="lbl">${label}${sub ? `<small>${sub}</small>` : ""}</span>${toggle(key, on)}</div>`;
  const grow = (icon: string, label: string, control: string, sub = "") =>
    `<div class="row wide sp-pill"><span class="ic">${plain(icon)}</span><span class="lbl">${label}${sub ? `<small>${sub}</small>` : ""}</span>${control}</div>`;
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const times = (v: number) => `${v.toFixed(1)}×`;
  const signed = (v: number) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}`;

  const FMT: Record<string, (v: number) => string> = {};
  function body(): string {
    fi = 0;
    const g = draft.graphics, a = draft.audio, c = draft.controls, p = draft.gameplay, x = draft.access;
    const reg = (k: string, f: (v: number) => string) => (FMT[k] = f);
    [["graphics.renderScale", pct], ["graphics.bloom", pct], ["graphics.dofStrength", pct], ["graphics.godrays", pct], ["graphics.vignette", pct], ["graphics.grass", pct],
      ["graphics.wind", pct], ["graphics.haze", pct], ["graphics.sharpen", pct], ["graphics.grain", pct], ["graphics.exposure", pct], ["graphics.saturation", signed], ["graphics.contrast", pct], ["graphics.warmth", signed],
      ["audio.master", pct], ["audio.music", pct], ["audio.sfx", pct], ["audio.voices", pct],
      ["controls.camera.rotate", times], ["controls.camera.zoom", times], ["controls.camera.pan", times], ["access.uiScale", pct]].forEach(([k, f]) => reg(k as string, f as (v: number) => string));
    switch (tab) {
      case "graphics":
        return `<div class="cols">
          <div>
            <h3>${plain(ICONS.spark)} Quality</h3>
            ${grow(ICONS.star, "Preset", seg("graphics.preset", [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["ultra", "Ultra"], ["custom", "Custom"]], g.preset))}
            ${srow(ICONS.eye, "Render scale", "graphics.renderScale", g.renderScale, 0.5, 1, pct, "of your screen's resolution")}
            ${grow(ICONS.plus, "Upscaling", seg("graphics.upscaler", [["bilinear", "Smooth"], ["fsr", "FSR (sharp)"]], g.upscaler), "when rendering below 100%")}
            ${grow(ICONS.eye, "Anti-aliasing", seg("graphics.antialias", [["off", "Off"], ["fxaa", "FXAA"], ["smaa", "SMAA"], ["msaa", "MSAA 4×"], ["taa", "TAA"]], g.antialias), "smooth jagged edges")}
            ${grow(ICONS.planet, "Shadows", seg("graphics.shadows", [["off", "Off"], ["low", "Low"], ["medium", "Med"], ["high", "High"], ["ultra", "Ultra"]], g.shadows))}
            ${trow(ICONS.planet, "Soft shadows", "graphics.softShadows", g.softShadows)}
            ${trow(ICONS.eye, "Ambient occlusion", "graphics.ao", g.ao, "soft shading in creases and under things")}
            ${grow(ICONS.ff, "Frame rate cap", seg("graphics.fpsCap", [["0", "Off"], ["30", "30"], ["60", "60"], ["120", "120"]], String(g.fpsCap)))}
            ${grow(ICONS.ff, "Performance stats", seg("graphics.stats", [["off", "Off"], ["fps", "FPS"], ["full", "Full"]], g.stats), "or press F3")}
            <h3>${plain(ICONS.leaf)} World</h3>
            ${srow(ICONS.leaf, "Grass", "graphics.grass", g.grass, 0.2, 1.5, pct, "density")}
            ${srow(ICONS.wind, "Wind", "graphics.wind", g.wind, 0, 2, pct, "in the grass")}
            ${srow(ICONS.planet, "Haze", "graphics.haze", g.haze, 0, 1.6, pct, "distance fog")}
          </div>
          <div>
            <h3>${plain(ICONS.spark)} Look</h3>
            ${grow(ICONS.eye, "Depth of field", seg("graphics.dof", [["tilt", "Tilt-shift"], ["lens", "Lens"], ["off", "Off"]], g.dof), "the miniature blur, or a real lens")}
            ${srow(ICONS.eye, "Blur strength", "graphics.dofStrength", g.dofStrength, 0, 2, pct)}
            ${srow(ICONS.spark, "Bloom", "graphics.bloom", g.bloom, 0, 1.5, pct, "soft glow round lights")}
            ${srow(ICONS.star, "God rays", "graphics.godrays", g.godrays, 0, 1, pct, "sun shafts")}
            ${srow(ICONS.eye, "Vignette", "graphics.vignette", g.vignette, 0, 1, pct)}
            ${srow(ICONS.plus, "Sharpen", "graphics.sharpen", g.sharpen, 0, 1, pct)}
            ${srow(ICONS.spark, "Film grain", "graphics.grain", g.grain, 0, 0.3, pct)}
            <h3>${plain(ICONS.sun)} Colour</h3>
            ${srow(ICONS.sun, "Brightness", "graphics.exposure", g.exposure, 0.6, 1.6, pct)}
            ${srow(ICONS.spark, "Saturation", "graphics.saturation", g.saturation, -0.5, 0.8, signed)}
            ${srow(ICONS.eye, "Contrast", "graphics.contrast", g.contrast, 0.7, 1.4, pct)}
            ${srow(ICONS.sun, "Warmth", "graphics.warmth", g.warmth, -0.2, 0.3, signed)}
          </div></div>`;
      case "audio":
        return `<div class="cols one">
          <h3>${plain(ICONS.music)} Volume</h3>
          ${srow(ICONS.sound, "Master", "audio.master", a.master, 0, 1, pct)}
          ${srow(ICONS.music, "Music", "audio.music", a.music, 0, 1, pct)}
          ${srow(ICONS.spark, "Sound effects", "audio.sfx", a.sfx, 0, 1, pct)}
          ${srow(ICONS.voice, "Driftling voices", "audio.voices", a.voices, 0, 1, pct)}
          ${trow(ICONS.mute, "Quiet in the background", "audio.muteInBackground", a.muteInBackground, "when you switch to another window")}
        </div>`;
      case "controls": {
        const acts = Object.keys(DEFAULT_KEYS) as Action[];
        return `<div class="cols">
          <div>
            <h3>${plain(ICONS.eye)} Camera</h3>
            ${grow(ICONS.planet, "Style", seg("controls.camera.scheme", [["orbit", "Orbit"], ["strategy", "Strategy"], ["glade", "Glade"]], c.camera.scheme))}
            <p class="scheme-help">${SCHEME_HELP[c.camera.scheme]}</p>
            ${srow(ICONS.restart, "Turn speed", "controls.camera.rotate", c.camera.rotate, 0.3, 2.5, times)}
            ${srow(ICONS.plus, "Zoom speed", "controls.camera.zoom", c.camera.zoom, 0.3, 2.5, times)}
            ${srow(ICONS.map, "Pan speed", "controls.camera.pan", c.camera.pan, 0.3, 2.5, times)}
            ${trow(ICONS.eye, "Invert tilt", "controls.camera.invertY", c.camera.invertY)}
            ${trow(ICONS.map, "Pan at screen edges", "controls.camera.edgePan", c.camera.edgePan, "strategy style")}
          </div>
          <div>
            <h3>${plain(ICONS.keys)} Keys</h3>
            <div class="keys">${acts.map((k) => `<span>${ACTION_NAME[k]}</span><button class="kc ${listening === k ? "listening" : ""}" data-key="${k}">${listening === k ? "press a key…" : draft.controls.keys[k] ? keyLabel(draft.controls.keys[k]) : "—"}</button>`).join("")}</div>
            <p class="note">Click a key to change it. Space pauses too; arrow keys always pan. <button class="reset" data-resetkeys>Reset keys</button></p>
          </div></div>`;
      }
      case "gameplay":
        return `<div class="cols one">
          <h3>${plain(ICONS.driftling)} Play</h3>
          ${trow(ICONS.eye, "Slow time while aiming", "gameplay.aimSlowmo", p.aimSlowmo, "time eases a little while a skill hovers over a driftling")}
          ${trow(ICONS.map, "Show junction defaults", "gameplay.showDefaults", p.showDefaults, "the faint golden chevrons")}
          ${trow(ICONS.book, "Tips", "gameplay.hints", p.hints, "how-to-play notes on the first levels")}
          ${trow(ICONS.pause, "Pause when away", "gameplay.autoPause", p.autoPause, "when the window loses focus")}
          ${trow(ICONS.ff, "Start at double speed", "gameplay.fastStart", p.fastStart)}
        </div>`;
      case "access":
        return `<div class="cols one">
          <h3>${plain(ICONS.person)} Comfort</h3>
          ${srow(ICONS.plus, "Interface size", "access.uiScale", x.uiScale, 0.8, 1.4, pct)}
          ${trow(ICONS.wind, "Reduce motion", "access.reduceMotion", x.reduceMotion, "still lanterns, gentler camera")}
          ${trow(ICONS.nuke, "Screen shake", "access.screenShake", x.screenShake)}
          ${trow(ICONS.eye, "High contrast", "access.highContrast", x.highContrast, "bolder rings round driftlings and targets")}
          ${trow(ICONS.star, "Colour-safe skills", "access.colorSafe", x.colorSafe, "skill colours that stay distinct for colour-blind players")}
        </div>`;
    }
  }

  function render() {
    const scroll = root.querySelector(".board")?.scrollTop ?? 0;
    root.innerHTML = `
      <div class="frame">
        ${spLantern({ left: "-18px", top: -30, drop: 60, delay: -1.3 })}${spLantern({ right: "-18px", top: -30, drop: 100, size: 42, delay: -3.1 })}
        <div class="tabs" role="tablist">${TABS.map((t) => `<button class="tab ${t.id === tab ? "on" : ""}" role="tab" aria-selected="${t.id === tab}" data-tab="${t.id}">${plain(t.icon, t.id === tab ? "#fff" : "#6b4b2e", 2.2)}${t.name}</button>`).join("")}
          <img class="peeker" src="/ui/lemming_head.png" alt=""></div>
        <div class="logs"></div>
        <div class="board sp-panel">${body()}</div>
        ${spFlowers("fl")}${spFlowers("fr")}
        <div class="foot">
          <button class="sp-pbtn back">${BUTTON_ART.back!.replace("<svg ", '<svg width="24" height="24" ')} Back</button>
          <button class="reset" data-resettab>Defaults for this tab</button>
          <button class="peek sp-pill stone" title="Hold to see the game">${plain(ICONS.eye, "#4a3526", 2.2)} hold to peek</button>
          <button class="sp-pill moss apply">${BUTTON_ART.check!.replace("<svg ", '<svg width="24" height="24" ')} Apply Changes</button>
        </div>
      </div>`;
    const b = root.querySelector(".board");
    if (b) b.scrollTop = scroll;
    bind();
  }

  function get(path: string): unknown {
    return path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], draft);
  }
  function set(path: string, v: unknown) {
    const ks = path.split(".");
    const last = ks.pop()!;
    const o = ks.reduce<Record<string, unknown>>((o, k) => o[k] as Record<string, unknown>, draft as unknown as Record<string, unknown>);
    o[last] = v;
    // Touching a graphics detail makes the preset "custom"; picking a preset sets them all.
    const lookKeys = ["renderScale", "upscaler", "antialias", "shadows", "softShadows", "ao", "bloom", "dof", "dofStrength", "godrays", "vignette", "sharpen", "grass"];
    if (lookKeys.some((k) => path === `graphics.${k}`)) draft.graphics.preset = "custom";
    if (path === "graphics.preset" && v !== "custom") Object.assign(draft.graphics, PRESETS[v as Exclude<Preset, "custom">]);
    preview();
  }

  function bind() {
    root.querySelectorAll<HTMLButtonElement>("[data-tab]").forEach((b) => (b.onclick = () => {
      tab = lastTab = b.dataset.tab as Tab;
      listening = null;
      render();
    }));
    root.querySelectorAll<HTMLButtonElement>("[data-t]").forEach((b) => (b.onclick = () => {
      set(b.dataset.t!, !get(b.dataset.t!));
      render();
    }));
    root.querySelectorAll<HTMLElement>("[data-seg]").forEach((s) => s.querySelectorAll<HTMLButtonElement>("button").forEach((b) => (b.onclick = () => {
      const k = s.dataset.seg!;
      set(k, k === "graphics.fpsCap" ? Number(b.dataset.v) : b.dataset.v);
      render();
    })));
    root.querySelectorAll<HTMLButtonElement>("[data-key]").forEach((b) => (b.onclick = () => {
      listening = b.dataset.key as Action;
      render();
    }));
    const rk = root.querySelector<HTMLButtonElement>("[data-resetkeys]");
    if (rk) rk.onclick = () => {
      draft.controls.keys = { ...DEFAULT_KEYS };
      preview();
      render();
    };
    (root.querySelector("[data-resettab]") as HTMLButtonElement).onclick = () => {
      const t = tab === "access" ? "access" : tab;
      (draft as unknown as Record<string, unknown>)[t] = structuredClone((DEFAULTS as unknown as Record<string, unknown>)[t]);
      preview();
      render();
    };
    (root.querySelector(".back") as HTMLButtonElement).onclick = () => close(false);
    const peek = root.querySelector(".peek") as HTMLButtonElement;
    peek.onpointerdown = () => root.classList.add("peek", "peek-all");
    peek.onpointerup = peek.onpointerleave = () => root.classList.remove("peek", "peek-all");
    (root.querySelector(".apply") as HTMLButtonElement).onclick = () => close(true);
    root.querySelectorAll<HTMLElement>(".ss").forEach((el) => {
      const k = el.dataset.k!, min = Number(el.dataset.min), max = Number(el.dataset.max);
      const step = (max - min) / 20;
      const show = (v: number) => {
        const f = ((v - min) / (max - min)) * 100;
        (el.querySelector(".fill") as HTMLElement).style.width = `calc(${f}% + 14px)`;
        (el.querySelector(".knob") as HTMLElement).style.left = `${f}%`;
        el.setAttribute("aria-valuenow", String(v));
        const val = root.querySelector(`[data-val="${k}"]`);
        if (val) val.textContent = (FMT[k] ?? pct)(v);
      };
      const setV = (v: number) => {
        v = Math.round(Math.min(max, Math.max(min, v)) / (step / 5)) * (step / 5);
        set(k, Number(v.toFixed(3)));
        show(v);
        const seg = root.querySelector('[data-seg="graphics.preset"]');
        if (seg && k.startsWith("graphics.")) seg.querySelectorAll("button").forEach((b) => {
          const on = b.dataset.v === "custom";
          b.classList.toggle("on", on);
          b.classList.toggle("moss", on);
          b.classList.toggle("stone", !on);
        });
      };
      const at = (e: PointerEvent) => {
        const r = el.getBoundingClientRect();
        setV(min + ((e.clientX - r.left) / r.width) * (max - min));
      };
      el.onpointerdown = (e) => {
        el.setPointerCapture(e.pointerId);
        at(e);
        el.onpointermove = at;
        if (k.startsWith("graphics.")) root.classList.add("peek");
      };
      el.onpointerup = () => {
        el.onpointermove = null;
        root.classList.remove("peek");
      };
      el.onkeydown = (e) => {
        const v = get(k) as number;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") setV(v + step);
        else if (e.key === "ArrowLeft" || e.key === "ArrowDown") setV(v - step);
        else return;
        e.preventDefault();
      };
    });
  }

  render();
  (root.querySelector(".tab.on") as HTMLButtonElement | null)?.focus();
  return () => close(true);
}
