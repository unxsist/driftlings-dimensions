import "./felt.css";
import type { Skill as Skill2 } from "@lr/sim2";
import type { Skill as Skill3 } from "@lr/pathsim";

/** Skills of both sims (the path sim adds the guide and the wisp). */
type Skill = Skill2 | Skill3;

const ICON: Record<Skill, string> = {
  climber: '<path d="M16 3v18"/><path d="M6 19l3-4 3 2 2-5"/><circle cx="9" cy="7" r="2.2"/>',
  floater: '<path d="M3 11c0-5 4-7 9-7s9 2 9 7c-1.5-1.5-3-1.5-4.5 0-1.5-1.5-3-1.5-4.5 0-1.5-1.5-3-1.5-4.5 0-1.5-1.5-3-1.5-4.5 0z"/><path d="M12 11v8c0 1.5-2 1.5-2 0"/>',
  bomber: '<circle cx="11" cy="14" r="6"/><path d="M15 9l2-2"/><path d="M18 3l.8 1.5 1.5.8-1.5.8-.8 1.5-.8-1.5-1.5-.8 1.5-.8z"/>',
  blocker: '<path d="M8 3h8l5 5v8l-5 5H8l-5-5V8z"/><path d="M7 12h10"/>',
  builder: '<path d="M3 20h6v-4h4v-4h4V8h4"/>',
  basher: '<path d="M3 12h10"/><path d="M10 8l4 4-4 4"/><path d="M18 5v14"/>',
  digger: '<path d="M12 3v11"/><path d="M8 11l4 4 4-4"/><path d="M4 20c3-1.5 5 1 8-.5s5 1 8-.5"/>',
  turner: '<path d="M12 21V9"/><path d="M5 5h11l3 3-3 3H5z"/>',
  lantern: '<path d="M12 3v2"/><path d="M8.5 7h7l-1 10h-5z"/><path d="M8 17h8"/><path d="M12 10.5v3"/>',
  guide: '<path d="M12 21V4"/><path d="M12 6h7l2 2.5-2 2.5h-7"/><path d="M12 12H6l-2 2.5L6 17h6"/>',
  wisp: '<path d="M12 20c-4 0-6-3-5-6 1 1.5 2.5 1.5 3 0-1-3 1-6 4-8-1 3 1 4 2 6 1 3-1 8-4 8z"/><path d="M12 3v2M5 6l1.4 1.4M19 6l-1.4 1.4"/>',
};
export const SKILL_NAME: Record<Skill, string> = {
  climber: "climber", floater: "floater", bomber: "bomber", blocker: "blocker", builder: "builder", basher: "basher", digger: "digger", turner: "signpost", lantern: "lantern", guide: "guide", wisp: "wisp",
};
export const SKILL_COLOR: Record<Skill, string> = {
  climber: "#6fbf8a", floater: "#e98fa0", bomber: "#e0685a", blocker: "#d9a441", builder: "#c9814f", basher: "#8f7fd0", digger: "#6fa8d8", turner: "#b58be0", lantern: "#e9a23b", guide: "#d9a441", wisp: "#9ad7e6",
};
const ORDER: Skill[] = ["guide", "lantern", "builder", "basher", "digger", "blocker", "climber", "floater", "wisp", "bomber", "turner"];

