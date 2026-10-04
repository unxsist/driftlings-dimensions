import "./lanternHud.css";
import type { Skill } from "@driftlings/pathsim";
import { FELT_HEX, UI_SCALE_EVENT, disc, discButton, hungLantern, kitIcon, loadFonts, rig, skillFeltFor, uiScale, type FeltColor, type KitIcon } from "../ui/kit";
import { onSettings, settings } from "../ui/settings";
import { clock, num, onLocale, t, type Key } from "../i18n";
import { skillName } from "../play/texts";

/** The HUD's buttons and what each says on hover (and to a screen reader). */
const TITLES: [string, Key][] = [
  [".b-settings", "hud.settings"], [".b-map", "hud.map"], [".b-home", "hud.home"], [".rate", "hud.rate"], [".r-down", "hud.slower"], [".r-up", "hud.faster"],
  [".b-speed", "hud.speed"], [".b-rewind", "hud.rewind"], [".b-restart", "hud.restart"], [".b-nuke", "hud.nuke"],
];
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
  /** The Driftlings wait at the portal to be let out (the clock hasn't started). */
  waiting: boolean;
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
  /** A path marker's name, by it in the world (pointing at it). */
  private tipEl: HTMLDivElement;
  private tipKey = "";
  /** The lessons the shelf's "How it works" chip offers, and what picking one does. */
  private howPick: ((k: number) => void) | null = null;
  private howTimer = 0;
  private marks = new Map<number, HTMLDivElement>();
  private hintTimer = 0;
  /** A hint waiting for the one showing to go (see `hint(…, { after })`). */
  private hintNext: { text: string; ms: number } | null = null;
  private last: Partial<Record<string, string>> = {};
  /** Watches the level sign (its name and count set its width): the middle lantern keeps clear of it. */
  private signWatch = new ResizeObserver(() => this.hangMiddleLantern());
  /** The level the HUD was set up for (its words are said again in another language). */
  private shown: { world: string; name: string } = { world: "", name: "" };
  /** How the clock speaks of par (from `setup`): `(time) => words`, or null to keep quiet about it. */
  private parWords: ((time: string) => string) | null = null;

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
    this.tipEl = document.createElement("div");
    this.tipEl.className = "mtip sp-pill cream";
    this.tipEl.hidden = true;
    this.world.append(this.curEl, this.targetEl, this.tipEl);
    onSettings(() => this.recolour());
    rig(this.el);
    const fit = () => {
      this.fitShelf();
      this.fitName();
      this.hangMiddleLantern();
    };
    // The felt font arrives after the first layout (loadFonts adds its stylesheet), and it changes what fits.
    document.fonts?.addEventListener("loadingdone", () => this.fitName());
    addEventListener("resize", fit);
    addEventListener(UI_SCALE_EVENT, fit);
    onLocale(() => this.relabel());
  }

  /**
   * Say everything again in the language now in use: the buttons' names, the skills on the
   * shelf, the release dial and the sign (the counts follow on the next update). The level's
   * world and name come from `setName` (the session knows them in every language).
   */
  relabel() {
    if (!this.el.querySelector(".sign")) return;
    for (const [sel, key] of TITLES) {
      const b = this.el.querySelector<HTMLElement>(sel);
      if (!b) continue;
      b.title = t(key);
      if (b.tagName === "BUTTON") b.setAttribute("aria-label", t(key));
    }
    const pause = this.q<HTMLButtonElement>(".b-pause");
    pause.title = pause.ariaLabel = pause.dataset.k === "play" ? t("hud.play") : t("hud.pause");
    this.q<HTMLElement>(".dial small").textContent = t("hud.release");
    for (const [s, el] of this.skillEls) {
      el.querySelector(".patch")!.setAttribute("aria-label", skillName(s));
      el.querySelector(".nm")!.textContent = skillName(s);
      const how = el.querySelector<HTMLElement>(".how");
      if (how) how.title = how.ariaLabel = t("how.skill", { name: skillName(s) });
    }
    this.last = {};
    this.fitShelf();
  }

  /** The level's world and name on the sign (a language change brings new words for them). */
  setName(world: string, name: string) {
    this.shown = { world, name };
    const w = this.el.querySelector(".sign .world"), n = this.el.querySelector(".sign .name");
    if (w) w.textContent = world;
    if (n) n.textContent = name;
    this.fitName();
  }

  /** The name on one line where a size or two smaller does it (down to 75%); a longer one wraps. */
  private fitName() {
    const n = this.el.querySelector<HTMLElement>(".sign .name");
    if (!n?.isConnected) return;
    n.style.fontSize = "";
    const cs = getComputedStyle(n), base = parseFloat(cs.fontSize) || 30;
    const oneLine = () => n.offsetHeight < (parseFloat(getComputedStyle(n).lineHeight) || base) * 1.5;
    let size = base;
    while (!oneLine() && size > base * 0.75) n.style.fontSize = `${(size -= 1)}px`;
    if (!oneLine()) n.style.fontSize = "";
  }

  /**
   * `hint`: said in the hint pill now; `about`: the level's hint, said again when the sign's name is
   * clicked (and its tooltip). `par`: how the clock speaks of par (HTML: "par 0:45", or a soft
   * "★ by 0:45"); none, it doesn't.
   */
  setup(o: { world: string; name: string; driftlings: number; quota: number; skills: Partial<Record<Skill, number>>; hint?: string; about?: string; par?: (time: string) => string }) {
    this.skills = ORDER.filter((s) => (o.skills[s] ?? 0) > 0);
    this.parWords = o.par ?? null;
    this.shown = { world: o.world, name: o.name };
    this.el.innerHTML = `
      <div class="beam sp-beam" data-anchor="beam" data-tie="0.48"></div>
      ${hungLantern({ anchor: "beam", left: "16px", drop: 22, size: 44, cls: "l1" })}
      ${hungLantern({ anchor: "beam", left: "520px", drop: 46, size: 38, cls: "l2" })}
      ${hungLantern({ anchor: "beam", right: "12px", drop: 128, size: 42, cls: "l3" })}
      <div class="sign sp-sign" data-hang="beam" data-eyes="42,-42" data-eye-y="20" data-drop="18" data-sway="0.35">
        <div class="hd">
          <div class="tt"><div class="world"></div><div class="name"></div></div>
          <div class="clock sp-tag"><span class="t">0:00</span><small class="p"></small></div>
        </div>
        <div class="faces"></div>
        <div class="count"></div>
        <i class="sp-bloom sb" aria-hidden="true"></i><i class="sp-sprig sr" aria-hidden="true"></i>
      </div>
      <div class="perch sp-perch" data-hang="beam" data-eyes="27,-27" data-eye-y="50%" data-drop="78" data-ends="knot" data-sway="0.3">
        <div class="discs">
          ${discButton({ cls: "b-settings", color: "cream", icon: "gear", title: "" })}
          ${discButton({ cls: "b-map", color: "sage", icon: "map", title: "" })}
          ${discButton({ cls: "b-pause", color: "sky", icon: "pause", title: "" })}
          ${discButton({ cls: "b-home", color: "rose", icon: "home", title: "" })}
        </div>
      </div>
      <div class="shelf">
        <div class="over"><div class="hint sp-pill">${o.hint ?? ""}</div><div class="plaque sp-pill" hidden></div><button class="howchip sp-pill cream" hidden><span class="hk"></span><span class="ht"></span></button></div>
        <div class="side l">
          <div class="plank sp-shelf"></div>
          <div class="rate">
            ${discButton({ cls: "r-down", color: "stone", icon: "minus", title: "" })}
            <div class="dial sp-disc" style="--disc:${disc("cream")}"><b class="v">50</b><small></small></div>
            ${discButton({ cls: "r-up", color: "stone", icon: "plus", title: "" })}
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
            ${discButton({ cls: "b-speed", color: "peach", icon: "speed", title: "", badge: "1×" })}
            ${discButton({ cls: "b-rewind", color: "sage", icon: "rewind", title: "", badge: "3" })}
            ${discButton({ cls: "b-restart", color: "lilac", icon: "restart", title: "" })}
            ${discButton({ cls: "b-nuke", color: "coral", icon: "nuke", title: "" })}
          </div>
        </div>
      </div>`;
    const hint = this.q<HTMLDivElement>(".hint");
    if (!o.hint || !settings().gameplay.hints) hint.hidden = true;
    // The level's hint, whenever it's wanted: a click on the sign's name says it again.
    const about = o.about, tt = this.q<HTMLDivElement>(".sign .tt");
    tt.classList.toggle("asks", !!about);
    tt.title = about ?? "";
    tt.onclick = about ? () => this.hint(about, 9000) : null;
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
      el.innerHTML = `<button class="patch sp-disc" aria-label="${skillName(s)}"><i class="sp-ring"></i>${skillIcon(s)}</button>${sparks}
        <span class="tag sp-tag">0</span><span class="key">${i + 1}</span><span class="nm sp-pill">${skillName(s)}</span>
        <button class="how sp-disc" style="--disc:${disc("cream")}" title="${t("how.skill", { name: skillName(s) })}" aria-label="${t("how.skill", { name: skillName(s) })}">?</button>`;
      // The little "?" on the disc: its live demo (How it works, open at this skill).
      (el.querySelector(".how") as HTMLButtonElement).onclick = (e) => {
        e.stopPropagation();
        this.cb.onSkillInfo?.(s);
      };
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
    this.fitShelf();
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
    this.hintNext = null;
    this.hintTimer = window.setTimeout(() => this.hintGone(), 10000);
    for (const m of this.marks.values()) m.remove();
    this.marks.clear();
    this.el.querySelectorAll(".card-wrap").forEach((c) => c.remove());
    this.signWatch.disconnect();
    this.signWatch.observe(this.q(".sign"));
    this.setName(o.world, o.name);
    this.relabel();
  }

  /**
   * The middle lantern hangs in the middle of the gap between the level sign (and the sprig at its
   * corner) and the button log, and stays out where that gap is too narrow for it: never behind the
   * sign, never brushing a leaf. (In the HUD's own px, like everything it's placed among.)
   */
  private hangMiddleLantern() {
    const sign = this.el.querySelector<HTMLElement>(":scope > .sign"), perch = this.el.querySelector<HTMLElement>(":scope > .perch");
    const l2 = this.el.querySelector<HTMLElement>(":scope > .hang-lantern.l2");
    if (!sign || !perch || !l2) return;
    // The sprig reaches 44 px past the sign's corner.
    const from = sign.offsetLeft + sign.offsetWidth + 44, room = perch.offsetLeft - from;
    const w = parseFloat(l2.style.width) || 38;
    const fits = room >= w + 32;
    l2.style.visibility = fits ? "" : "hidden";
    if (fits) l2.style.left = `${Math.round(from + (room - w) / 2)}px`;
  }

  /**
   * The HUD's pieces on screen that the island's view keeps clear of: the level sign, the button
   * log, the shelf's planks and whatever stands over them (the calm start's button).
   */
  keepOut(): DOMRect[] {
    return [...this.el.querySelectorAll<HTMLElement>(":scope > .sign, :scope > .perch, .shelf .deck, .shelf .side, .shelf .ready")]
      .filter((e) => e.offsetParent !== null && !e.hidden)
      .map((e) => e.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0);
  }

  /** Skill discs as big as the screen allows (resize only, never per frame). */
  private fitShelf() {
    const sk = this.el.querySelector<HTMLElement>(".shelf");
    if (!sk) return;
    // The interface size in use (never the saved one: that's capped to the window), so this and
    // the CSS agree on which layout is up.
    const scale = uiScale();
    // The release and play-control planks either side take about 330 px; on narrow screens they
    // sit on a row of their own above the deck (lanternHud.css).
    const wide = innerWidth / scale > 1000;
    const room = innerWidth / scale - 24 - (wide ? 330 : 0) - 60;
    const n = Math.max(1, this.skills.length);
    const sd = Math.max(58, Math.min(124, room / n - 14));
    sk.style.setProperty("--sd", `${Math.round(sd)}px`);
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
    this.text(".count", `${t("hud.count", { n: st.saved, quota: st.quota })}${st.saved >= st.quota ? ` <span class="ok">✓${extra ? ` +${extra}` : ""}</span>` : ""}<span class="sub">${st.out < st.total ? t("hud.out", { n: st.out, total: st.total }) : t("hud.allOut")}${st.lost ? ` · ${t("hud.lost", { n: st.lost })}` : ""}</span>`, true);
    // Cozy: the clock counts up toward par (for the stars); it never runs out on you. Nothing's
    // said of par while the Driftlings wait to be let out (no deadline before they've started),
    // and once it's passed the clock just says there's no rush.
    const mmss = (ticks: number) => clock(ticks / 60);
    this.text(".clock .t", mmss(st.elapsed));
    const par = !this.parWords || st.waiting || !st.par ? "" : st.elapsed <= st.par ? this.parWords(mmss(st.par)) : t("hud.noRush");
    this.text(".clock .p", par, true);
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
      pause.title = pause.ariaLabel = st.paused ? t("hud.play") : t("hud.pause");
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

  /** A word of cheer in the middle of the screen, for a moment: a new one takes the place of the last. */
  banner(text: string, _colorHex = "") {
    this.el.querySelectorAll(":scope > .banner").forEach((old) => old.remove());
    const b = document.createElement("div");
    b.className = "banner sp-pill butter";
    b.textContent = text;
    this.el.appendChild(b);
    setTimeout(() => b.remove(), 2300);
  }

  /**
   * Show a hint for `ms`. With `after`, a hint already showing (the level's own, say) has its say
   * first: this one follows once it's gone.
   */
  hint(text: string, ms = 5000, o: { after?: boolean } = {}) {
    const h = this.q<HTMLDivElement>(".hint");
    if (o.after && !h.hidden && !h.classList.contains("gone")) {
      this.hintNext = { text, ms };
      return;
    }
    this.hintNext = null;
    h.hidden = false;
    h.textContent = text;
    h.classList.remove("gone");
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => this.hintGone(), ms);
  }

  /** The hint showing fades away (and a waiting one takes its place, after the fade). */
  private hintGone() {
    const h = this.q<HTMLDivElement>(".hint");
    h.classList.add("gone");
    const next = this.hintNext;
    if (!next) return;
    this.hintNext = null;
    this.hintTimer = window.setTimeout(() => this.hint(next.text, next.ms), 1100);
  }

  /** The results card. Returns it; its empty `.rank-slot` is for the run's ranking (filled later). */
  /**
   * The shelf's "How it works" chip: small felt badges of what this level is about (`items`, each
   * a badge's markup), opening its demo when picked (`pick(k)`). Null: no chip.
   */
  setHow(items: string[] | null, pick: ((k: number) => void) | null = null) {
    const c = this.el.querySelector<HTMLButtonElement>(".howchip");
    if (!c) return;
    this.howPick = pick;
    c.hidden = !items?.length;
    c.classList.remove("nudge");
    if (!items?.length) return;
    c.querySelector(".hk")!.innerHTML = items.join("");
    c.querySelector(".ht")!.textContent = t("how.chip");
    c.title = c.ariaLabel = t("how.chip");
    c.onclick = () => this.howPick?.(0);
    c.querySelectorAll<HTMLElement>(".hk > *").forEach((b, k) => (b.onclick = (e) => {
      e.stopPropagation();
      this.howPick?.(k);
    }));
  }

  /** Draw the eye to the chip for a moment (after a restart, a failed attempt): once, gently. */
  nudgeHow() {
    const c = this.el.querySelector<HTMLButtonElement>(".howchip");
    if (!c || c.hidden) return;
    c.classList.remove("nudge");
    void c.offsetWidth;
    c.classList.add("nudge");
    clearTimeout(this.howTimer);
    this.howTimer = window.setTimeout(() => c.classList.remove("nudge"), 4000);
  }

  /** A path marker's name and what pointing at it offers, by it in the world (null: none). */
  markerTip(p: { x: number; y: number; name: string; sub: string; danger?: boolean } | null) {
    this.tipEl.hidden = !p;
    if (!p) return;
    const key = `${p.name}|${p.sub}`;
    if (key !== this.tipKey) {
      this.tipKey = key;
      this.tipEl.innerHTML = `<b></b><small></small>`;
      this.tipEl.querySelector("b")!.textContent = p.name;
      this.tipEl.querySelector("small")!.textContent = p.sub;
      this.tipEl.classList.toggle("danger", !!p.danger);
    }
    this.tipEl.style.left = `${p.x}px`;
    this.tipEl.style.top = `${p.y}px`;
  }

  results(r: { passed: boolean; saved: number; quota: number; total: number; stars: number; score: number; timeText: string; rows: [string, string][]; note: string; best?: boolean }, actions: { retry(): void; next?(): void; map(): void; mapLabel?: string; how?(): void }): HTMLDivElement {
    const title = r.passed ? (r.saved === r.total ? t("results.everyone") : t("results.complete")) : t("results.notQuite");
    // An earned star shines like the logo's: a pool of light on the felt round it, and a twinkle.
    const star = (on: boolean, i: number) => `<span class="st${on ? " on" : ""}" style="--d:${0.3 + i * 0.25}s"><img src="/ui/${on ? "star_on" : "star_off"}.png" alt="${on ? t("results.star") : ""}"></span>`;
    // Each line of the score on its own stitched felt strip, tinted and led by a felt dot in its colour.
    const dots: FeltColor[] = ["sage", "sky", "lilac", "peach", "pink", "teal"];
    const rows = r.rows.map(([k, v], i) => {
      const c = dots[i % dots.length]!;
      return `<div class="rw" style="--tint:var(--lf-${c})"><i class="dot sp-disc" style="--disc:${disc(c)}"></i><span class="k">${k}</span><span class="v">${v}</span></div>`;
    }).join("");
    const body = `
      <div class="sub">${t("results.sub", { n: r.saved, total: r.total, time: r.timeText })}</div>
      <div class="stars${r.passed ? " won" : ""}">${[0, 1, 2].map((i) => star(r.passed && i < r.stars, i)).join("")}${r.passed ? confetti() : ""}</div>
      <div class="rows">${rows}</div>
      <div class="total">${num(r.score)}${r.best ? ` <small class="best">${t("results.best")}</small>` : ""}</div>
      ${r.note ? `<div class="note">${r.note}</div>` : ""}
      <div class="rank-slot" aria-live="polite"></div>
      <div class="actions">
        <button class="sp-pill sage r-map">${kitIcon(actions.mapLabel ? "back" : "map", "bi")} ${actions.mapLabel ?? t("results.galaxy")}</button>
        ${actions.how ? `<button class="sp-pill cream r-how">${kitIcon("book", "bi")} ${t("how.watch")}</button>` : ""}
        <button class="sp-pill sky r-retry">${kitIcon("restart", "bi")} ${t("results.retry")}</button>
        ${actions.next ? `<button class="sp-pill gold glow r-next">${t("results.next")} ${kitIcon("play", "bi")}</button>` : ""}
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
    const how = wrap.querySelector<HTMLButtonElement>(".r-how");
    if (how && actions.how) how.onclick = () => actions.how!();
    const nx = wrap.querySelector(".r-next") as HTMLButtonElement | null;
    if (nx && actions.next) nx.onclick = () => actions.next!();
    (nx ?? (wrap.querySelector(".r-retry") as HTMLButtonElement)).focus({ preventScroll: true });
    return wrap;
  }
}

/**
 * Felt confetti for a level passed: bits of the palette (dots, strips and little stars) thrown up
 * from behind the stars as they land, drifting down and away. The same throw every time.
 */
function confetti(n = 26): string {
  const cols = ["rose", "butter", "sky", "sage", "lilac", "peach", "teal", "pink", "coral"];
  const shapes = ["dot", "strip", "star", "dot", "strip"];
  let bits = "";
  for (let i = 0; i < n; i++) {
    // All the way round, in a wide flat oval (the card is wider than the room above the stars):
    // higher up than down, and some only a little way out.
    const a = Math.PI * 2 * ((((i * 11) % n) + 0.5) / n);
    const far = 0.45 + 0.55 * (((i * 37) % 23) / 22);
    const x = Math.round(Math.cos(a) * 235 * far), y = Math.round(Math.sin(a) * (Math.sin(a) < 0 ? 66 : 38) * far - 6);
    const r = (i % 2 ? 1 : -1) * (90 + ((i * 53) % 220));
    bits += `<i class="${shapes[i % shapes.length]}" style="--c:var(--lf-${cols[i % cols.length]});--x:${x}px;--y:${y}px;--r:${r}deg;--d:${(0.85 + ((i * 3) % 11) * 0.035).toFixed(2)}s"></i>`;
  }
  return `<span class="confetti" aria-hidden="true">${bits}</span>`;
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
