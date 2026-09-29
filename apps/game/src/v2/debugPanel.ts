/** A tiny glassy control panel for tuning the look live (Gate 1 only). */
export interface Slider {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onInput: (v: number) => void;
}

export function debugPanel(sliders: Slider[], buttons: { label: string; onClick: (b: HTMLButtonElement) => void }[]) {
  const style = document.createElement("style");
  style.textContent = `
    .dp { position: fixed; right: 16px; top: 16px; width: 250px; padding: 14px 16px; border-radius: 18px; z-index: 5;
      background: rgba(255,248,240,0.55); backdrop-filter: blur(14px) saturate(1.3); -webkit-backdrop-filter: blur(14px) saturate(1.3);
      box-shadow: 0 10px 40px rgba(80,50,40,0.18), inset 0 1px 0 rgba(255,255,255,0.6); color: #4a3a3a; font: 600 12px Nunito, system-ui; }
    .dp h4 { margin: 0 0 8px; font: 700 15px Fraunces, Georgia, serif; letter-spacing: 0.01em; }
    .dp label { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; margin: 7px 0; }
    .dp input { grid-column: 1 / -1; width: 100%; accent-color: #d9826a; }
    .dp .v { opacity: 0.6; font-variant-numeric: tabular-nums; }
    .dp .row { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 10px; }
    .dp button { flex: 1; border: 0; border-radius: 10px; padding: 7px 8px; font: 700 12px Nunito; color: #4a3a3a; background: rgba(255,255,255,0.7); cursor: pointer; }
    .dp button.on { background: #d9826a; color: white; }
    .dp .hint { margin-top: 8px; opacity: 0.6; font-weight: 600; line-height: 1.35; }
    .dp.min > :not(h4) { display: none; }
    .dp h4 { cursor: pointer; }`;
  document.head.appendChild(style);
  const el = document.createElement("div");
  el.className = "dp";
  el.innerHTML = `<h4>Meadow Brook · look</h4>`;
  (el.querySelector("h4") as HTMLElement).onclick = () => el.classList.toggle("min");
  for (const s of sliders) {
    const l = document.createElement("label");
    l.innerHTML = `<span>${s.label}</span><span class="v">${s.value}</span><input type="range" min="${s.min}" max="${s.max}" step="${s.step}" value="${s.value}">`;
    const input = l.querySelector("input")!;
    const v = l.querySelector(".v")!;
    input.oninput = () => {
      v.textContent = input.value;
      s.onInput(Number(input.value));
    };
    el.appendChild(l);
  }
  const row = document.createElement("div");
  row.className = "row";
  for (const b of buttons) {
    const btn = document.createElement("button");
    btn.textContent = b.label;
    btn.onclick = () => b.onClick(btn);
    row.appendChild(btn);
  }
  el.appendChild(row);
  const hint = document.createElement("div");
  hint.className = "hint";
  hint.textContent = "Drag: orbit · Wheel: zoom · Double-click a lemming: follow it · Fireflies follow your cursor";
  el.appendChild(hint);
  if (new URLSearchParams(location.search).has("nopanel")) el.style.display = "none";
  document.body.appendChild(el);
  return el;
}
