import { saveCamPrefs, type CamInput, type CamScheme, type FreeCam } from "../gfx/freeCam";

const SCHEMES: { id: CamScheme; name: string; blurb: string; mouse: string[]; pad: string[] }[] = [
  {
    id: "strategy", name: "Strategy", blurb: "Classic strategy-game camera.",
    mouse: ["wheel: zoom", "right- or middle-drag: rotate & tilt", "screen edges, WASD: pan", "Space + drag: pan"],
    pad: ["pinch: zoom", "two-finger scroll: rotate & tilt", "Space + drag: pan", "WASD: pan"],
  },
  {
    id: "orbit", name: "Orbit", blurb: "Always circling a point of focus; click the ground to move it.",
    mouse: ["drag: rotate & tilt", "wheel: zoom", "click the ground: re-centre there", "right-drag or Space + drag: pan"],
    pad: ["drag: rotate & tilt", "pinch: zoom", "two-finger scroll: rotate", "click the ground: re-centre"],
  },
  {
    id: "glade", name: "Glade", blurb: "Grab the world and move it, like Tiny Glade.",
    mouse: ["left-drag: grab & pan", "right-drag: rotate & tilt", "wheel: zoom toward the cursor"],
    pad: ["two-finger scroll: pan", "pinch: zoom", "⌥ + two-finger: rotate & tilt", "drag: grab & pan"],
  },
];

/**
 * The camera test panel (?camtest=1): switch between the three schemes, say whether you're on
 * a mouse or a trackpad (or let it tell), tune the speeds. Choices are kept for play.
 */
export function mountCamPanel(cam: FreeCam) {
  const el = document.createElement("div");
  el.style.cssText = `position:fixed;left:16px;top:160px;z-index:30;width:300px;max-width:calc(100vw - 32px);font:15px/1.4 "Patrick Hand",Nunito,sans-serif;color:#4a3526;
    background:rgba(255,248,236,0.93);border-radius:14px;padding:12px 14px;box-shadow:0 6px 24px rgba(60,30,10,0.18);border:2px dashed rgba(168,107,60,0.35)`;
  document.body.appendChild(el);
  const render = () => {
    const p = cam.prefs, s = SCHEMES.find((x) => x.id === p.scheme)!;
    const pad = cam.trackpad;
    el.innerHTML = `
      <div style="font-size:19px;margin-bottom:6px">Camera test</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${SCHEMES.map((x) => `<button data-s="${x.id}" style="${btn(x.id === p.scheme)}">${x.name}</button>`).join("")}</div>
      <div style="margin:8px 0 4px;color:#7a5f48">${s.blurb}</div>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:6px 0">
        <span>input:</span>${(["auto", "mouse", "trackpad"] as CamInput[]).map((m) => `<button data-i="${m}" style="${btn(m === p.input, true)}">${m}</button>`).join("")}
      </div>
      <div style="font-size:13px;color:#8a6d55;margin-bottom:6px">${p.input === "auto" ? `detected: ${pad ? "trackpad" : "mouse (a pinch or sideways scroll switches to trackpad)"}` : ""}</div>
      <ul style="margin:0 0 8px;padding-left:18px">${(pad ? s.pad : s.mouse).map((l) => `<li>${l}</li>`).join("")}</ul>
      ${slider("pan", "pan speed", p.pan)}${slider("rotate", "rotate speed", p.rotate)}${slider("zoom", "zoom speed", p.zoom)}
      ${p.scheme === "strategy" ? `<label style="display:block;margin-top:4px"><input type="checkbox" data-edge ${p.edgePan ? "checked" : ""}/> pan at the screen edges</label>` : ""}
      <div style="font-size:13px;color:#8a6d55;margin-top:8px">Q / E rotate in every scheme. Your pick is saved for play.</div>`;
    el.querySelectorAll<HTMLButtonElement>("[data-s]").forEach((b) => (b.onclick = () => set({ scheme: b.dataset.s as CamScheme })));
    el.querySelectorAll<HTMLButtonElement>("[data-i]").forEach((b) => (b.onclick = () => set({ input: b.dataset.i as CamInput })));
    el.querySelectorAll<HTMLInputElement>("input[type=range]").forEach((r) => (r.oninput = () => {
      cam.prefs = { ...cam.prefs, [r.dataset.k!]: Number(r.value) };
      saveCamPrefs(cam.prefs);
      const v = el.querySelector(`[data-v="${r.dataset.k}"]`);
      if (v) v.textContent = `${Number(r.value).toFixed(1)}×`;
    }));
    const edge = el.querySelector<HTMLInputElement>("[data-edge]");
    if (edge) edge.onchange = () => set({ edgePan: edge.checked });
  };
  const set = (p: Partial<typeof cam.prefs>) => {
    cam.prefs = { ...cam.prefs, ...p };
    saveCamPrefs(cam.prefs);
    render();
  };
  // Stop clicks on the panel reaching the game.
  for (const ev of ["pointerdown", "pointerup", "wheel", "dblclick"]) el.addEventListener(ev, (e) => e.stopPropagation());
  render();
  // Re-render when detection flips.
  let was = cam.trackpad;
  setInterval(() => {
    if (cam.trackpad !== was) {
      was = cam.trackpad;
      render();
    }
  }, 400);
}

function btn(on: boolean, small = false) {
  return `font:inherit;font-size:${small ? 14 : 16}px;cursor:pointer;border:0;border-radius:999px;padding:${small ? "2px 10px" : "4px 14px"};
    background:${on ? "#6fbf8a" : "#efe2cc"};color:${on ? "#fff" : "#5a4230"};box-shadow:inset 0 -2px 0 rgba(0,0,0,0.12)`;
}
function slider(k: string, label: string, v: number) {
  return `<label style="display:flex;align-items:center;gap:8px;margin:2px 0"><span style="width:92px">${label}</span>
    <input type="range" min="0.3" max="2.5" step="0.1" value="${v}" data-k="${k}" style="flex:1;min-width:0;accent-color:#c9814f"/>
    <span data-v="${k}" style="width:34px;text-align:right">${v.toFixed(1)}×</span></label>`;
}
