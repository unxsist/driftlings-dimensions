import { AudioEngine, SFX_NAMES, STINGER_KINDS, VOICE_KINDS, WORLDS, comboPitch, type Vec3, type WorldName } from "./src/index";

const engine = new AudioEngine();
(globalThis as unknown as { audio: AudioEngine }).audio = engine;

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`missing #${id}`);
  return el as T;
};

function button(parent: HTMLElement, label: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.textContent = label;
  b.addEventListener("click", () => {
    void engine.init().then(() => onClick(b));
  });
  parent.appendChild(b);
  return b;
}

function bindRange(input: HTMLInputElement, onChange: (v: number) => void): void {
  const out = input.nextElementSibling as HTMLElement | null;
  const update = (): void => {
    const v = Number(input.value);
    if (out) out.textContent = v.toFixed(2).replace(/\.00$/, "");
    onChange(v);
  };
  input.addEventListener("input", update);
  update();
}

// ---- start / status
const status = $("status");
$("start").addEventListener("click", () => {
  void engine.init().then(() => {
    if (!currentWorld) selectWorld("meadow");
  });
});
setInterval(() => {
  const ctx = engine.context;
  status.textContent = ctx ? `${ctx.state} · ${ctx.currentTime.toFixed(1)}s · ${currentWorld ?? "-"}` : "not started";
}, 250);

// ---- worlds
let currentWorld: WorldName | null = null;
const worldButtons = new Map<WorldName, HTMLButtonElement>();
function selectWorld(w: WorldName): void {
  currentWorld = w;
  engine.setWorld(w);
  for (const [k, b] of worldButtons) b.classList.toggle("on", k === w);
}
for (const w of WORLDS) worldButtons.set(w, button($("worlds"), w, () => selectWorld(w)));

// ---- intensity
const intensity = { danger: 0, progress: 0, timeLeft: 1, speed: 1, paused: false };
const pushIntensity = (): void => engine.setIntensity({ ...intensity });
bindRange($<HTMLInputElement>("danger"), (v) => ((intensity.danger = v), pushIntensity()));
bindRange($<HTMLInputElement>("progress"), (v) => ((intensity.progress = v), pushIntensity()));
bindRange($<HTMLInputElement>("timeLeft"), (v) => ((intensity.timeLeft = v), pushIntensity()));
const speedButtons: HTMLButtonElement[] = [];
for (const s of [1, 2, 4]) {
  const b = button($("speeds"), `${s}x`, () => {
    intensity.speed = s;
    speedButtons.forEach((x) => x.classList.toggle("on", x === b));
    pushIntensity();
  });
  if (s === 1) b.classList.add("on");
  speedButtons.push(b);
}
$<HTMLInputElement>("paused").addEventListener("change", (e) => {
  intensity.paused = (e.target as HTMLInputElement).checked;
  engine.sfx(intensity.paused ? "pause" : "unpause");
  pushIntensity();
});

// ---- volumes
document.querySelectorAll<HTMLInputElement>("input[data-vol]").forEach((input) => {
  const key = input.dataset.vol as "master" | "music" | "sfx" | "voice";
  bindRange(input, (v) => engine.setVolumes({ [key]: v }));
});

// ---- listener at origin looking down -z
engine.setListener([0, 0, 0], [0, 0, -1], [0, 1, 0]);
const randomPos = (): Vec3 => {
  const a = Math.random() * Math.PI * 2;
  const d = 3 + Math.random() * 12;
  return [Math.cos(a) * d, (Math.random() - 0.5) * 3, Math.sin(a) * d];
};
const spatial = $<HTMLInputElement>("spatial");
let pitch = 1;
bindRange($<HTMLInputElement>("pitch"), (v) => (pitch = v));
const opts = (): { pos?: Vec3; pitch: number } => (spatial.checked ? { pos: randomPos(), pitch } : { pitch });

// ---- sfx
for (const name of SFX_NAMES) button($("sfx"), name, () => engine.sfx(name, opts()));
let combo = 1;
$("combo").addEventListener("click", () => {
  void engine.init().then(() => {
    engine.sfx("exitSaved", { ...opts(), pitch: comboPitch(combo) });
    if (combo > 1 && combo % 5 === 0) engine.stinger("combo", combo / 5);
    combo++;
    $("comboN").textContent = String(combo);
  });
});
$("comboReset").addEventListener("click", () => {
  combo = 1;
  $("comboN").textContent = "1";
});
$("stepSpam").addEventListener("click", () => {
  void engine.init().then(() => {
    for (let i = 0; i < 40; i++) setTimeout(() => engine.sfx("step", { pos: randomPos(), pitch: 0.9 + Math.random() * 0.3 }), i * 18);
  });
});
$("tallyRun").addEventListener("click", () => {
  void engine.init().then(() => {
    for (let i = 0; i < 24; i++) setTimeout(() => engine.sfx("tally", { pitch: 1 + i * 0.04 }), i * 45);
    setTimeout(() => engine.sfx("stamp"), 24 * 45 + 250);
  });
});

// ---- voices
const sameSeed = $<HTMLInputElement>("sameSeed");
for (const kind of VOICE_KINDS) {
  button($("voices"), kind, () => engine.voice(kind, { seed: sameSeed.checked ? 7 : Math.floor(Math.random() * 1e6), ...(spatial.checked ? { pos: randomPos() } : {}) }));
}
$("crowd").addEventListener("click", () => {
  void engine.init().then(() => {
    for (let i = 0; i < 8; i++) {
      setTimeout(() => {
        const kind = VOICE_KINDS[Math.floor(Math.random() * VOICE_KINDS.length)] ?? "hup";
        engine.voice(kind, { seed: i * 13 + 1, pos: randomPos() });
      }, i * 140 + Math.random() * 80);
    }
  });
});

// ---- stingers
let level = 1;
bindRange($<HTMLInputElement>("level"), (v) => (level = v));
for (const kind of STINGER_KINDS) button($("stingers"), kind, () => engine.stinger(kind, level));