const svg = (inner: string, stroke = "#fff", w = 2) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="${w}" stroke-dasharray="3 1.6" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
const TOOL = {
  pause: '<path d="M9 7v10M15 7v10"/>',
  play: '<path d="M8 6l10 6-10 6z"/>',
  ff: '<path d="M4 7l7 5-7 5zM12 7l7 5-7 5z"/>',
  nuke: '<circle cx="12" cy="14" r="6"/><path d="M12 8V4"/><path d="M9 14h6M12 11v6"/>',
  restart: '<path d="M6 12a6 6 0 1 0 2-4.5"/><path d="M5 4v4h4"/>',
  rewind: '<path d="M12 7l-6 5 6 5z"/><path d="M19 7l-6 5 6 5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z"/>',
  sound: '<path d="M4 10h4l5-4v12l-5-4H4z"/><path d="M16 9c1.5 1.5 1.5 4.5 0 6"/>',
};
const STAR = (on: boolean) =>
  `<svg class="star" viewBox="0 0 32 32"><path d="M16 3.5l3.8 8 8.7 1.1-6.4 6 1.7 8.6L16 23l-7.8 4.2 1.7-8.6-6.4-6 8.7-1.1z" fill="${on ? "#e8b64a" : "rgba(58,42,30,0.15)"}" stroke="${on ? "#fff3df" : "rgba(58,42,30,0.3)"}" stroke-width="1.6" stroke-dasharray="${on ? "2.5 1.5" : "0"}" stroke-linejoin="round"/></svg>`;

export interface HudCallbacks {
  onSkill(s: Skill): void;
  onPause(): void;
  onSpeed(): void;
  onNuke(): void;
  onRestart(): void;
  onRewind(): void;
  onPhase(): void;
  onSound(): void;
}

/** Felt & wood HUD (Gate 1 direction C): nailed sign, paper tag timer, stitched skill patches. */
export class FeltHud {
  readonly el: HTMLDivElement;
  private beads: HTMLSpanElement[] = [];
  private patches = new Map<Skill, HTMLButtonElement>();
  private countLabel!: HTMLSpanElement;
  private time!: HTMLDivElement;
  private tipEl!: HTMLDivElement;
  private curEl!: HTMLDivElement;
  private curKey = "";
  private hintEl!: HTMLDivElement;
  private btnPause!: HTMLButtonElement;
  private btnSpeed!: HTMLButtonElement;
  private btnNuke!: HTMLButtonElement;
  private btnRewind!: HTMLButtonElement;
  private cb: HudCallbacks;
  skills: Skill[] = [];
  turnLeft = false;

  constructor(cb: HudCallbacks) {
    this.cb = cb;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Patrick+Hand&display=swap";
    document.head.appendChild(link);
    this.el = document.createElement("div");
    this.el.className = "fh";
    document.body.appendChild(this.el);
  }

