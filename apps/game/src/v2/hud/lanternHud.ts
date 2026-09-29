import "./lanternHud.css";
import type { Skill } from "@lr/pathsim";
import { ICONS, feltStar, knots, lantern, lemmingFace, loadFonts, plain, sprig, stitched } from "../ui/kit";
import { onSettings, settings } from "../ui/settings";

/** Embroidered skill icons (dark thread on pastel felt, like the reference patches). */
export const SKILL_ICON: Record<Skill, string> = {
  guide: '<path d="M12 21.5V3.5"/><path d="M12 5.5h7l2.2 2.5-2.2 2.5h-7"/><path d="M12 12H5.5l-2.2 2.5L5.5 17H12"/>',
  builder: '<path d="M2 15.5c4-4.5 16-4.5 20 0"/><path d="M5.5 12.8v5.4M9.5 11.3v6.9M14.5 11.3v6.9M18.5 12.8v5.4"/><path d="M2 18.2h20"/>',
  basher: '<path d="M4.5 9.5c3-5 10.5-6 15.5-3.5"/><path d="M13 6.7L6.5 21"/><path d="M17.5 5.3l2.5 1"/>',
  digger: '<path d="M15.5 3.5l5 5"/><path d="M18 6L10.5 13.5"/><path d="M10.5 13.5l-2-2-4.3 4.3c-1.2 1.2-1.2 3.3.2 4.6 1.4 1.4 3.4 1.4 4.6.2l4.3-4.3z"/>',
  floater: '<path d="M3 11c0-5 4-7.5 9-7.5s9 2.5 9 7.5c-1.5-1.5-3-1.5-4.5 0-1.5-1.5-3-1.5-4.5 0-1.5-1.5-3-1.5-4.5 0-1.5-1.5-3-1.5-4.5 0z"/><path d="M12 11v8.5c0 1.6-2.2 1.6-2.2 0"/>',
  climber: '<circle cx="15.5" cy="5.5" r="2.5"/><path d="M15.5 8v2.5"/><path d="M15.5 10.5c-6 0-9 1.5-9 3.3s3 2.7 6 2.7-6 .8-6 2.6 3 2.4 5 2.4"/>',
  bomber: '<circle cx="11" cy="14.5" r="6"/><path d="M14.8 10l2-2"/><path d="M16.8 8c.8-1.8 2.8-2.2 4-1"/><path d="M8.3 12.3a3.4 3.4 0 0 1 2.2-1.6"/><path d="M12.5 7.5c-1.5-2-4-2-4.5-.5s2 2 4.5.5c2.5 1.5 5 1 4.5-.5s-3-1.5-4.5.5"/>',
  wisp: '<path d="M12 20.5c-4 0-6.5-3-5.3-6.2 1 1.6 2.6 1.6 3.2 0-1-3 1-6 4.2-8.3-1 3 1 4.3 2 6.3 1.2 3.2-1 8.2-4.1 8.2z"/><path d="M12 3v2M5 6l1.4 1.4M19 6l-1.4 1.4"/>',
};
export const SKILL_NAME: Record<Skill, string> = {
  guide: "guide", builder: "builder", basher: "basher", digger: "digger", floater: "floater", climber: "climber", bomber: "bomber", wisp: "wisp",
};
/** Pastel felt per skill (the reference's patches), and a colour-blind-safe set. */
const FELT: Record<Skill, string> = {
  guide: "#e8cc7c", builder: "#e9a77f", basher: "#b9a3cf", digger: "#9bbfd9", floater: "#e8a6b4", climber: "#a8c48a", bomber: "#e58f7d", wisp: "#a9dcd8",
};
const FELT_SAFE: Record<Skill, string> = {
  guide: "#f0d060", builder: "#e69f00", basher: "#cc79a7", digger: "#56b4e9", floater: "#f5c0d0", climber: "#8fcf9f", bomber: "#d55e00", wisp: "#b8e8f0",
};
export function skillColor(s: Skill): string {
  return (settings().access.colorSafe ? FELT_SAFE : FELT)[s];
}
/** Ring/cursor colours read off the felt (a touch deeper). */
export const SKILL_COLOR = FELT;

const ORDER: Skill[] = ["guide", "builder", "basher", "digger", "climber", "floater", "wisp", "bomber"];
const INK = "#4a3526";

