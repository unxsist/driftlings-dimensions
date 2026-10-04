import "./settingsPanel.css";
import type { Skill } from "@driftlings/pathsim";
import { ICONS, disc, hungLantern, kitIcon, loadFonts, plain, rig, skillFeltFor, type FeltColor, type KitIcon } from "./kit";
import { DEFAULTS, DEFAULT_KEYS, PRESETS, saveSettings, settings, type Action, type Preset, type Settings } from "./settings";
import { LOCALES, LOCALE_NAMES, locale, num, onLocale, pct as percent, t } from "../i18n";
import { PROLOGUE_URL } from "../teach/prologue";
import { browserSaysNo } from "../net/telemetry";

type Tab = "graphics" | "audio" | "controls" | "gameplay" | "access" | "account";
/** The tabs, each in its own felt (the logo's colours): its tab and the plaques on its board. */
const TABS: { id: Tab; icon: string; felt: FeltColor }[] = [
  { id: "graphics", icon: ICONS.eye, felt: "sky" },
  { id: "audio", icon: ICONS.sound, felt: "pink" },
  { id: "controls", icon: ICONS.controller, felt: "lilac" },
  { id: "gameplay", icon: ICONS.leaf, felt: "moss" },
  { id: "access", icon: ICONS.person, felt: "butter" },
  { id: "account", icon: ICONS.driftling, felt: "teal" },
];
const FILL = ["moss", "rose", "sky", "butter", "lilac", "peach"];
/** The keys that matter while playing (Gameplay tab); Controls lists them all. */
const PLAY_KEYS: Action[] = ["pause", "speed", "rewind", "restart", "nuke", "rateDown", "rateUp", "menu"];
const AUDIO_KEYS: Action[] = ["mute", "volUp", "volDown", "musicToggle", "ambienceToggle"];
/** The skill discs in the accessibility preview (their felt colours, both palettes). */
const PREVIEW: Skill[] = ["guide", "builder", "basher", "digger", "floater", "bomber"];

/** A little embroidered picture (running-stitch lines): a cottage, trees and clouds. */
const EMBROIDERY = `<svg class="emb" viewBox="0 0 240 130" aria-hidden="true" fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="2.6" stroke-dasharray="5 3.5">
  <path d="M8 118c40-6 80-8 120-6s70 4 104 0" stroke="#7fa84c"/>
  <path d="M86 112V76h56v36" stroke="#c9845a"/><path d="M78 80l36-28 36 28" stroke="#c4433a"/><path d="M106 112V92h14v20" stroke="#8a5a33"/>
  <path d="M128 86h8v8h-8z" stroke="#e8b64a"/><path d="M134 58V44h8v20" stroke="#8a5a33"/>
  <path d="M40 112V86" stroke="#8a5a33"/><path d="M40 86c-16 0-20-22-4-26 2-12 20-12 22 0 14 4 10 26-6 26z" stroke="#6f9a40"/>
  <path d="M196 112V90" stroke="#8a5a33"/><path d="M196 90c-12 0-15-16-3-19 2-9 15-9 16 0 11 3 8 19-5 19z" stroke="#6f9a40"/>
  <path d="M30 30c0-8 12-10 15-4 3-6 14-4 13 3 7 0 7 9 0 9H33c-6 0-7-8-3-8z" stroke="#8fb6d8"/>
  <path d="M170 22c0-7 10-8 13-3 3-5 12-3 11 3 6 0 6 8 0 8h-21c-5 0-6-7-3-8z" stroke="#8fb6d8"/>
  <g stroke="#f3a6c0" stroke-dasharray="0"><circle cx="62" cy="114" r="3"/><circle cx="160" cy="114" r="3"/><circle cx="214" cy="116" r="3"/></g>
</svg>`;

