import "./lanternHud.css";
import type { Skill } from "@driftlings/pathsim";
import { FELT_HEX, UI_SCALE_EVENT, disc, discButton, hungLantern, kitIcon, loadFonts, rig, ropeXs, skillFeltFor, uiScale, type FeltColor, type KitIcon, type Rigging } from "../ui/kit";
import { onSettings, settings } from "../ui/settings";

export const SKILL_NAME: Record<Skill, string> = {
  guide: "guide", builder: "builder", basher: "basher", digger: "digger", floater: "floater", climber: "climber", bomber: "bomber", wisp: "wisp", lantern: "lantern",
  prism: "prism", kite: "kite",
  raft: "raft",
};
/** A skill's felt (ui/kit.ts), in the player's colour set. */
const feltOf = (s: Skill): FeltColor => skillFeltFor(s, settings().access.colorSafe);
/** A skill's colour (for rings and cursors): its felt's. */
export function skillColor(s: Skill): string {
  return FELT_HEX[feltOf(s)];
}
/** A skill's felt disc and rendered icon, for any screen that shows skills (cards, editor, hub). */
export const skillFelt = (s: Skill): FeltColor => feltOf(s);
export const skillIcon = (s: Skill, cls = "sp-ic"): string => kitIcon(s as KitIcon, cls);

const ORDER: Skill[] = ["guide", "builder", "basher", "digger", "floater", "bomber", "climber", "wisp", "lantern", "prism", "kite",
  "raft",
];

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
  /** "How it works" for a skill: a long press or a right click on its badge. */
  onSkillInfo?(s: Skill): void;
}

export interface HudState {
  saved: number; lost: number; out: number; total: number; quota: number;
  timeLeft: number; par: number; elapsed: number;
  skills: Partial<Record<Skill, number>>;
  selected: Skill | null; paused: boolean; speed: number; nukeArmed: boolean; rewinds: number; rate: number;
}

/**
 * The in-game HUD (docs/art/ref/ui-hud-lantern-felt.png), built from rendered pieces and the
 * hanging system (ui/hang.ts): a bark-and-moss log beam across the top with paper lanterns hung
 * from it; the level's sign hung from the beam, with V5 Driftling heads counting them home; the
 * four main buttons (settings, map, pause, home) as chunky felt discs on a short log hung from the
 * beam; and the skill shelf, a thick plank of big felt discs with wooden count tags, the release
 * rate dial at its left end and the play controls (speed, rewind, restart, nuke) at its right.
 */
export class LanternHud {
  readonly el: HTMLDivElement;
  /** Things that follow the world (cursor patch, target badge, markers): not UI-scaled. */
  readonly world: HTMLDivElement;
  skills: Skill[] = [];
  private cb: HudCallbacks;
  private faces: HTMLElement[] = [];
  /** How many Driftlings home one head stands for (1 unless the quota is over ten). */
  private headShare = 1;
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
  private rigging: Rigging;
  /** Watches the level sign: its count line can widen it mid-level. */
  private signWatch = new ResizeObserver(() => this.queueFit());
  private fitQueued = 0;
  private cardsQueued = 0;

  constructor(cb: HudCallbacks) {
    loadFonts();
    this.cb = cb;
    this.el = document.createElement("div");
    this.el.className = "lh lf";
    this.world = document.createElement("div");
    this.world.className = "lh-world lf";
    document.body.append(this.world, this.el);
    this.curEl = document.createElement("div");
    this.curEl.className = "cur sp-disc";
    this.curEl.hidden = true;
    this.targetEl = document.createElement("div");
    this.targetEl.className = "target sp-disc";
    this.targetEl.hidden = true;
    this.world.append(this.curEl, this.targetEl);
    onSettings(() => this.recolour());
    this.rigging = rig(this.el);
    addEventListener("resize", () => this.fit());
    addEventListener(UI_SCALE_EVENT, () => this.fit());
    void document.fonts?.ready.then(() => this.fit());
    // A card hung over the level, or taken down: clear its ropes' way, or put the boards back.
    new MutationObserver(() => {
      if (this.cardsQueued) return;
      this.cardsQueued = requestAnimationFrame(() => {
        this.cardsQueued = 0;
        this.clearForCards();
      });
    }).observe(this.el, { childList: true });
  }