export interface HudCallbacks {
  onSkill(s: Skill): void;
  onPause(): void;
  onSpeed(): void;
  onNuke(): void;
  onRestart(): void;
  onRewind(): void;
  onRate(delta: number): void;
  onSettings(): void;
  onMap(): void;
}

export interface HudState {
  saved: number; lost: number; out: number; total: number; quota: number;
  timeLeft: number; par: number; elapsed: number;
  skills: Partial<Record<Skill, number>>;
  selected: Skill | null; paused: boolean; speed: number; nukeArmed: boolean; rewinds: number; rate: number;
}

/**
 * The in-game HUD, lantern-lit felt: a birch beam with paper lanterns across the top, the
 * level's sign hung from it (felt lemming faces count them home), a paper-tag clock, round felt
 * buttons on a branch, and the skill shelf — round felt patches with wooden count tags.
 */
export class LanternHud {
  readonly el: HTMLDivElement;
  /** Things that follow the world (cursor patch, target badge, markers): not UI-scaled. */
  readonly world: HTMLDivElement;
  skills: Skill[] = [];
  private cb: HudCallbacks;
  private faces: HTMLElement[] = [];
  private facesKey = "";
  private skillEls = new Map<Skill, HTMLElement>();
  private q = <T extends HTMLElement>(sel: string) => this.el.querySelector(sel) as T;
  private curEl: HTMLDivElement;
  private curKey = "";
  private targetEl: HTMLDivElement;
  private targetKey = "";
  private marks = new Map<number, HTMLDivElement>();
  private hintTimer = 0;
  private last: Partial<Record<string, string>> = {};

  constructor(cb: HudCallbacks) {
    loadFonts();
    this.cb = cb;
    this.el = document.createElement("div");
    this.el.className = "lh lf";
    this.world = document.createElement("div");
    this.world.className = "lh-world lf";
    document.body.append(this.world, this.el);
    this.curEl = document.createElement("div");
    this.curEl.className = "lf-felt round cur";
    this.curEl.hidden = true;
    this.targetEl = document.createElement("div");
    this.targetEl.className = "lf-felt round target";
    this.targetEl.hidden = true;
    this.world.append(this.curEl, this.targetEl);
    onSettings(() => this.recolour());
  }