/** How a key reads on a keycap (named keys in the player's language). */
function keyLabel(k: string): string {
  const named: Record<string, string> = {
    " ": t("settings.k.space"), escape: t("settings.k.esc"), enter: t("settings.k.enter"), tab: t("settings.k.tab"), shift: t("settings.k.shift"), control: t("settings.k.ctrl"),
    alt: "Alt", meta: "⌘", arrowup: "↑", arrowdown: "↓", arrowleft: "←", arrowright: "→", backspace: "⌫",
  };
  return named[k] ?? (k.length === 1 ? k.toUpperCase() : k[0]!.toUpperCase() + k.slice(1));
}

let lastTab: Tab = "graphics";

/**
 * The settings board (docs/art/ref/ui-settings-lantern-felt.png): felt folder tabs on a frame of
 * lashed logs, a cream felt board in two columns with sewn header plaques, stitched sliders with
 * wooden leaf knobs, felt On/Off toggles, wooden keycaps; Back and Apply hang from the frame's
 * bottom log, lanterns from the top log's ends. Changes show at once (so you see and hear them);
 * Apply keeps them, Back (or Esc) puts things as they were.
 */
export function openSettings(opts: { onClose?(): void } = {}): () => void {
  loadFonts();
  const original = structuredClone(settings());
  let draft: Settings = structuredClone(original);
  // The language row shows the one in use (`?lang=` can differ from the saved one); picking another saves it.
  draft.gameplay.language = locale();
  let tab: Tab = lastTab;
  let listening: Action | null = null;

  const root = document.createElement("div");
  root.className = "ls lf";
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-label", t("settings.title"));
  document.body.appendChild(root);
  const rigging = rig(root);

  const preview = () => saveSettings(structuredClone(draft));
  /** Stops the Account tab listening for account changes. */
  let stopAccount: (() => void) | null = null;
  const close = (keep: boolean) => {
    if (!keep) saveSettings(original);
    removeEventListener("keydown", onKey, true);
    watch.disconnect();
    rigging.destroy();
    stopAccount?.();
    stopLocale();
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
  /** Keeps the plush over the open tab, the choices on one line and the scroll fades right as things resize. */
  const watch = new ResizeObserver(() => {
    placePlush();
    fitChoices();
    edges();
  });
  // Keep the game from seeing clicks and wheels on the board.
  for (const ev of ["pointerdown", "pointerup", "wheel", "dblclick", "contextmenu"]) root.addEventListener(ev, (e) => e.stopPropagation());
  root.addEventListener("pointerdown", (e) => {
    if (e.target === root) close(false);
  });

  // Felt sliders with a stitched coloured ribbon and a wooden leaf knob; felt toggles; felt pills.
  const slider = (key: string, v: number, min: number, max: number, color: string) =>
    `<div class="ss" tabindex="0" role="slider" aria-valuemin="${min}" aria-valuemax="${max}" aria-valuenow="${v}" data-k="${key}" data-min="${min}" data-max="${max}">
      <div class="track sp-pill stone"></div><div class="fill sp-pill ${color}" style="width:calc(${((v - min) / (max - min)) * 100}% + 16px)"></div>
      <img class="knob" src="/ui/kit/knob.webp" alt="" style="left:${((v - min) / (max - min)) * 100}%"></div>`;
  // On is moss felt with cream letters, Off plain stone felt with brown ink (red would read as an error).
  const toggle = (key: string, on: boolean) =>
    `<button class="tg sp-pill ${on ? "moss on" : "stone"}" role="switch" aria-checked="${on}" data-t="${key}"><span class="st">${on ? t("settings.on") : t("settings.off")}</span><img class="knob" src="/ui/kit/knob.webp" alt=""></button>`;
  /** A row of choices; `own`: each named in its own language (the language list), and marked so. */
  const seg = (key: string, options: [string, string][], v: string, own = false) =>
    `<div class="sg" data-seg="${key}">${options.map(([id, name]) => `<button data-v="${id}" class="sp-pill ${id === v ? "moss on" : "stone"}"${own ? ` lang="${id}"` : ""}>${name}</button>`).join("")}</div>`;
  let fi = 0;
  /** A row's words: the label and its subline (on a narrow board they part, the subline running under the control). */
  const lbl = (label: string, sub: string) => `<span class="txt"><span class="lbl">${label}</span>${sub ? `<small class="sub">${sub}</small>` : ""}</span>`;
  const srow = (icon: string, label: string, key: string, v: number, min: number, max: number, fmt: (v: number) => string, sub = "") =>
    `<div class="row"><span class="ic">${plain(icon)}</span>${lbl(label, sub)}${slider(key, v, min, max, FILL[fi++ % FILL.length]!)}<span class="val" data-val="${key}">${fmt(v)}</span></div>`;
  const trow = (icon: string, label: string, key: string, on: boolean, sub = "") =>
    `<div class="row wide"><span class="ic">${plain(icon)}</span>${lbl(label, sub)}${toggle(key, on)}</div>`;
  const grow = (icon: string, label: string, control: string, sub = "") =>
    `<div class="row wide"><span class="ic">${plain(icon)}</span>${lbl(label, sub)}${control}</div>`;
  /** A sewn header plaque: a felt label with a leaf sprig. */
  // The open tab's felt, read when the board is drawn (the tab changes while settings is open).
  const head = (icon: string, title: string) => {
    const felt = TABS.find((t) => t.id === tab)?.felt ?? "cream";
    return `<h3 class="plq sp-pill ${felt}" data-felt="${felt}"><span class="ic">${plain(icon, "currentColor", 2.4)}</span>${title}<i class="sp-sprig"></i></h3>`;
  };
  const keyRow = (k: Action) => `<div class="krow"><span>${t(`settings.key.${k}`)}</span><button class="kc sp-key ${listening === k ? "listening" : ""}" data-key="${k}">${listening === k ? t("settings.pressKey") : draft.controls.keys[k] ? keyLabel(draft.controls.keys[k]) : "—"}</button></div>`;
  const pct = (v: number) => percent(v);
  const times = (v: number) => `${num(v, 1)}×`;
  const signed = (v: number) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}`;

  const FMT: Record<string, (v: number) => string> = {};
  function body(): string {
    fi = 0;
    const g = draft.graphics, a = draft.audio, c = draft.controls, p = draft.gameplay, x = draft.access;
    const reg = (k: string, f: (v: number) => string) => (FMT[k] = f);
    [["graphics.renderScale", pct], ["graphics.bloom", pct], ["graphics.dofStrength", pct], ["graphics.godrays", pct], ["graphics.vignette", pct], ["graphics.grass", pct],
      ["graphics.wind", pct], ["graphics.haze", pct], ["graphics.sharpen", pct], ["graphics.grain", pct], ["graphics.exposure", pct], ["graphics.saturation", signed], ["graphics.contrast", pct], ["graphics.warmth", signed],
      ["audio.master", pct], ["audio.music", pct], ["audio.sfx", pct], ["audio.voices", pct], ["audio.ambience", pct],
      ["controls.camera.rotate", times], ["controls.camera.zoom", times], ["controls.camera.pan", times], ["access.uiScale", pct]].forEach(([k, f]) => reg(k as string, f as (v: number) => string));
    const off = t("settings.off");
    switch (tab) {
      case "graphics":
        return `<div class="cols">
          <div class="col">
            ${head(ICONS.spark, t("settings.g.quality"))}
            ${grow(ICONS.star, t("settings.g.preset"), seg("graphics.preset", [["low", t("settings.g.low")], ["medium", t("settings.g.medium")], ["high", t("settings.g.high")], ["ultra", t("settings.g.ultra")], ["custom", t("settings.g.custom")]], g.preset))}
            ${srow(ICONS.eye, t("settings.g.renderScale"), "graphics.renderScale", g.renderScale, 0.5, 1, pct, t("settings.g.renderScaleSub"))}
            ${grow(ICONS.plus, t("settings.g.upscaling"), seg("graphics.upscaler", [["bilinear", t("settings.g.smooth")], ["fsr", t("settings.g.fsr")]], g.upscaler), t("settings.g.upscalingSub"))}
            ${grow(ICONS.eye, t("settings.g.aa"), seg("graphics.antialias", [["off", off], ["fxaa", "FXAA"], ["smaa", "SMAA"], ["msaa", "MSAA 4×"], ["taa", "TAA"]], g.antialias), t("settings.g.aaSub"))}
            ${grow(ICONS.planet, t("settings.g.shadows"), seg("graphics.shadows", [["off", off], ["low", t("settings.g.low")], ["medium", t("settings.g.med")], ["high", t("settings.g.high")], ["ultra", t("settings.g.ultra")]], g.shadows))}
            ${trow(ICONS.planet, t("settings.g.softShadows"), "graphics.softShadows", g.softShadows)}
            ${trow(ICONS.eye, t("settings.g.ao"), "graphics.ao", g.ao, t("settings.g.aoSub"))}
            ${grow(ICONS.ff, t("settings.g.fpsCap"), seg("graphics.fpsCap", [["0", off], ["30", "30"], ["60", "60"], ["120", "120"]], String(g.fpsCap)))}
            ${grow(ICONS.ff, t("settings.g.stats"), seg("graphics.stats", [["off", off], ["fps", "FPS"], ["full", t("settings.g.full")]], g.stats), t("settings.g.statsSub"))}
            ${head(ICONS.leaf, t("settings.g.world"))}
            ${srow(ICONS.leaf, t("settings.g.grass"), "graphics.grass", g.grass, 0.2, 1.5, pct, t("settings.g.grassSub"))}
            ${srow(ICONS.wind, t("settings.g.wind"), "graphics.wind", g.wind, 0, 2, pct, t("settings.g.windSub"))}
            ${srow(ICONS.planet, t("settings.g.haze"), "graphics.haze", g.haze, 0, 1.6, pct, t("settings.g.hazeSub"))}
          </div>
          <div class="col">
            ${head(ICONS.spark, t("settings.g.look"))}
            ${grow(ICONS.eye, t("settings.g.dof"), seg("graphics.dof", [["tilt", t("settings.g.tilt")], ["lens", t("settings.g.lens")], ["off", off]], g.dof), t("settings.g.dofSub"))}
            ${srow(ICONS.eye, t("settings.g.blur"), "graphics.dofStrength", g.dofStrength, 0, 2, pct)}
            ${srow(ICONS.spark, t("settings.g.bloom"), "graphics.bloom", g.bloom, 0, 1.5, pct, t("settings.g.bloomSub"))}
            ${srow(ICONS.star, t("settings.g.godrays"), "graphics.godrays", g.godrays, 0, 1, pct, t("settings.g.godraysSub"))}
            ${srow(ICONS.eye, t("settings.g.vignette"), "graphics.vignette", g.vignette, 0, 1, pct)}
            ${srow(ICONS.plus, t("settings.g.sharpen"), "graphics.sharpen", g.sharpen, 0, 1, pct)}
            ${srow(ICONS.spark, t("settings.g.grain"), "graphics.grain", g.grain, 0, 0.3, pct)}
            ${head(ICONS.sun, t("settings.g.colour"))}
            ${srow(ICONS.sun, t("settings.g.brightness"), "graphics.exposure", g.exposure, 0.6, 1.6, pct)}
            ${srow(ICONS.spark, t("settings.g.saturation"), "graphics.saturation", g.saturation, -0.5, 0.8, signed)}
            ${srow(ICONS.eye, t("settings.g.contrast"), "graphics.contrast", g.contrast, 0.7, 1.4, pct)}
            ${srow(ICONS.sun, t("settings.g.warmth"), "graphics.warmth", g.warmth, -0.2, 0.3, signed)}
          </div></div>`;
      case "audio":
        return `<div class="cols">
          <div class="col">
            ${head(ICONS.sound, t("settings.a.head"))}
            ${srow(ICONS.sound, t("settings.a.master"), "audio.master", a.master, 0, 1, pct)}
            ${srow(ICONS.music, t("settings.a.music"), "audio.music", a.music, 0, 1, pct)}
            ${srow(ICONS.spark, t("settings.a.sfx"), "audio.sfx", a.sfx, 0, 1, pct)}
            ${srow(ICONS.voice, t("settings.a.voices"), "audio.voices", a.voices, 0, 1, pct)}
            ${srow(ICONS.wind, t("settings.a.ambience"), "audio.ambience", a.ambience, 0, 1, pct)}
            <div class="divider"><i></i></div>
            ${trow(ICONS.mute, t("settings.a.quiet"), "audio.muteInBackground", a.muteInBackground, t("settings.a.quietSub"))}
            ${trow(ICONS.headphones, t("settings.a.spatial"), "audio.spatial", a.spatial, t("settings.a.spatialSub"))}
            ${trow(ICONS.bell, t("settings.a.menuSounds"), "audio.menuSounds", a.menuSounds, t("settings.a.menuSoundsSub"))}
          </div>
          <div class="col">
            ${head(ICONS.keys, t("settings.a.keys"))}
            <div class="keys one">${AUDIO_KEYS.map(keyRow).join("")}</div>
            <div class="note-card small">${EMBROIDERY}
              <p>${t("settings.a.note")}</p></div>
          </div></div>`;
      case "controls": {
        const acts = (Object.keys(DEFAULT_KEYS) as Action[]).filter((a) => !AUDIO_KEYS.includes(a));
        return `<div class="cols">
          <div class="col">
            ${head(ICONS.eye, t("settings.c.camera"))}
            ${grow(ICONS.planet, t("settings.c.style"), seg("controls.camera.scheme", [["orbit", t("settings.c.orbit")], ["strategy", t("settings.c.strategy")], ["glade", t("settings.c.glade")]], c.camera.scheme))}
            <p class="scheme-help">${t(`settings.c.help.${c.camera.scheme}`)}</p>
            ${srow(ICONS.restart, t("settings.c.turnSpeed"), "controls.camera.rotate", c.camera.rotate, 0.3, 2.5, times)}
            ${srow(ICONS.plus, t("settings.c.zoomSpeed"), "controls.camera.zoom", c.camera.zoom, 0.3, 2.5, times)}
            ${srow(ICONS.map, t("settings.c.panSpeed"), "controls.camera.pan", c.camera.pan, 0.3, 2.5, times)}
            ${trow(ICONS.eye, t("settings.c.invert"), "controls.camera.invertY", c.camera.invertY)}
            ${trow(ICONS.map, t("settings.c.edgePan"), "controls.camera.edgePan", c.camera.edgePan, t("settings.c.edgePanSub"))}
          </div>
          <div class="col">
            ${head(ICONS.keys, t("settings.c.keys"))}
            <div class="keys">${acts.map(keyRow).join("")}</div>
            <p class="note">${t("settings.c.note")} <button class="reset" data-resetkeys>${t("settings.c.reset")}</button></p>
          </div></div>`;
      }
      case "gameplay":
        return `<div class="cols">
          <div class="col">
            ${head(ICONS.leaf, t("settings.p.play"))}
            ${grow(ICONS.driftling, t("settings.p.start"), seg("gameplay.startLevels", [["ready", t("settings.p.start.ready")], ["now", t("settings.p.start.now")]], p.startLevels), t("settings.p.startSub"))}
            ${trow(ICONS.eye, t("settings.p.slowmo"), "gameplay.aimSlowmo", p.aimSlowmo, t("settings.p.slowmoSub"))}
            ${grow(ICONS.map, t("settings.p.pathHints"), seg("gameplay.pathHints", (["full", "subtle", "off"] as const).map((k) => [k, t(`settings.p.pathHints.${k}`)] as [string, string]), p.pathHints), t("settings.p.pathHintsSub"))}
            ${trow(ICONS.map, t("settings.p.defaults"), "gameplay.showDefaults", p.showDefaults, t("settings.p.defaultsSub"))}
            ${trow(ICONS.book, t("settings.p.tips"), "gameplay.hints", p.hints, t("settings.p.tipsSub"))}
            ${trow(ICONS.pause, t("settings.p.away"), "gameplay.autoPause", p.autoPause, t("settings.p.awaySub"))}
            ${trow(ICONS.ff, t("settings.p.fast"), "gameplay.fastStart", p.fastStart)}
            ${grow(ICONS.book, t("settings.p.lesson"), `<div class="sg"><button class="sp-pill sky" data-lesson>${t("settings.p.lessonGo")}</button></div>`, t("settings.p.lessonSub"))}
          </div>
          <div class="col">
            ${head(ICONS.voice, t("settings.p.language"))}
            ${grow(ICONS.voice, t("settings.p.languageRow"), seg("gameplay.language", LOCALES.map((l) => [l, LOCALE_NAMES[l]] as [string, string]), p.language, true))}
            ${head(ICONS.keys, t("settings.p.keys"))}
            <div class="keys one">${PLAY_KEYS.map(keyRow).join("")}</div>
            <p class="note">${t("settings.p.note")}</p>
          </div></div>`;
      case "account":
        return `<div class="cols">
          <div class="col">
            ${head(ICONS.driftling, t("settings.acc.you"))}
            <div class="hb-account inline acct-slot"><p class="muted">${t("settings.acc.finding")}</p></div>
            ${head(ICONS.lock, t("settings.priv.title"))}
            ${browserSaysNo()
              ? `<div class="row wide"><span class="ic">${plain(ICONS.eye)}</span>${lbl(t("settings.priv.share"), t("settings.priv.dnt"))}<button class="tg sp-pill stone" role="switch" aria-checked="false" disabled><span class="st">${t("settings.off")}</span><img class="knob" src="/ui/kit/knob.webp" alt=""></button></div>`
              : trow(ICONS.eye, t("settings.priv.share"), "privacy.shareStats", draft.privacy.shareStats, t("settings.priv.shareSub"))}
            <p class="note">${t("settings.priv.note")}</p>
          </div>
          <div class="col">
            ${head(ICONS.planet, t("settings.acc.community"))}
            <div class="note-card">${EMBROIDERY}
              <p>${t("settings.acc.note1")}</p>
              <p>${t("settings.acc.note2")}</p></div>
          </div></div>`;
      case "access":
        return `<div class="cols">
          <div class="col">
            ${head(ICONS.person, t("settings.x.comfort"))}
            ${srow(ICONS.plus, t("settings.x.uiScale"), "access.uiScale", x.uiScale, 0.8, 1.4, pct)}
            ${trow(ICONS.wind, t("settings.x.motion"), "access.reduceMotion", x.reduceMotion, t("settings.x.motionSub"))}
            ${trow(ICONS.nuke, t("settings.x.shake"), "access.screenShake", x.screenShake)}
            ${trow(ICONS.eye, t("settings.x.contrast"), "access.highContrast", x.highContrast, t("settings.x.contrastSub"))}
            ${trow(ICONS.star, t("settings.x.colourSafe"), "access.colorSafe", x.colorSafe, t("settings.x.colourSafeSub"))}
          </div>
          <div class="col">
            ${head(ICONS.eye, t("settings.x.preview"))}
            <div class="note-card preview">
              <div class="pv-discs">${PREVIEW.map((s) => `<span class="sp-disc" style="--disc:${disc(skillFeltFor(s, x.colorSafe))}">${kitIcon(s as KitIcon)}</span>`).join("")}</div>
              <p>${t("settings.x.previewNote")}</p>
            </div>
          </div></div>`;
    }
  }

  function render() {
    const scroll = root.querySelector(".board > .scroll")?.scrollTop ?? 0;
    root.innerHTML = `
      <div class="frame">
        <div class="tabs" role="tablist">${TABS.map((tb) => `<button class="tab sp-tab ${tb.id === tab ? "on" : ""}" role="tab" aria-selected="${tb.id === tab}" data-tab="${tb.id}" data-felt="${tb.felt}">${plain(tb.icon, "#fffaf0", 2.7)}<span>${t(`settings.tab.${tb.id}`)}</span>${tb.id === tab ? '<i class="sp-bloom tb"></i>' : ""}</button>`).join("")}<i class="sp-plush peek" aria-hidden="true"></i></div>
        <div class="box">
          <div class="board sp-panel"><div class="scroll">${body()}</div></div>
          <div class="logs sp-frame hollow"></div>
          <div class="ftop" data-anchor="ftop"></div>
          <div class="fbot" data-anchor="fbot"></div>
          ${hungLantern({ anchor: "ftop", left: "-30px", drop: 58, size: 62, cls: "fl" })}${hungLantern({ anchor: "ftop", right: "-30px", drop: 64, size: 58, cls: "fr" })}
          <i class="sp-bloom d1" aria-hidden="true"></i><i class="sp-books d2" aria-hidden="true"></i><i class="sp-plush d3" aria-hidden="true"></i>
        </div>
        <div class="foot">
            <button class="back sp-sign">${kitIcon("back", "fi")} ${t("settings.back")}</button>
            ${tab === "account" ? "" : `<button class="small sp-pill stone" data-resettab>${t("settings.resetTab")}</button>`}
            <button class="small peek sp-pill stone" title="${t("settings.peekTitle")}">${plain(ICONS.eye, "#4a3526", 2.2)} ${t("settings.peek")}</button>
            <button class="apply sp-pill moss">${kitIcon("check", "fi")} ${t("settings.apply")}<span class="more"> ${t("settings.applyMore")}</span></button>
        </div>
      </div>`;
    const b = root.querySelector<HTMLElement>(".board > .scroll");
    if (b) {
      b.scrollTop = scroll;
      b.onscroll = edges;
    }
    watch.disconnect();
    for (const el of root.querySelectorAll(".tabs, .board > .scroll, .board .cols")) watch.observe(el);
    placePlush();
    fitChoices();
    edges();
    bind();
    if (tab === "account") void showAccount();
  }

  /** The Account tab: the same account pane as the community hub's chip (loaded when needed). */
  async function showAccount() {
    const slot = root.querySelector<HTMLElement>(".acct-slot");
    if (!slot) return;
    try {
      const [{ fillAccount }, net] = await Promise.all([import("../hub/accountChip"), import("../net")]);
      await net.ensureAccount().catch(() => {});
      const paint = () => {
        const s = root.querySelector<HTMLElement>(".acct-slot");
        if (s) fillAccount(s);
      };
      paint();
      stopAccount?.();
      stopAccount = net.onAccount(paint);
    } catch {
      slot.innerHTML = `<p class="muted">${t("settings.acc.away")}</p>`;
    }
  }

  /** The plush peeks over the active tab (from behind it), never past the frame's ends. */
  function placePlush() {
    const on = root.querySelector<HTMLElement>(".tab.on");
    const plush = root.querySelector<HTMLElement>(".tabs > .peek");
    const tabs = plush?.offsetParent as HTMLElement | null | undefined;
    if (!on || !plush || !tabs) return;
    const half = plush.offsetWidth / 2;
    const x = on.offsetLeft + on.offsetWidth * 0.32;
    plush.style.left = `${Math.max(half, Math.min(tabs.clientWidth - half, x))}px`;
  }

  /**
   * A row of choices that would wrap beside its label (one pill left on a line of its own) takes
   * the strip's whole width under the label instead (`.stack`, settingsPanel.css).
   */
  function fitChoices() {
    for (const row of root.querySelectorAll<HTMLElement>(".row.wide")) {
      const pills = row.querySelector<HTMLElement>(":scope > .sg");
      const first = pills?.firstElementChild as HTMLElement | null, last = pills?.lastElementChild as HTMLElement | null;
      if (!first || !last) continue;
      const wraps = () => last.offsetTop > first.offsetTop + 4;
      const sub = row.querySelector<HTMLElement>(".txt .sub");
      row.classList.remove("stack", "tight");
      if (wraps() || (sub && sub.offsetHeight > 2.6 * (parseFloat(getComputedStyle(sub).lineHeight) || 16))) row.classList.add("stack");
      // Still two lines under the label: the pills a little closer, so they stay one row where they can.
      if (wraps()) row.classList.add("tight");
    }
    for (const col of root.querySelectorAll<HTMLElement>(".col")) {
      const labels: HTMLElement[] = [];
      let least = Infinity;
      for (const row of col.querySelectorAll<HTMLElement>(".row:not(.wide)")) {
        const lbl = row.querySelector<HTMLElement>(".txt .lbl"), ribbon = row.querySelector<HTMLElement>(":scope > .ss");
        if (!lbl || !ribbon) continue;
        lbl.style.fontSize = "";
        const base = parseFloat(getComputedStyle(lbl).fontSize) || 20;
        let size = base;
        const cramped = () => row.scrollWidth > row.clientWidth + 1 || ribbon.offsetWidth < 110;
        while (cramped() && size > base * 0.75) lbl.style.fontSize = `${(size -= 1)}px`;
        labels.push(lbl);
        least = Math.min(least, size);
      }
      for (const lbl of labels) if (parseFloat(lbl.style.fontSize || "Infinity") !== least) lbl.style.fontSize = `${least}px`;
    }
  }

  /**
   * A soft fade at the board's top or bottom edge while there's more to scroll to that way. Only
   * the board's own padding past the edge isn't "more": no fade over a last row that fits.
   */
  function edges() {
    const s = root.querySelector<HTMLElement>(".board > .scroll");
    if (!s) return;
    const cs = getComputedStyle(s);
    const top = parseFloat(cs.paddingTop) || 0, bottom = parseFloat(cs.paddingBottom) || 0;
    s.classList.toggle("more-up", s.scrollTop > top + 2);
    s.classList.toggle("more-down", s.scrollTop + s.clientHeight < s.scrollHeight - bottom - 2);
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
      // A new tab opens at its top.
      const s = root.querySelector<HTMLElement>(".board > .scroll");
      if (s) s.scrollTop = 0;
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
    // The first lesson again (it plays on its own page; the settings as they are now are kept).
    const lesson = root.querySelector<HTMLButtonElement>("[data-lesson]");
    if (lesson) lesson.onclick = () => {
      close(true);
      location.href = PROLOGUE_URL;
    };
    const rk = root.querySelector<HTMLButtonElement>("[data-resetkeys]");
    if (rk) rk.onclick = () => {
      draft.controls.keys = { ...DEFAULT_KEYS };
      preview();
      render();
    };
    const resetTab = root.querySelector<HTMLButtonElement>("[data-resettab]");
    if (resetTab) resetTab.onclick = () => {
      (draft as unknown as Record<string, unknown>)[tab] = structuredClone((DEFAULTS as unknown as Record<string, unknown>)[tab]);
      preview();
      render();
    };
    (root.querySelector(".back") as HTMLButtonElement).onclick = () => close(false);
    const peek = root.querySelector("button.peek") as HTMLButtonElement;
    peek.onpointerdown = () => root.classList.add("peek", "peek-all");
    peek.onpointerup = peek.onpointerleave = () => root.classList.remove("peek", "peek-all");
    (root.querySelector(".apply") as HTMLButtonElement).onclick = () => close(true);
    root.querySelectorAll<HTMLElement>(".ss").forEach((el) => {
      const k = el.dataset.k!, min = Number(el.dataset.min), max = Number(el.dataset.max);
      const step = (max - min) / 20;
      const show = (v: number) => {
        const f = ((v - min) / (max - min)) * 100;
        (el.querySelector(".fill") as HTMLElement).style.width = `calc(${f}% + 16px)`;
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
  // A new language (picked on the Gameplay tab, say) says everything again.
  const stopLocale = onLocale(() => render());
  // The felt font can arrive after the first layout, and it changes what fits.
  void document.fonts?.ready.then(() => {
    if (!root.isConnected) return;
    placePlush();
    fitChoices();
    edges();
  });
  (root.querySelector(".tab.on") as HTMLButtonElement | null)?.focus();
  return () => close(true);
}