  setup(o: { world: string; name: string; driftlings: number; quota: number; skills: Partial<Record<Skill, number>>; hint?: string }) {
    this.skills = ORDER.filter((s) => (o.skills[s] ?? 0) > 0);
    const world = o.world.replace(/^the /, "The ");
    this.el.innerHTML = `
      <div class="beam sp-beam" data-anchor="beam" data-tie="0.48"></div>
      ${hungLantern({ anchor: "beam", left: "16px", drop: 22, size: 44, cls: "l1" })}
      ${hungLantern({ anchor: "beam", left: "520px", drop: 46, size: 38, cls: "l2" })}
      ${hungLantern({ anchor: "beam", right: "12px", drop: 128, size: 42, cls: "l3" })}
      <div class="sign sp-sign" data-hang="beam" data-eyes="42,-42" data-eye-y="20" data-drop="18" data-sway="0.35" data-anchor="hud-sign" data-tie="0.9" data-tie-as="eye">
        <div class="hd">
          <div class="tt"><div class="world">${world}</div><div class="name">${o.name}</div></div>
          <div class="clock sp-tag"><span class="t">0:00</span><small class="p"></small></div>
        </div>
        <div class="faces"></div>
        <div class="count"></div>
        <i class="sp-bloom sb" aria-hidden="true"></i><i class="sp-sprig sr" aria-hidden="true"></i>
      </div>
      <div class="perch sp-perch" data-hang="beam" data-eyes="27,-27" data-eye-y="50%" data-drop="78" data-ends="knot" data-sway="0.3">
        <div class="discs">
          ${discButton({ cls: "b-settings", color: "cream", icon: "gear", title: "Settings (Esc)" })}
          ${discButton({ cls: "b-map", color: "sage", icon: "map", title: "Galaxy map" })}
          ${discButton({ cls: "b-pause", color: "sky", icon: "pause", title: "Pause (Space)" })}
          ${discButton({ cls: "b-home", color: "rose", icon: "home", title: "Main menu" })}
        </div>
      </div>
      <div class="shelf">
        <div class="over"><div class="hint sp-pill">${o.hint ?? ""}</div><div class="plaque sp-pill" hidden></div></div>
        <div class="side l">
          <div class="plank sp-shelf"></div>
          <div class="rate" title="Release rate (− / +)">
            ${discButton({ cls: "r-down", color: "stone", icon: "minus", title: "Release slower" })}
            <div class="dial sp-disc" style="--disc:${disc("cream")}"><b class="v">50</b><small>release</small></div>
            ${discButton({ cls: "r-up", color: "stone", icon: "plus", title: "Release faster" })}
          </div>
        </div>
        <div class="deck">
          <div class="plank sp-shelf"></div>
          <i class="sp-bloom l" aria-hidden="true"></i><i class="sp-sprig r" aria-hidden="true"></i>
          <div class="skills"></div>
        </div>
        <div class="side r">
          <div class="plank sp-shelf"></div>
          <div class="ctl">
            ${discButton({ cls: "b-speed", color: "peach", icon: "speed", title: "Fast forward (F)", badge: "1×" })}
            ${discButton({ cls: "b-rewind", color: "sage", icon: "rewind", title: "Rewind 5 s (Z)", badge: "3" })}
            ${discButton({ cls: "b-restart", color: "lilac", icon: "restart", title: "Restart (R)" })}
            ${discButton({ cls: "b-nuke", color: "coral", icon: "nuke", title: "Nuke (N twice)" })}
          </div>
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
    on(".b-home", () => (location.href = "/"));
    on(".r-down", () => this.cb.onRate(-10));
    on(".r-up", () => this.cb.onRate(10));
    const shelf = this.q<HTMLDivElement>(".skills");
    this.skillEls.clear();
    this.skills.forEach((s, i) => {
      const el = document.createElement("div");
      el.className = "skill";
      const sparks = [[-4, 14], [88, 22], [72, -4], [8, 82], [92, 72]].map(([x, y], k) => `<span class="spark" style="left:${x}%;top:${y}%;animation-delay:${k * 0.3}s"></span>`).join("");
      el.innerHTML = `<button class="patch sp-disc" aria-label="${SKILL_NAME[s]}"><i class="sp-ring"></i>${skillIcon(s)}</button>${sparks}
        <span class="tag sp-tag">0</span><span class="key">${i + 1}</span><span class="nm sp-pill">${SKILL_NAME[s]}</span>`;
      const patch = el.querySelector(".patch") as HTMLButtonElement;
      // A long press (half a second) or a right click: how the skill works. The press then
      // doesn't pick it too.
      let held = 0, longPressed = false;
      patch.onclick = () => (longPressed ? (longPressed = false) : this.cb.onSkill(s));
      patch.oncontextmenu = (e) => {
        e.preventDefault();
        clearTimeout(held);
        if (!longPressed) this.cb.onSkillInfo?.(s);
      };
      patch.onpointerdown = (e) => {
        if (e.button !== 0) return;
        longPressed = false;
        clearTimeout(held);
        held = window.setTimeout(() => {
          longPressed = true;
          this.cb.onSkillInfo?.(s);
        }, 500);
      };
      patch.onpointerup = patch.onpointerleave = patch.onpointercancel = () => clearTimeout(held);
      shelf.appendChild(el);
      this.skillEls.set(s, el);
    });
    this.recolour();
    // Felt Driftling heads: one per Driftling to bring home (the quota), ghosts until they're home.
    this.faces = [];
    this.facesKey = "";
    const fc = this.q<HTMLDivElement>(".faces");
    // One row of at most ten big heads; with a bigger quota each head is a share of it.
    const heads = Math.min(10, o.quota);
    this.headShare = o.quota / Math.max(1, heads);
    fc.style.setProperty("--per", String(Math.max(1, heads)));
    for (let i = 0; i < heads; i++) {
      const h = document.createElement("i");
      h.className = "sp-head ghost";
      fc.appendChild(h);
      this.faces.push(h);
    }
    this.last = {};
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => hint.classList.add("gone"), 10000);
    for (const m of this.marks.values()) m.remove();
    this.marks.clear();
    this.el.querySelectorAll(".card-wrap").forEach((c) => c.remove());
    this.fit();
    this.signWatch.disconnect();
    this.signWatch.observe(this.q(".sign"));
  }

  private queueFit() {
    if (this.fitQueued) return;
    this.fitQueued = requestAnimationFrame(() => {
      this.fitQueued = 0;
      this.fit();
    });
  }

  /**
   * Lay the HUD out for the room there is, in the UI's own px (the window over the interface size
   * in use, ui/kit.ts uiScale), so what's measured here and what the CSS draws always agree:
   *   - `short` (a phone on its side): compact boards, the shelf in one row if it fits;
   *   - the top (`data-top`): the sign and the button log side by side (`wide`), the same with
   *     smaller heads and discs (`small`), smaller still with the log in the corner (`tight`), the
   *     first that fits; else the log hung under the sign (`stack`), or on a short screen the
   *     smallest log and a sign that gives way (`mini`); the middle lantern hangs in the gap
   *     between them when there's room;
   *   - the shelf (`data-shelf`): release, skills and play controls in one `row`, or the two end
   *     planks `tiered` above the skills; the skill discs as big as fit, in as many rows as needed.
   * Resize, interface size and the sign's own size only, never per frame.
   */
  private fit() {
    const shelf = this.el.querySelector<HTMLElement>(".shelf");
    const sign = this.el.querySelector<HTMLElement>(".sign");
    const perch = this.el.querySelector<HTMLElement>(".perch");
    if (!shelf || !sign || !perch || !this.el.isConnected) return;
    // The smallest window the layouts below are made for is a 360 × 640 phone, either way up; on
    // a smaller one the whole HUD shrinks to fit (`--lh-fit`, down to 80 %).
    const scale = uiScale();
    const w0 = innerWidth / scale, h0 = innerHeight / scale;
    const shrink = Math.round(Math.max(0.8, Math.min(1, w0 > h0 ? Math.min(w0 / 640, h0 / 360) : Math.min(w0 / 360, h0 / 640))) * 1000) / 1000;
    this.el.style.setProperty("--lh-fit", String(shrink));
    const k = scale * shrink;
    const W = innerWidth / k, H = innerHeight / k;
    const short = H <= 520;
    this.el.classList.toggle("short", short);

    // The top boards: the first layout where the sign and the log clear each other. When none
    // does, a tall screen hangs the log under the sign; a short one has no height for that, so the
    // log goes small in the corner and the sign takes the rest (`mini`, which always fits).
    const before = this.el.dataset.top;
    const gapOf = () => perch.offsetLeft - (sign.offsetLeft + sign.offsetWidth);
    let top = short ? "mini" : "stack";
    for (const t of ["wide", "small", "tight"]) {
      this.el.dataset.top = t;
      if (gapOf() >= 24) {
        top = t;
        break;
      }
    }
    this.el.dataset.top = top;
    // The middle lantern: centred in the gap between the sign and the log, if there's room for it
    // (never behind the sign, never where a card's ropes come down). The sign's sprig reaches
    // about 44 px past its corner: in a narrower gap it would brush the log's rope, so it's left off.
    const gap = top === "stack" ? 0 : gapOf();
    sign.classList.toggle("snug", gap < 72);
    const l2 = this.el.querySelector<HTMLElement>(".hang-lantern.l2");
    if (l2) {
      const w = parseFloat(l2.style.width) || 38;
      l2.hidden = gap < w + 48 + 44;
      if (!l2.hidden) l2.style.left = `${Math.round(sign.offsetLeft + sign.offsetWidth + 44 + (gap - 44 - w) / 2)}px`;
    }
    if (top !== before) this.rigging.refresh();

    // The shelf: one row if the skills still get discs big enough to tap (on a short screen, where
    // height is what's scarce, smaller ones and two rows if need be), else the end planks on a row
    // of their own above them.
    const n = Math.max(1, this.skills.length);
    const skills = this.q<HTMLElement>(".skills");
    const deck = this.q<HTMLElement>(".deck");
    const avail = W - 12;
    let tiered = false;
    const discs = (room: number, minSd: number, maxRows: number) => {
      const gap = parseFloat(getComputedStyle(skills).columnGap) || 0;
      // As few rows as give discs of minSd across (up to maxRows; where more rows are allowed at
      // all, more still if even the smallest tappable disc wouldn't fit), then never so big that
      // the skills take more than about a quarter of the height (a fifth under the end planks).
      for (let rows = 1; ; rows++) {
        const per = Math.ceil(n / rows);
        const across = (room - (per - 1) * gap) / per;
        if (per > 1 && ((across < minSd && rows < maxRows) || (maxRows > 1 && across < 44))) continue;
        const sd = Math.min(124, across, (H * (tiered ? 0.2 : 0.25)) / rows - 24);
        return { rows, per, sd: Math.max(44, Math.floor(sd)) };
      }
    };
    const padX = () => {
      const cs = getComputedStyle(deck);
      return parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    };
    shelf.dataset.shelf = "row";
    const ends = [...shelf.querySelectorAll<HTMLElement>(":scope > .side")].reduce((w, s) => w + s.offsetWidth, 0);
    const shelfGap = parseFloat(getComputedStyle(shelf).columnGap) || 0;
    let fit = discs(avail - ends - 2 * shelfGap - padX(), short ? 44 : 56, short ? 2 : 1);
    if (!short && fit.sd < 56) {
      shelf.dataset.shelf = "tiered";
      tiered = true;
      fit = discs(avail - padX(), 56, 3);
    }
    shelf.style.setProperty("--sd", `${fit.sd}px`);
    shelf.style.setProperty("--per", String(fit.per));
    shelf.classList.toggle("rows", fit.rows > 1);
    this.clearForCards();
  }

  /**
   * A card (results, intro, pause…) hangs from the beam on two long ropes. A top board those ropes
   * would come down across (on a narrow screen, or under a wide card) is taken in while the card
   * is up, so no rope ever runs over the sign's text or the log's buttons; the others stay, dimmed
   * behind the card. On a phone the log hangs from the sign, so it goes with it. A rope that only
   * passes the sign's sprig (it reaches about 48 px past the corner) just tucks the sprig away.
   */
  private clearForCards() {
    const sign = this.el.querySelector<HTMLElement>(":scope > .sign");
    const perch = this.el.querySelector<HTMLElement>(":scope > .perch");
    if (!sign || !perch) return;
    const card = this.el.querySelector<HTMLElement>(":scope > .card-wrap > .card");
    const ropes = card ? ropeXs(card) : [];
    const crossed = (b: HTMLElement, reach = 12) => ropes.some((x) => x > b.offsetLeft - 12 && x < b.offsetLeft + b.offsetWidth + reach);
    const signIn = crossed(sign);
    sign.classList.toggle("taken-in", signIn);
    sign.classList.toggle("bare", !signIn && crossed(sign, 48));
    perch.classList.toggle("taken-in", crossed(perch) || (signIn && this.el.dataset.top === "stack"));
  }

  private recolour() {
    for (const [s, el] of this.skillEls) (el.querySelector(".patch") as HTMLElement).style.setProperty("--disc", disc(feltOf(s)));
    this.curKey = "";
    this.targetKey = "";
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
    const key = `${st.saved}`;
    if (key !== this.facesKey) {
      const before = this.facesKey ? Number(this.facesKey) : 0;
      this.facesKey = key;
      const lit = (n: number) => Math.floor(n / this.headShare + 1e-6);
      this.faces.forEach((f, i) => {
        const home = i < lit(st.saved);
        f.classList.toggle("ghost", !home);
        if (home && i >= lit(before)) {
          f.classList.add("pop");
          setTimeout(() => f.classList.remove("pop"), 400);
        }
      });
    }
    const extra = Math.max(0, st.saved - st.quota);
    this.text(".count", `<b>${st.saved}</b> of ${st.quota} home${st.saved >= st.quota ? ` <span class="ok">✓${extra ? ` +${extra}` : ""}</span>` : ""}<span class="sub">${st.out < st.total ? `${st.out}/${st.total} out` : "all out"}${st.lost ? ` · ${st.lost} lost` : ""}</span>`, true);
    // Cozy: the clock counts up against par (for the stars); it never runs out on you.
    const mmss = (ticks: number) => {
      const t = Math.max(0, Math.floor(ticks / 60));
      return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
    };
    this.text(".clock .t", mmss(st.elapsed));
    this.text(".clock .p", st.elapsed <= st.par ? `par ${mmss(st.par)}` : "no rush");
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
      (pause.querySelector(".sp-ic") as HTMLImageElement).src = `/ui/kit/icon_${pk}.webp`;
      pause.title = pause.ariaLabel = st.paused ? "Play (Space)" : "Pause (Space)";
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
    const cls = `plaque sp-pill ${tone === "no" ? "rose" : tone === "ok" ? "sage" : "cream"} ${tone}`;
    if (p.className !== cls) p.className = cls;
  }

  /** The armed skill's badge, trailing the cursor. */
  cursor(x: number, y: number, skill: Skill | null, tone: "idle" | "ok" | "no") {
    this.curEl.hidden = !skill;
    if (!skill) return;
    if (skill !== this.curKey) {
      this.curKey = skill;
      this.curEl.style.setProperty("--disc", disc(feltOf(skill)));
      this.curEl.innerHTML = skillIcon(skill);
    }
    this.curEl.classList.toggle("no", tone === "no");
    this.curEl.style.translate = `${x + 14}px ${y + 12}px`;
  }

  /** A felt badge bobbing over the driftling the click will go to (null: none). */
  target(p: { x: number; y: number; skill: Skill; ok: boolean } | null) {
    this.targetEl.hidden = !p;
    if (!p) return;
    const key = `${p.skill}|${p.ok}`;
    if (key !== this.targetKey) {
      this.targetKey = key;
      this.targetEl.style.setProperty("--disc", disc(feltOf(p.skill)));
      this.targetEl.innerHTML = skillIcon(p.skill) + (p.ok ? "" : '<span class="x">×</span>');
      this.targetEl.classList.toggle("no", !p.ok);
    }
    this.targetEl.style.left = `${p.x}px`;
    this.targetEl.style.top = `${p.y}px`;
  }

  /** Per-driftling markers: a felt countdown over bombers, small badges for what they carry. */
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
          (m.fuse ? `<span class="fuse sp-disc${m.fuse <= 1 ? " last" : ""}" style="--disc:${disc("coral")}">${m.fuse}</span>` : "") +
          m.badges.map((b) => `<span class="badge sp-disc" style="--disc:${disc(feltOf(b))}">${skillIcon(b)}</span>`).join("");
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
    p.className = "pop sp-disc";
    p.style.setProperty("--disc", disc(feltOf(skill)));
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.innerHTML = skillIcon(skill);
    this.world.appendChild(p);
    setTimeout(() => p.remove(), 950);
    const el = this.skillEls.get(skill);
    if (el) {
      el.classList.remove("bump");
      void el.offsetWidth;
      el.classList.add("bump");
    }
  }

  banner(text: string, _colorHex = "") {
    const b = document.createElement("div");
    b.className = "banner sp-pill butter";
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

  /** The results card. Returns it; its empty `.rank-slot` is for the run's ranking (filled later). */
  results(r: { passed: boolean; saved: number; quota: number; total: number; stars: number; score: number; timeText: string; rows: [string, string][]; note: string; best?: boolean }, actions: { retry(): void; next?(): void; map(): void; mapLabel?: string }): HTMLDivElement {
    const title = r.passed ? (r.saved === r.total ? "Everyone's home!" : "Level complete!") : "Not quite…";
    // An earned star shines like the logo's: a pool of light on the felt round it, and a twinkle.
    const star = (on: boolean, i: number) => `<span class="st${on ? " on" : ""}" style="--d:${0.3 + i * 0.25}s"><img src="/ui/${on ? "star_on" : "star_off"}.png" alt="${on ? "star" : ""}"></span>`;
    // Each line of the score on its own stitched felt strip, tinted and led by a felt dot in its colour.
    const dots: FeltColor[] = ["sage", "sky", "lilac", "peach", "pink", "teal"];
    const rows = r.rows.map(([k, v], i) => {
      const c = dots[i % dots.length]!;
      return `<div class="rw" style="--tint:var(--lf-${c})"><i class="dot sp-disc" style="--disc:${disc(c)}"></i><span class="k">${k}</span><span class="v">${v}</span></div>`;
    }).join("");
    const body = `
      <div class="sub">${r.saved} of ${r.total} home · needed ${r.quota} · ${r.timeText}</div>
      <div class="stars">${[0, 1, 2].map((i) => star(r.passed && i < r.stars, i)).join("")}</div>
      <div class="rows">${rows}</div>
      <div class="total">${r.score.toLocaleString()}${r.best ? ' <small class="best">new best!</small>' : ""}</div>
      <div class="note">${r.note}</div>
      <div class="rank-slot" aria-live="polite"></div>
      <div class="actions">
        <button class="sp-pill sage r-map">${kitIcon(actions.mapLabel ? "back" : "map", "bi")} ${actions.mapLabel ?? "Galaxy"}</button>
        <button class="sp-pill sky r-retry">${kitIcon("restart", "bi")} Try again</button>
        ${actions.next ? `<button class="sp-pill gold glow r-next">Next level ${kitIcon("play", "bi")}</button>` : ""}
      </div>`;
    const wrap = hudCard("results", title, body, this.el);
    // A bloom on the title sign, and a Driftling peeking over the top of the board.
    wrap.querySelector(".title")!.insertAdjacentHTML("beforeend", '<i class="sp-bloom" aria-hidden="true"></i>');
    wrap.querySelector(".board")!.insertAdjacentHTML("beforeend", '<i class="sp-plush peek" aria-hidden="true"></i>');
    (wrap.querySelector(".r-retry") as HTMLButtonElement).onclick = () => {
      wrap.remove();
      actions.retry();
    };
    (wrap.querySelector(".r-map") as HTMLButtonElement).onclick = () => actions.map();
    const nx = wrap.querySelector(".r-next") as HTMLButtonElement | null;
    if (nx && actions.next) nx.onclick = () => actions.next!();
    (nx ?? (wrap.querySelector(".r-retry") as HTMLButtonElement)).focus({ preventScroll: true });
    return wrap;
  }
}

/**
 * A card over the level (results, intro, pause): a felt board under a wooden title sign, hung on
 * two ropes from the HUD's log beam (ui/hang.ts ties them on). Returns the overlay (`.card-wrap`).
 * A card is never taller than the room under the beam: its words scroll in the board's `.fold`.
 */
export function hudCard(cls: string, title: string, body: string, parent: Element = document.querySelector(".lh") ?? document.body): HTMLDivElement {
  const wrap = document.createElement("div");
  wrap.className = `card-wrap ${cls}`;
  wrap.innerHTML = `
    <div class="card" role="dialog" aria-modal="true" aria-label="${title.replace(/"/g, "&quot;")}" data-hang="beam" data-eyes="19%,81%" data-eye-y="22" data-sway="0.25">
      <div class="title sp-sign">${title}</div>
      <div class="board sp-panel">${body}</div>
    </div>`;
  // The words go in a fold that scrolls when the card is taller than the screen (a felt arrow
  // at its foot while there's more below); the buttons under them (a row of `.actions`, the
  // `.tiny` line) stay in sight. A column of buttons is the card's content (the pause menu), so
  // it folds with the words.
  const board = wrap.querySelector(".board")!;
  const fold = document.createElement("div");
  fold.className = "fold";
  fold.append(...board.childNodes);
  const more = document.createElement("i");
  more.className = "more";
  more.setAttribute("aria-hidden", "true");
  board.append(fold, more, ...fold.querySelectorAll(":scope > .actions:not(.col), :scope > .tiny"));
  parent.appendChild(wrap);
  return wrap;
}