  setup(o: { world: string; name: string; lemmings: number; quota: number; skills: Partial<Record<Skill, number>>; hint?: string }) {
    this.skills = ORDER.filter((s) => (o.skills[s] ?? 0) > 0);
    const btn = (cls: string, color: string, icon: string, title: string, badge = "") =>
      `<button class="lf-felt round lf-round ${cls}" style="--c:${color}" title="${title}" aria-label="${title}">${stitched(icon, INK, 2.2)}${badge ? `<span class="badge lf-paper">${badge}</span>` : ""}</button>`;
    this.el.innerHTML = `
      <div class="beam lf-wood flat">${knots(3, 5)}</div>
      ${lantern({ left: "18px", top: 8, drop: 26, delay: 0 })}
      ${lantern({ right: "14px", top: 8, drop: 70, size: 34, delay: -2.2, tint: "#ffd48a" })}
      <div class="sign lf-wood flat">
        <span class="lf-rope" style="left:30px"></span><span class="lf-rope" style="right:34px"></span>
        ${knots(7)}${sprig(false)}
        <div class="world">~ ${o.world} ~</div>
        <div class="name">${o.name}</div>
        <div class="faces"></div>
        <div class="count"></div>
        <div class="clock lf-paper"><span class="t">0:00</span><small class="p"></small></div>
      </div>
      <div class="branch lf-wood">
        <span class="lf-rope" style="left:26px"></span><span class="lf-rope" style="right:30px"></span>${sprig(true, "#f5e3a8")}
        ${btn("b-pause", "#9bb6cf", ICONS.pause, "Pause (Space)")}
        ${btn("b-speed", "#efb48f", ICONS.ff, "Fast forward (F)", "1×")}
        ${btn("b-rewind", "#a8c4a0", ICONS.rewind, "Rewind 5 s (Z)", "3")}
        ${btn("b-restart", "#b9a3cf", ICONS.restart, "Restart (R)")}
        ${btn("b-nuke", "#dc9f93", ICONS.nuke, "Nuke (N twice)")}
        ${btn("b-map", "#a8b98a", ICONS.map, "Galaxy map")}
        ${btn("b-settings", "#efe3cc", ICONS.gear, "Settings (Esc)")}
      </div>
      <div class="plaque lf-paper" hidden></div>
      <div class="hint lf-paper">${o.hint ?? ""}</div>
      <div class="shelf">
        <div class="plank lf-wood">${knots(11, 4)}</div>${sprig(false).replace("lf-sprig", "lf-sprig l")}${sprig(true, "#f5e3a8").replace("lf-sprig", "lf-sprig r")}
        <div class="rate" title="Release rate (− / +)">
          <div class="row">
            <button class="lf-felt round lf-round r-down" style="--c:#efe3cc" aria-label="Release slower">${stitched(ICONS.minus, INK, 2.6)}</button>
            <span class="v lf-felt cream round">50</span>
            <button class="lf-felt round lf-round r-up" style="--c:#efe3cc" aria-label="Release faster">${stitched(ICONS.plus, INK, 2.6)}</button>
          </div>
          <small class="lf-wood flat">release</small>
        </div>
      </div>`;
    const hint = this.q<HTMLDivElement>(".hint");
    if (!o.hint || !settings().gameplay.hints) hint.hidden = true;
    const on = (sel: string, f: () => void) => (this.q<HTMLButtonElement>(sel).onclick = f);
    on(".b-pause", () => this.cb.onPause());
    on(".b-speed", () => this.cb.onSpeed());
    on(".b-rewind", () => this.cb.onRewind());
    on(".b-restart", () => this.cb.onRestart());
    on(".b-nuke", () => this.cb.onNuke());
    on(".b-map", () => this.cb.onMap());
    on(".b-settings", () => this.cb.onSettings());
    on(".r-down", () => this.cb.onRate(-10));
    on(".r-up", () => this.cb.onRate(10));
    const shelf = this.q<HTMLDivElement>(".shelf");
    this.skillEls.clear();
    this.skills.forEach((s, i) => {
      const el = document.createElement("div");
      el.className = "skill";
      el.innerHTML = `<button class="patch lf-felt round" aria-label="${SKILL_NAME[s]}">${stitched(SKILL_ICON[s], INK, 2)}</button>
        <span class="tag lf-wood flat">0</span><span class="key">${i + 1}</span><span class="nm">${SKILL_NAME[s]}</span>`;
      (el.querySelector(".patch") as HTMLButtonElement).onclick = () => this.cb.onSkill(s);
      shelf.appendChild(el);
      this.skillEls.set(s, el);
    });
    this.recolour();
    // Faces: one per lemming needed (the quota); extra saves show as a "+n".
    this.faces = [];
    this.facesKey = "";
    const fc = this.q<HTMLDivElement>(".faces");
    for (let i = 0; i < o.quota; i++) {
      const s = document.createElement("span");
      s.innerHTML = lemmingFace("wait");
      fc.appendChild(s);
      this.faces.push(s);
    }
    this.last = {};
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => hint.classList.add("gone"), 10000);
    for (const m of this.marks.values()) m.remove();
    this.marks.clear();
    this.el.querySelectorAll(".card-wrap").forEach((c) => c.remove());
  }

  private recolour() {
    for (const [s, el] of this.skillEls) (el.querySelector(".patch") as HTMLElement).style.setProperty("--c", skillColor(s));
  }

  /** Set text only when it changes (keeps the DOM quiet at 60 fps). */
  private text(sel: string, t: string, html = false) {
    if (this.last[sel] === t) return;
    this.last[sel] = t;
    const el = this.q<HTMLElement>(sel);
    if (html) el.innerHTML = t;
    else el.textContent = t;
  }

  update(st: HudState) {
    const key = `${st.saved}|${st.lost}`;
    if (key !== this.facesKey) {
      const before = this.facesKey ? Number(this.facesKey.split("|")[0]) : 0;
      this.facesKey = key;
      this.faces.forEach((f, i) => {
        const home = i < st.saved;
        const want = home ? "home" : "wait";
        if (f.dataset.s !== want) {
          f.dataset.s = want;
          f.innerHTML = lemmingFace(want);
          if (home && i >= before) {
            const svg = f.firstElementChild as SVGElement;
            svg.classList.add("pop");
            setTimeout(() => svg.classList.remove("pop"), 400);
          }
        }
      });
    }
    const extra = Math.max(0, st.saved - st.quota);
    this.text(".count", `<b>${st.saved}</b> home${st.saved >= st.quota ? ` <span class="ok">✓${extra ? ` +${extra}` : ""}</span>` : ` · need ${st.quota}`}${st.out < st.total ? ` · ${st.out}/${st.total} out` : ""}${st.lost ? ` · ${st.lost} lost` : ""}`, true);
    const secs = Math.max(0, Math.ceil(st.timeLeft / 60));
    this.text(".clock .t", `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`);
    this.q<HTMLElement>(".clock .t").classList.toggle("low", secs < 30);
    const parLeft = Math.ceil((st.par - st.elapsed) / 60);
    this.text(".clock .p", parLeft > 0 ? `par in ${Math.floor(parLeft / 60)}:${String(parLeft % 60).padStart(2, "0")}` : "past par");
    for (const [s, el] of this.skillEls) {
      const n = st.skills[s] ?? 0;
      const tag = el.querySelector(".tag") as HTMLElement;
      if (tag.textContent !== String(n)) tag.textContent = String(n);
      el.classList.toggle("zero", n <= 0);
      el.classList.toggle("sel", st.selected === s);
    }
    const pause = this.q<HTMLButtonElement>(".b-pause");
    const pk = st.paused ? "play" : "pause";
    if (pause.dataset.k !== pk) {
      pause.dataset.k = pk;
      pause.innerHTML = stitched(st.paused ? ICONS.play : ICONS.pause, INK, 2.2);
    }
    pause.classList.toggle("on", st.paused);
    this.text(".b-speed .badge", `${Math.max(1, Math.round(st.speed))}×`);
    this.q<HTMLElement>(".b-speed").classList.toggle("on", st.speed > 1);
    this.q<HTMLElement>(".b-nuke").classList.toggle("on", st.nukeArmed);
    this.text(".b-rewind .badge", String(Math.max(0, st.rewinds)));
    this.text(".rate .v", String(st.rate));
  }

  /** One line of guidance above the shelf: what the armed skill will do, or why it can't. */
  status(text: string | null, tone: "ok" | "no" | "" = "") {
    const p = this.q<HTMLDivElement>(".plaque");
    p.hidden = !text;
    if (text && p.textContent !== text) p.textContent = text;
    p.className = `plaque lf-paper ${tone}`;
  }

  /** The armed skill's patch, trailing the cursor. */
  cursor(x: number, y: number, skill: Skill | null, tone: "idle" | "ok" | "no") {
    this.curEl.hidden = !skill;
    if (!skill) return;
    if (skill !== this.curKey) {
      this.curKey = skill;
      this.curEl.style.setProperty("--c", skillColor(skill));
      this.curEl.innerHTML = stitched(SKILL_ICON[skill], INK, 2.4);
    }
    this.curEl.classList.toggle("no", tone === "no");
    this.curEl.style.translate = `${x + 14}px ${y + 12}px`;
  }

  /** A felt badge bobbing over the lemming the click will go to (null: none). */
  target(p: { x: number; y: number; skill: Skill; ok: boolean } | null) {
    this.targetEl.hidden = !p;
    if (!p) return;
    const key = `${p.skill}|${p.ok}`;
    if (key !== this.targetKey) {
      this.targetKey = key;
      this.targetEl.style.setProperty("--c", skillColor(p.skill));
      this.targetEl.innerHTML = stitched(SKILL_ICON[p.skill], INK, 2.3) + (p.ok ? "" : '<span class="x">×</span>');
      this.targetEl.classList.toggle("no", !p.ok);
    }
    this.targetEl.style.left = `${p.x}px`;
    this.targetEl.style.top = `${p.y}px`;
  }

  /** Per-lemming markers: a felt countdown over bombers, small badges for lasting skills. */
  markers(list: { id: number; x: number; y: number; fuse: number; badges: Skill[] }[]) {
    const seen = new Set<number>();
    for (const m of list) {
      seen.add(m.id);
      let el = this.marks.get(m.id);
      if (!el) {
        el = document.createElement("div");
        el.className = "mk";
        this.world.appendChild(el);
        this.marks.set(m.id, el);
      }
      const key = `${m.fuse}|${m.badges.join()}`;
      if (el.dataset.key !== key) {
        el.dataset.key = key;
        el.innerHTML =
          (m.fuse ? `<span class="lf-felt round fuse${m.fuse <= 1 ? " last" : ""}" style="--c:${skillColor("bomber")}">${m.fuse}</span>` : "") +
          m.badges.map((b) => `<span class="lf-felt round badge" style="--c:${skillColor(b)}">${stitched(SKILL_ICON[b], INK, 2.8)}</span>`).join("");
      }
      el.style.translate = `${m.x}px ${m.y}px`;
    }
    for (const [id, el] of this.marks) if (!seen.has(id)) {
      el.remove();
      this.marks.delete(id);
    }
  }

  pop(x: number, y: number, skill: Skill) {
    const p = document.createElement("div");
    p.className = "lf-felt round pop";
    p.style.setProperty("--c", skillColor(skill));
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.innerHTML = stitched(SKILL_ICON[skill], INK, 2.4);
    this.world.appendChild(p);
    setTimeout(() => p.remove(), 950);
    const el = this.skillEls.get(skill);
    if (el) {
      el.classList.remove("bump");
      void el.offsetWidth;
      el.classList.add("bump");
    }
  }

  banner(text: string, colorHex = "#d9785a") {
    const b = document.createElement("div");
    b.className = "lf-felt banner";
    b.style.setProperty("--c", colorHex);
    b.textContent = text;
    this.el.appendChild(b);
    setTimeout(() => b.remove(), 2300);
  }

  hint(text: string, ms = 5000) {
    const h = this.q<HTMLDivElement>(".hint");
    h.hidden = false;
    h.textContent = text;
    h.classList.remove("gone");
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => h.classList.add("gone"), ms);
  }

  results(r: { passed: boolean; saved: number; quota: number; total: number; stars: number; score: number; timeText: string; rows: [string, string][]; note: string; best?: boolean }, actions: { retry(): void; next?(): void; map(): void }) {
    const wrap = document.createElement("div");
    wrap.className = "card-wrap";
    const title = r.passed ? (r.saved === r.total ? "Everyone's home!" : "Level complete!") : "Not quite…";
    wrap.innerHTML = `
      <div class="card lf-wood flat" role="dialog" aria-label="${title}">
        ${lantern({ left: "-22px", top: 10, drop: 30, delay: -1 })}${lantern({ right: "-22px", top: 10, drop: 46, delay: -3, size: 34 })}
        <div class="board lf-felt cream">
          <h2>${title}</h2>
          <div class="sub">${r.saved} of ${r.total} home · needed ${r.quota} · ${r.timeText}</div>
          <div class="stars">${[0, 1, 2].map((i) => feltStar(i < r.stars).replace("<svg ", `<svg style="animation-delay:${0.3 + i * 0.25}s" `)).join("")}</div>
          <div class="rows">${r.rows.map(([k, v]) => `<span>${k}</span><span class="v">${v}</span>`).join("")}</div>
          <div class="total">${r.score.toLocaleString()}${r.best ? ' <small style="font-size:17px;color:#5b8a3a">new best!</small>' : ""}</div>
          <div class="note">${r.note}</div>
          <div class="actions">
            <button class="lf-felt lf-pill r-map" style="--c:#a8b98a">${plain(ICONS.map, "#fff", 2.2).replace("<svg ", '<svg width="22" height="22" ')} galaxy</button>
            <button class="lf-felt lf-pill r-retry" style="--c:#9bb6cf">${plain(ICONS.restart, "#fff", 2.2).replace("<svg ", '<svg width="22" height="22" ')} try again</button>
            ${actions.next ? `<button class="lf-felt lf-pill glow r-next" style="--c:#e9a77f">next level ${plain(ICONS.play, "#fff", 2.2).replace("<svg ", '<svg width="20" height="20" ')}</button>` : ""}
          </div>
        </div>
      </div>`;
    this.el.appendChild(wrap);
    (wrap.querySelector(".r-retry") as HTMLButtonElement).onclick = () => {
      wrap.remove();
      actions.retry();
    };
    (wrap.querySelector(".r-map") as HTMLButtonElement).onclick = () => actions.map();
    const nx = wrap.querySelector(".r-next") as HTMLButtonElement | null;
    if (nx && actions.next) nx.onclick = () => actions.next!();
    (nx ?? (wrap.querySelector(".r-retry") as HTMLButtonElement)).focus();
  }
}