  setup(opts: { world: string; name: string; lemmings: number; quota: number; skills: Partial<Record<Skill, number>>; hint?: string }) {
    this.skills = ORDER.filter((s) => (opts.skills[s] ?? 0) > 0);
    this.el.innerHTML = `
      <div class="wood sign passive">
        <span class="nail" style="left:10px;top:10px"></span><span class="nail" style="right:10px;top:10px"></span>
        <div class="world">~ ${opts.world} ~</div>
        <div class="name">${opts.name}</div>
        <div class="count"><div class="jar"></div><span class="cl"></span></div>
      </div>
      <div class="hour passive"><div class="paper tag"><span class="t">4:00</span><small class="p"></small></div></div>
      <div class="tools">
        <button class="felt btn b-pause" style="background:#6fa0d8" title="Pause (Space)" aria-label="Pause">${svg(TOOL.pause, "#fff", 2.4)}</button>
        <button class="felt btn b-speed" style="background:#e39a4f" title="Fast forward (F)" aria-label="Fast forward">${svg(TOOL.ff, "#fff", 2.4)}<span class="badge">1×</span></button>
        <button class="felt btn b-nuke" style="background:#d9685a" title="Nuke (N twice)" aria-label="Nuke">${svg(TOOL.nuke, "#fff", 2.4)}</button>
        <button class="felt btn b-phase" style="background:#e3a64a" title="Look into the echo (Tab)" aria-label="Switch phase view" hidden>${svg(TOOL.sun, "#fff", 2.4)}<span class="badge">now</span></button>
        <button class="felt btn b-rewind" style="background:#5fae9a" title="Rewind 5 s (Z)" aria-label="Rewind">${svg(TOOL.rewind, "#fff", 2.4)}<span class="badge">3</span></button>
        <button class="felt btn b-restart" style="background:#9d86d4" title="Restart (R)" aria-label="Restart">${svg(TOOL.restart, "#fff", 2.4)}</button>
        <button class="felt btn b-sound" style="background:#8a7f76" title="Sound" aria-label="Sound">${svg(TOOL.sound, "#fff", 2.4)}</button>
      </div>
      <div class="paper tip" hidden><span class="who"></span><span class="what"></span></div>
      <div class="felt cur" hidden></div>
      <div class="paper hint">${opts.hint ?? ""}</div>
      <div class="wood shelf"><span class="nail l"></span><span class="nail r"></span></div>`;
    const jar = this.el.querySelector(".jar")!;
    this.beads = Array.from({ length: opts.lemmings }, (_, i) => {
      const b = document.createElement("span");
      b.className = `bead${i < opts.quota ? " need" : ""}`;
      jar.appendChild(b);
      return b;
    });
    this.countLabel = this.el.querySelector(".cl")!;
    this.time = this.el.querySelector(".hour .tag")!;
    this.tipEl = this.el.querySelector(".tip")!;
    this.curEl = this.el.querySelector(".cur")!;
    this.curKey = "";
    this.hintEl = this.el.querySelector(".hint")!;
    if (!opts.hint) this.hintEl.hidden = true;
    this.btnPause = this.el.querySelector(".b-pause")!;
    this.btnSpeed = this.el.querySelector(".b-speed")!;
    this.btnNuke = this.el.querySelector(".b-nuke")!;
    this.btnPause.onclick = () => this.cb.onPause();
    this.btnSpeed.onclick = () => this.cb.onSpeed();
    this.btnNuke.onclick = () => this.cb.onNuke();
    this.btnRewind = this.el.querySelector(".b-rewind")!;
    this.btnRewind.onclick = () => this.cb.onRewind();
    (this.el.querySelector(".b-phase") as HTMLButtonElement).onclick = () => this.cb.onPhase();
    (this.el.querySelector(".b-restart") as HTMLButtonElement).onclick = () => this.cb.onRestart();
    (this.el.querySelector(".b-sound") as HTMLButtonElement).onclick = () => this.cb.onSound();
    const shelf = this.el.querySelector(".shelf")!;
    this.patches.clear();
    this.marks.clear();
    this.skills.forEach((s, i) => {
      const p = document.createElement("button");
      p.className = "felt patch";
      p.style.background = SKILL_COLOR[s];
      p.style.transform = `rotate(${((i * 37) % 7) - 3}deg)`;
      p.title = SKILL_NAME[s];
      p.setAttribute("aria-label", SKILL_NAME[s]);
      p.innerHTML = `<span class="key">${i + 1}</span>${svg(ICON[s])}<span class="n">0</span><span class="nm">${SKILL_NAME[s]}</span>${s === "turner" ? '<span class="dir">→</span>' : ""}`;
      p.onclick = () => this.cb.onSkill(s);
      shelf.appendChild(p);
      this.patches.set(s, p);
    });
    setTimeout(() => this.hintEl.classList.add("gone"), 9000);
  }

  update(st: { saved: number; lost: number; out: number; total: number; quota: number; timeLeft: number; par: number; elapsed: number; skills: Partial<Record<Skill, number>>; selected: Skill | null; paused: boolean; speed: number; nukeArmed: boolean; rewinds: number }) {
    this.beads.forEach((b, i) => {
      b.classList.toggle("home", i < st.saved);
      b.classList.toggle("lost", i >= st.total - st.lost);
    });
    this.countLabel.textContent = st.saved >= st.quota ? `${st.saved} home ✓` : `${st.saved} home · need ${st.quota}`;
    const secs = Math.ceil(st.timeLeft / 60);
    const tEl = this.time.querySelector(".t")!;
    tEl.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
    tEl.classList.toggle("low", secs < 30);
    const parLeft = Math.ceil((st.par - st.elapsed) / 60);
    this.time.querySelector(".p")!.textContent = parLeft > 0 ? `par ${Math.floor(parLeft / 60)}:${String(parLeft % 60).padStart(2, "0")}` : "past par";
    for (const [s, p] of this.patches) {
      const n = st.skills[s] ?? 0;
      p.querySelector(".n")!.textContent = String(n);
      p.classList.toggle("zero", n <= 0);
      p.classList.toggle("sel", st.selected === s);
      if (st.selected === s) p.style.transform = "";
      const dir = p.querySelector(".dir");
      if (dir) dir.textContent = this.turnLeft ? "←" : "→";
    }
    this.btnPause.innerHTML = svg(st.paused ? TOOL.play : TOOL.pause, "#fff", 2.4);
    this.btnPause.classList.toggle("on", st.paused);
    this.btnSpeed.querySelector(".badge")!.textContent = `${st.speed >= 1 ? st.speed : 1}×`;
    this.btnSpeed.classList.toggle("on", st.speed > 1);
    this.btnNuke.classList.toggle("on", st.nukeArmed);
    this.btnRewind.hidden = st.rewinds < 0;
    this.btnRewind.querySelector(".badge")!.textContent = String(Math.max(0, st.rewinds));
    this.btnRewind.classList.toggle("zero", st.rewinds === 0);
  }

  /** Tag over the hovered lemming: who it is, and what the armed skill will do (or why not). */
  tip(x: number, y: number, info: { who: string; what?: string; tone?: "ok" | "warn" | "no" } | null) {
    this.tipEl.hidden = !info;
    if (!info) return;
    (this.tipEl.firstElementChild as HTMLElement).textContent = info.who;
    const what = this.tipEl.lastElementChild as HTMLElement;
    what.textContent = info.what ?? "";
    what.hidden = !info.what;
    this.tipEl.className = `paper tip ${info.tone ?? ""}`;
    this.tipEl.style.left = `${x}px`;
    this.tipEl.style.top = `${y}px`;
  }

  /** The armed skill's patch following the cursor. */
  cursor(x: number, y: number, skill: Skill | null, tone: "idle" | "ok" | "warn" | "no") {
    this.curEl.hidden = !skill;
    if (!skill) return;
    const key = skill + (skill === "turner" ? String(this.turnLeft) : "");
    if (key !== this.curKey) {
      this.curKey = key;
      this.curEl.style.background = SKILL_COLOR[skill];
      this.curEl.innerHTML = svg(ICON[skill], "#fff", 2.4);
    }
    this.curEl.className = `felt cur ${tone === "warn" ? "ok" : tone}`;
    this.curEl.style.translate = `${x + 16}px ${y + 14}px`;
  }

  /** The phase-view button (echo levels): sun for today, moon for the echo. */
  phase(echo: boolean, show?: boolean) {
    const b = this.el.querySelector(".b-phase") as HTMLButtonElement | null;
    if (!b) return;
    if (show !== undefined) b.hidden = !show;
    b.style.background = echo ? "#7c63c8" : "#e3a64a";
    b.innerHTML = `${svg(echo ? TOOL.moon : TOOL.sun, "#fff", 2.4)}<span class="badge">${echo ? "echo" : "now"}</span>`;
    b.title = echo ? "Back to today (Tab)" : "Look into the echo (Tab)";
    this.el.classList.toggle("echo", echo);
  }

  private marks = new Map<number, HTMLDivElement>();

  /** Per-lemming markers: a felt countdown tag over bombers, badges for lasting skills. */
  markers(list: { id: number; x: number; y: number; fuse: number; badges: Skill[] }[]) {
    const seen = new Set<number>();
    for (const m of list) {
      seen.add(m.id);
      let el = this.marks.get(m.id);
      if (!el) {
        el = document.createElement("div");
        el.className = "mk passive";
        this.el.appendChild(el);
        this.marks.set(m.id, el);
      }
      const key = `${m.fuse}|${m.badges.join()}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        el.innerHTML =
          (m.fuse ? `<span class="felt fuse${m.fuse <= 1 ? " last" : ""}" style="background:${SKILL_COLOR.bomber}">${m.fuse}</span>` : "") +
          m.badges.map((b) => `<span class="felt badge" style="background:${SKILL_COLOR[b]}">${svg(ICON[b], "#fff", 2.6)}</span>`).join("");
        // Restart the tick animation each second.
        const f = el.querySelector(".fuse") as HTMLElement | null;
        if (f) {
          f.style.animation = "none";
          void f.offsetWidth;
          f.style.animation = "";
        }
      }
      el.style.translate = `${m.x}px ${m.y}px`;
    }
    for (const [id, el] of this.marks) if (!seen.has(id)) {
      el.remove();
      this.marks.delete(id);
    }
  }

  /** A patch pops off a lemming as it takes a skill; the shelf patch gives a little squeeze. */
  pop(x: number, y: number, skill: Skill) {
    const p = document.createElement("div");
    p.className = "felt pop";
    p.style.background = SKILL_COLOR[skill];
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.innerHTML = svg(ICON[skill], "#fff", 2.4);
    this.el.appendChild(p);
    setTimeout(() => p.remove(), 950);
    const patch = this.patches.get(skill);
    if (patch) {
      patch.classList.remove("bump");
      void patch.offsetWidth;
      patch.classList.add("bump");
    }
  }

  banner(text: string, colorHex = "#d9785a") {
    const b = document.createElement("div");
    b.className = "felt banner passive";
    b.style.background = colorHex;
    b.textContent = text;
    this.el.appendChild(b);
    setTimeout(() => b.remove(), 2300);
  }

  hint(text: string, ms = 5000) {
    this.hintEl.hidden = false;
    this.hintEl.textContent = text;
    this.hintEl.classList.remove("gone");
    setTimeout(() => this.hintEl.classList.add("gone"), ms);
  }

  results(r: { passed: boolean; saved: number; quota: number; total: number; stars: number; score: number; timeText: string; rows: [string, string][]; note: string }, actions: { retry(): void; next?(): void }) {
    const wrap = document.createElement("div");
    wrap.className = "card-wrap";
    wrap.innerHTML = `
      <div class="wood card">
        <span class="nail" style="left:12px;top:12px"></span><span class="nail" style="right:12px;top:12px"></span>
        <h2 style="color:#fff3df;text-shadow:0 2px 0 rgba(60,30,10,0.45)">${r.passed ? (r.saved === r.total ? "everyone's home!" : "level complete!") : "not quite…"}</h2>
        <div class="sub" style="color:#fff3df">${r.saved} of ${r.total} home · needed ${r.quota} · ${r.timeText}</div>
        <div class="stars">${[0, 1, 2].map((i) => STAR(i < r.stars).replace('class="star"', `class="star" style="animation-delay:${0.3 + i * 0.25}s"`)).join("")}</div>
        <div class="paper" style="padding:12px 18px 10px;transform:rotate(-1deg)">
          <div class="rows">${r.rows.map(([k, v]) => `<span>${k}</span><span class="v">${v}</span>`).join("")}</div>
          <div class="total">${r.score.toLocaleString()}</div>
          <div class="note">${r.note}</div>
        </div>
        <div class="row">
          <button class="felt pill r-retry" style="background:#6fa0d8">try again</button>
          ${actions.next ? '<button class="felt pill r-next" style="background:#6fbf8a">next level →</button>' : ""}
        </div>
      </div>`;
    this.el.appendChild(wrap);
    (wrap.querySelector(".r-retry") as HTMLButtonElement).onclick = () => {
      wrap.remove();
      actions.retry();
    };
    const nx = wrap.querySelector(".r-next") as HTMLButtonElement | null;
    if (nx && actions.next) nx.onclick = () => actions.next!();
    return (note: string) => {
      const n = wrap.querySelector(".note");
      if (n) n.textContent = note;
    };
  }
}
