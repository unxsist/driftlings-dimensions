import { SIM_VERSION, encodeReplay } from "@driftlings/pathsim";
import { discButton, disc, hungLantern, kitIcon, rig, type FeltColor } from "../../ui/kit";
import { clock, num, onLocale, t } from "../../i18n";
import { worldName } from "../../play/texts";
import type { RunResult } from "../../play/types";
import type { Editor } from "../editor";
import type { ToolId } from "../tools/tool";
import type { MenuItem } from "../tools/tool";
import { checks } from "../tools/checklist";
import { TOOL_ART } from "../icons";
import { Minimap } from "./minimap";
import { el, note, pill } from "./widgets";
import type { TestRun } from "../test";
import { publish, snapshot } from "../publish";
import { putIsland } from "../drafts";

/** The status board's width when it hangs between the signs (create.css `.ce.wide .ce-status`). */
const STATUS_W = 300;
/** The island's sign at its widest (create.css `.ce-sign`). */
const SIGN_MAX = 470;

/** Take a board down from its ropes (hang.ts only redraws what still hangs). */
function unhang(el: HTMLElement) {
  if (el.dataset.hang === undefined) return;
  delete el.dataset.hang;
  el.querySelectorAll(":scope > .hang-part").forEach((p) => p.remove());
  el.classList.remove("hang-sways", "hang-free");
  el.style.transformOrigin = "";
}

/**
 * Fit the island's name to its sign: shrink it (create.css `--fit`) as far as three quarters of
 * its size; still too long, it takes two lines (`.two`, as it always may on a phone) and shrinks
 * again. Only a name too long for that ends in an ellipsis.
 */
function fitName(name: HTMLElement) {
  // The words' own width against the box's: scrollWidth rounds to whole px, and a name a third
  // of a px too wide still ends in an ellipsis.
  const words = document.createRange();
  words.selectNodeContents(name);
  // Too wide, or (on two lines) a whole line too tall: the letters' own height pokes a px or two
  // out of any line, which doesn't count.
  const over = () => words.getBoundingClientRect().width > name.getBoundingClientRect().width + 0.25 || name.scrollHeight > name.clientHeight + 6;
  const shrink = () => {
    let fit = 1;
    name.style.setProperty("--fit", "1");
    while (over() && fit > 0.76) {
      fit -= 0.04;
      name.style.setProperty("--fit", fit.toFixed(2));
    }
  };
  name.classList.remove("two");
  shrink();
  if (!over()) return;
  name.classList.add("two");
  shrink();
}

/**
 * A scroller whose ends fade out where there's more beyond them (create.css `.ce-fades`), so what
 * is half out of view reads as "more this way" rather than cut off. Returns the update, for when
 * its size or contents change.
 */
function edgeFades(s: HTMLElement, across: () => boolean): () => void {
  s.classList.add("ce-fades");
  const update = () => {
    const row = across();
    s.classList.toggle("across", row);
    const at = row ? s.scrollLeft : s.scrollTop;
    const room = row ? s.scrollWidth - s.clientWidth : s.scrollHeight - s.clientHeight;
    s.classList.toggle("more-a", room > 1 && at > 1);
    s.classList.toggle("more-b", room > 1 && at < room - 1);
  };
  s.addEventListener("scroll", update, { passive: true });
  // Pictures arriving (Dress's parts) make it longer.
  s.addEventListener("load", update, true);
  return update;
}

/** Tools in rail order, with their keyboard digit. */
export const RAIL: ToolId[] = ["paths", "shape", "links", "ways", "land", "light", "dress", "sky", "rules", "checklist"];

/**
 * The editor's screen, built from the game's kit: a log beam across the top with the island's
 * sign (back, its name and world, undo and redo), a status board (how it plays left alone, the
 * island regrowing, the clear) and the big buttons (My islands, Test, Share) hung from it; the
 * tool rail down the left (felt discs, a name under each); the context panel on the right (a
 * bottom drawer on a tablet held upright); the map; a line of help; toasts and the long-press menu.
 */
export class EditorUi {
  readonly el: HTMLDivElement;
  private panelBox: HTMLElement;
  private panelHead: HTMLElement;
  private tip: HTMLElement;
  /** The status board, and the body inside it that renderStatus() rewrites (the ropes stay). */
  private status: HTMLElement;
  private statusBody: HTMLElement;
  private toasts: HTMLElement;
  private menuEl: HTMLElement;
  private modalEl: HTMLElement;
  readonly mini: Minimap;
  private railButtons = new Map<ToolId, HTMLButtonElement>();
  /** The rail's tools, which scroll when they don't all fit on it (a phone, a short window). */
  private railIn!: HTMLElement;
  /** The tool the rail last showed in hand (to bring a newly picked one into view). */
  private railTool: ToolId | null = null;
  /** Fade the rail's and the panel's ends that have more beyond them (edgeFades). */
  private railEdges = () => {};
  private bodyEdges = () => {};
  /** My islands (set by main.ts). */
  openIslands: () => void = () => {};
  private drawerOpen = false;

  constructor(private ed: Editor, private tester: TestRun) {
    const root = (this.el = document.createElement("div"));
    root.className = "ce lf";
    root.innerHTML = `
      <div class="ce-beam sp-beam" data-anchor="ce-beam" data-tie="0.48"></div>
      ${hungLantern({ anchor: "ce-beam", left: "14px", drop: 20, size: 40, cls: "l1" })}
      ${hungLantern({ anchor: "ce-beam", right: "16px", drop: 18, size: 38, cls: "l2" })}
      <div class="ce-sign sp-sign" data-hang="ce-beam" data-eyes="30,-30" data-eye-y="20" data-drop="16" data-sway="0.25" data-anchor="ce-sign" data-tie="0.86" data-tie-as="eye">
        ${discButton({ cls: "b-back", color: "rose", icon: "home", title: t("create.backToMenu") })}
        <div class="tt"><div class="world"></div><div class="name"></div></div>
        <div class="hist">
          <button class="sp-disc kd b-undo" title="${t("create.undo")} (⌘Z)" aria-label="${t("create.undo")}" style="--disc:${disc("cream")}">${TOOL_ART.undo}</button>
          <button class="sp-disc kd b-redo" title="${t("create.redo")} (⇧⌘Z)" aria-label="${t("create.redo")}" style="--disc:${disc("cream")}">${TOOL_ART.redo}</button>
        </div>
      </div>
      <div class="ce-status sp-sign" data-eyes="24,-24" data-eye-y="12" data-sway="0.3"><div class="ce-status-body" aria-live="polite"></div></div>
      <div class="ce-acts sp-sign" data-hang="ce-beam" data-eyes="28,-28" data-eye-y="18" data-drop="16" data-sway="0.25">
        <div class="row">
          <button class="ce-big b-islands sp-pill cream" title="${t("create.islandsTitle")}">${TOOL_ART.islands}<span>${t("isles.title")}</span></button>
          <button class="ce-big b-test sp-pill moss glow" title="${t("create.testTitle")}">${kitIcon("play", "ce-ic")}<span>${t("create.test")}</span></button>
          <button class="ce-big b-share sp-pill gold" title="${t("create.shareTitle")}">${TOOL_ART.publish}<span>${t("sheet.share")}</span></button>
        </div>
      </div>
      <nav class="ce-rail sp-shelf" aria-label="${t("create.tools")}"><div class="ce-rail-in"></div></nav>
      <aside class="ce-panel sp-panel" aria-label="${t("create.toolOptions")}">
        <button class="ce-grip" aria-label="${t("create.grip")}"><i></i></button>
        <header class="ce-phead"></header>
        <div class="ce-pbody"></div>
      </aside>
      <button class="ce-frame sp-disc" title="${t("create.frame")} (F)" aria-label="${t("create.frame")}" style="--disc:${disc("cream")}">${TOOL_ART.frame}</button>
      <div class="ce-tip sp-pill cream"></div>
      <div class="ce-toasts" aria-live="polite"></div>
      <div class="ce-menu sp-panel" hidden role="menu"></div>
      <div class="ce-modal" hidden></div>`;
    ed.root.append(root);
    // Keys typed in the editor's own fields never reach the camera (WASD) or the tools (digits).
    root.addEventListener("keydown", (e) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT") e.stopPropagation();
    });
    const $ = <T extends HTMLElement>(s: string) => root.querySelector(s) as T;
    this.panelBox = $(".ce-pbody");
    this.panelHead = $(".ce-phead");
    this.tip = $(".ce-tip");
    this.status = $(".ce-status");
    this.statusBody = $(".ce-status-body");
    this.toasts = $(".ce-toasts");
    this.menuEl = $(".ce-menu");
    this.modalEl = $(".ce-modal");
    this.mini = new Minimap(root, ed);
    $<HTMLButtonElement>(".b-back").onclick = () => void ed.save().then(() => (location.href = "/"));
    $<HTMLButtonElement>(".b-undo").onclick = () => ed.doc.undo();
    $<HTMLButtonElement>(".b-redo").onclick = () => ed.doc.redo();
    $<HTMLButtonElement>(".b-test").onclick = () => void this.test();
    $<HTMLButtonElement>(".b-share").onclick = () => void this.share();
    $<HTMLButtonElement>(".b-islands").onclick = () => this.openIslands();
    $<HTMLButtonElement>(".ce-frame").onclick = () => ed.frameIsland();
    $<HTMLButtonElement>(".ce-grip").onclick = () => this.drawer(!this.drawerOpen);
    // Pointer presses on the screen's parts never reach the island under them.
    for (const sel of [".ce-panel", ".ce-rail", ".ce-sign", ".ce-acts", ".ce-status", ".ce-mini", ".ce-menu", ".ce-modal", ".ce-tip", ".ce-frame"]) {
      root.querySelector(sel)?.addEventListener("pointerdown", (e) => e.stopPropagation());
    }
    addEventListener("pointerdown", (e) => {
      if (!this.menuEl.hidden && !this.menuEl.contains(e.target as Node)) this.closeMenu();
    }, true);
    this.buildRail();
    const rigging = rig(root);
    const sign = $<HTMLElement>(".ce-sign"), acts = $<HTMLElement>(".ce-acts"), frame = $<HTMLElement>(".ce-frame"), panel = $<HTMLElement>(".ce-panel");
    const rail = $<HTMLElement>(".ce-rail"), name = $<HTMLElement>(".ce-sign .name");
    // The layout follows the room the editor really has. It is zoomed by the interface size, so
    // this measures in its own px (offsetWidth); a media query would measure the window, and at
    // 130% the boards would run into each other.
    let railFor = "";
    const place = () => {
      const w = root.offsetWidth, h = root.offsetHeight;
      if (!w || !h || sign.offsetParent === null) return;
      // Upright (a phone, a tablet held upright): the panel is a drawer over a rail along the
      // bottom, and the big buttons hang from the island's sign rather than the beam.
      const upright = w <= 900 && h >= w, phone = upright && w < 600, slim = !upright && w < 1100;
      root.classList.toggle("upright", upright);
      root.classList.toggle("phone", phone);
      root.classList.toggle("short", !upright && h <= 860);
      root.classList.toggle("narrow", !upright && w < 1250);
      // A narrow landscape window: no map (the frame button takes its place), so the status
      // strip has room between it and the panel.
      root.classList.toggle("slim", slim);
      // The big buttons' pictures over their names, so the two signs fit side by side.
      root.classList.toggle("compact", phone || slim);
      // Smaller discs when the rail (nine or ten tools) wouldn't reach the bottom otherwise. It is
      // measured without them, which unscrolls it, so only when the room or the tools change (not
      // for a font arriving mid-scroll), and then it keeps its place.
      const railFits = `${w}x${h} ${upright} ${this.railIn.querySelectorAll(".ce-tool:not([hidden])").length}`;
      if (railFits !== railFor) {
        railFor = railFits;
        const at = [this.railIn.scrollLeft, this.railIn.scrollTop] as const;
        root.classList.remove("tight");
        root.classList.toggle("tight", !upright && rail.offsetTop + rail.offsetHeight + 12 > h);
        this.railIn.scrollTo(at[0], at[1]);
      }
      acts.dataset.hang = upright ? "ce-sign" : "ce-beam";
      acts.dataset.drop = upright ? "30" : "16";
      // Side by side, the island's sign stops short of the big buttons (its name shrinks to fit).
      sign.style.maxWidth = upright ? "" : `${Math.min(SIGN_MAX, acts.offsetLeft - 14 - sign.offsetLeft)}px`;
      fitName(name);
      // Room between the two signs: the status board hangs from the beam there. Otherwise it is
      // a strip along the bottom between the map and the panel (and the line of help, which says
      // what the panel's head says, gives it the room).
      const from = sign.offsetLeft + sign.offsetWidth, to = acts.offsetLeft;
      const wide = !upright && to - from >= STATUS_W + 24;
      root.classList.toggle("wide", wide);
      if (wide) {
        this.status.dataset.hang = "ce-beam";
        this.status.style.left = `${Math.round((from + to - STATUS_W) / 2)}px`;
      } else {
        unhang(this.status);
        this.status.style.left = "";
        if (!upright) root.style.setProperty("--strip-x", `${Math.round((frame.offsetLeft + frame.offsetWidth + panel.offsetLeft) / 2)}px`);
      }
      rigging.refresh();
      // Toasts come in over the island: between the rail and the panel, under the hung boards.
      const l = upright ? 0 : rail.offsetLeft + rail.offsetWidth, r = upright ? w : panel.offsetLeft;
      root.style.setProperty("--free-x", `${Math.round((l + r) / 2)}px`);
      root.style.setProperty("--free-w", `${Math.round(r - l - 24)}px`);
      root.style.setProperty("--top-end", `${Math.round(Math.max(sign.offsetTop + sign.offsetHeight, acts.offsetTop + acts.offsetHeight))}px`);
    };
    // The window, the interface size, the island's name (the sign's width) and the tools on the
    // rail (Light comes and goes with the world) all move things; so does coming back from a test
    // (the boards were hidden).
    const ro = new ResizeObserver(place);
    for (const e of [root, sign, acts, rail]) ro.observe(e);
    place();
    // The rail and the panel scroll when what's on them doesn't fit (the drawer opening, say).
    this.railEdges = edgeFades(this.railIn, () => this.upright);
    this.bodyEdges = edgeFades(this.panelBox, () => false);
    const fades = new ResizeObserver(() => {
      this.railEdges();
      this.bodyEdges();
    });
    for (const e of [this.railIn, this.panelBox]) fades.observe(e);
    // The title font arriving widens the island's name, and its sign may not change size.
    void document.fonts?.ready.then(place);
    document.fonts?.addEventListener("loadingdone", place);
    ed.onRefresh = (why) => this.refresh(why);
    ed.onToast = (t, tone) => this.toast(t, tone);
    ed.onMenu = (items, x, y) => this.menu(items, x, y);
    ed.ui = this;
    this.refresh("tool");
    // Another language: the rail's names, and everything the panel and status say (the boards' own
    // words, which are set as they're built, at the next visit).
    onLocale(() => {
      for (const [id, b] of this.railButtons) {
        const tool = this.ed.tools[id], i = RAIL.indexOf(id);
        b.title = `${tool.name} (${(i + 1) % 10})`;
        b.setAttribute("aria-label", tool.name);
        b.querySelector(".nm")!.textContent = tool.name;
      }
      this.refresh("tool");
    });
  }

  private buildRail() {
    const rail = (this.railIn = this.el.querySelector<HTMLElement>(".ce-rail-in")!);
    RAIL.forEach((id, i) => {
      const tool = this.ed.tools[id];
      const b = el("button", { class: "ce-tool", type: "button", title: `${tool.name} (${(i + 1) % 10})`, "aria-label": tool.name, "data-tool": id });
      b.innerHTML = `<span class="d sp-disc" style="--disc:${disc(tool.felt as FeltColor)}">${tool.art}<i class="sp-ring"></i></span><span class="nm">${tool.name}</span><span class="k">${(i + 1) % 10}</span><span class="bad" hidden></span>`;
      b.onclick = () => {
        this.ed.setTool(id);
        // Upright: tools that are mostly their panel open the drawer; map tools leave the island in view.
        if (this.upright) this.drawer(["rules", "checklist", "sky", "dress"].includes(id));
      };
      rail.append(b);
      this.railButtons.set(id, b);
    });
  }

  /** Scroll the rail so the tool in hand (picked with a digit key, say) is on the shelf. */
  private showTool(b: HTMLElement) {
    const s = this.railIn, row = this.upright, pad = 30;
    const from = row ? b.offsetLeft : b.offsetTop, len = row ? b.offsetWidth : b.offsetHeight;
    const view = row ? s.clientWidth : s.clientHeight, at = row ? s.scrollLeft : s.scrollTop;
    const to = from - pad < at ? from - pad : from + len + pad > at + view ? from + len + pad - view : at;
    if (Math.abs(to - at) < 1) return;
    const still = document.documentElement.classList.contains("lf-still");
    s.scrollTo({ [row ? "left" : "top"]: Math.max(0, to), behavior: still ? "auto" : "smooth" });
  }

  /** Laid out upright (a phone or a tablet held upright): the panel is a bottom drawer. */
  get upright(): boolean {
    return this.el.classList.contains("upright");
  }

  /** The bottom drawer (a tablet held upright): open or tucked away. */
  drawer(open: boolean) {
    this.drawerOpen = open;
    this.el.classList.toggle("drawer-open", open);
  }

  refresh(why: string) {
    const ed = this.ed, s = ed.spec;
    // Top: the island's name and world, undo and redo.
    const name = this.el.querySelector<HTMLElement>(".ce-sign .name")!;
    if (name.textContent !== s.name) {
      name.textContent = s.name;
      fitName(name);
    }
    this.el.querySelector(".ce-sign .world")!.textContent = worldName(s.world);
    (this.el.querySelector(".b-undo") as HTMLButtonElement).disabled = !ed.doc.canUndo;
    (this.el.querySelector(".b-redo") as HTMLButtonElement).disabled = !ed.doc.canRedo;
    this.renderStatus();
    // The rail: which tool, and how many things the checklist has to say.
    const list = checks(ed);
    const errors = list.filter((c) => c.level === "error").length, warns = list.filter((c) => c.level === "warn").length;
    for (const [id, b] of this.railButtons) {
      b.classList.toggle("on", ed.tool.id === id);
      b.hidden = !ed.toolAllowed(id);
      if (id === "checklist") {
        const bad = b.querySelector<HTMLElement>(".bad")!;
        bad.hidden = !errors && !warns;
        bad.textContent = String(errors || warns);
        bad.className = `bad ${errors ? "err" : "warn"}`;
      }
    }
    this.railEdges();
    if (this.railTool !== ed.tool.id) {
      this.railTool = ed.tool.id;
      const b = this.railButtons.get(ed.tool.id);
      if (b) this.showTool(b);
    }
    (this.el.querySelector(".b-test") as HTMLButtonElement).disabled = errors > 0;
    this.tip.innerHTML = `<b>${ed.tool.name}</b> ${ed.tool.help()}`;
    if (why === "live") return;
    if (why === "flow" && ed.tool.id !== "checklist") return;
    this.renderPanel(why === "tool" || why === "select" || why === "load" || why === "history");
    this.mini.touch();
    if (why === "grow") this.mini.regrow();
  }

  private renderPanel(force = false) {
    const ed = this.ed;
    const box = this.panelBox;
    const scroll = box.scrollTop;
    // Don't pull a field out from under the player's typing (unless the tool or selection changed).
    const active = document.activeElement as HTMLElement | null;
    if (!force && active && box.contains(active) && (active.tagName === "INPUT" || active.tagName === "TEXTAREA") && (active as HTMLInputElement).type !== "range") return;
    this.panelHead.innerHTML = `<span class="d sp-disc" style="--disc:${disc(ed.tool.felt as FeltColor)}">${ed.tool.art}</span><div><h2>${ed.tool.name}</h2><p>${ed.tool.help()}</p></div>`;
    box.replaceChildren();
    ed.tool.panel(box);
    box.scrollTop = scroll;
    this.bodyEdges();
  }

  private renderStatus() {
    const ed = this.ed, f = ed.flowResult, grow = ed.island.state;
    const parts: string[] = [];
    if (f?.ok) {
      const heads = Math.min(f.total, 12);
      const home = Math.round((f.saved / Math.max(1, f.total)) * heads);
      parts.push(`<div class="flow"><span class="heads">${Array.from({ length: heads }, (_, i) => `<i class="sp-head ${i < home ? "" : "ghost"}"></i>`).join("")}</span><span class="t">${t("status.leftAlone", { n: f.saved, total: f.total })} <small>${t("results.needed", { n: f.quota })}</small></span></div>`);
    } else if (ed.problems.some((p) => p.level === "error")) parts.push(`<div class="flow"><span class="t warn">${t("status.notPlayable")}</span></div>`);
    else parts.push(`<div class="flow"><span class="t">${t("status.playing")}</span></div>`);
    const clear = ed.record.clear;
    const chips: string[] = [];
    if (grow !== "idle") chips.push(`<span class="chip grow">${grow === "growing" ? t("status.regrowing") : t("status.willRegrow")}</span>`);
    if (clear && ed.clearValid()) chips.push(`<span class="chip ok">★ ${t("status.cleared", { score: num(clear.score) })}</span>`);
    else if (clear) chips.push(`<span class="chip old">${t("status.clearOld")}</span>`);
    if (ed.record.published) chips.push(`<span class="chip shared">${t("isles.shared", { code: ed.record.published.code })}</span>`);
    parts.push(`<div class="chips">${chips.join("")}</div>`);
    this.statusBody.innerHTML = parts.join("");
  }

  toast(text: string, tone: "ok" | "warn" | "bad" = "ok") {
    // The same words again: just keep the one already showing.
    for (const t of this.toasts.querySelectorAll<HTMLElement>(".ce-toast")) if (t.textContent === text && !t.classList.contains("out")) return;
    const t = el("div", { class: `ce-toast sp-pill ${tone === "ok" ? "cream" : tone === "warn" ? "butter" : "rose"}` });
    t.innerHTML = `<span>${text}</span>`;
    this.toasts.append(t);
    setTimeout(() => t.classList.add("out"), 3600);
    setTimeout(() => t.remove(), 4200);
    while (this.toasts.children.length > 3) this.toasts.firstElementChild?.remove();
  }

  menu(items: MenuItem[], x: number, y: number) {
    const m = this.menuEl;
    m.replaceChildren(...items.map((it) => {
      const b = el("button", { class: `ce-mi ${it.danger ? "danger" : ""}`, type: "button", role: "menuitem" });
      b.innerHTML = `${it.icon ? `<i class="ic">${it.icon}</i>` : ""}<span>${it.label}</span>`;
      b.onclick = () => {
        this.closeMenu();
        it.run();
      };
      return b;
    }));
    m.hidden = false;
    // The pointer and the box are in the window's px; the menu's left and top in the editor's own
    // (zoomed by the interface size).
    const r = m.getBoundingClientRect(), k = this.el.getBoundingClientRect().width / (this.el.offsetWidth || 1) || 1;
    m.style.left = `${Math.min(innerWidth - r.width - 8, Math.max(8, x + 6)) / k}px`;
    m.style.top = `${Math.min(innerHeight - r.height - 8, Math.max(8, y + 6)) / k}px`;
  }

  closeMenu() {
    this.menuEl.hidden = true;
  }

  /** A card over the editor (keep the clear, share, my islands). Returns a way to close it. */
  modal(build: (card: HTMLElement, close: () => void) => void, cls = ""): () => void {
    const host = this.modalEl;
    const card = el("div", { class: `ce-card sp-panel ${cls}`, role: "dialog", "aria-modal": "true" });
    const close = () => {
      host.hidden = true;
      host.replaceChildren();
      removeEventListener("keydown", esc, true);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    };
    addEventListener("keydown", esc, true);
    build(card, close);
    // The card's title on a wooden board across its top edge (as the game's results card).
    const title = card.querySelector(":scope > h2");
    if (title && !cls.includes("wide")) title.classList.add("sp-sign", "ce-card-title");
    host.replaceChildren(card);
    host.hidden = false;
    host.onclick = (e) => e.target === host && close();
    (card.querySelector("button") as HTMLButtonElement | null)?.focus();
    return close;
  }

  set visible(on: boolean) {
    this.el.classList.toggle("away", !on);
  }

  // ─── Test ─────────────────────────────────────────────────────────────────
  async test() {
    const ed = this.ed;
    if (ed.problems.some((p) => p.level === "error")) {
      this.toast(t("create.cantTest"), "warn");
      ed.setTool("checklist");
      return;
    }
    if (this.tester.running) return;
    this.toast(ed.island.pending ? t("create.finishGrowing") : t("create.offYouGo"), "ok");
    // A fresh picture for My islands while we're at it (before the test takes the island over).
    const pic = await snapshot(ed, 320, 180);
    if (pic) {
      ed.record.thumb = pic;
      void putIsland(ed.record);
    }
    this.visible = false;
    try {
      await this.tester.start();
    } catch (e) {
      console.error(e);
      this.visible = true;
      this.toast(t("create.testFailed", { error: (e as Error).message }), "bad");
    }
  }

  /** Back from a test: offer the best passing run as the clear. */
  backFromTest(best: RunResult | null) {
    const ed = this.ed;
    this.visible = true;
    this.refresh("tool");
    if (!best) {
      this.toast(t("create.backNoWin"), "ok");
      return;
    }
    const valid = ed.clearValid(), old = ed.record.clear;
    if (valid && old && old.score >= best.score) {
      this.toast(t("create.stillBest", { score: num(old.score) }), "ok");
      return;
    }
    this.modal((card, close) => {
      const stars = "★".repeat(best.stars) + "☆".repeat(3 - best.stars);
      card.append(
        el("h2", {}, t("create.clearedIt")),
        el("div", { class: "ce-big-stars" }, stars),
        note(t("create.clearLine", { n: best.saved, total: best.total, score: num(best.score), time: fmtTime(best.ticks) })),
        note(t("create.keepAsk"), "dim"),
        el("div", { class: "ce-actions" },
          pill(t("create.keepIt"), () => {
            this.keep(best);
            close();
          }, { color: "moss" }),
          pill(t("create.notThis"), close, { color: "stone" })),
      );
    });
  }

  keep(r: RunResult) {
    const ed = this.ed;
    if (!ed.compiled) return;
    const replay = r.replay ?? encodeReplay({ v: SIM_VERSION, seed: r.seed, ticks: r.ticks, inputs: r.inputs });
    ed.record.clear = { replay, saved: r.saved, total: r.total, score: r.score, stars: r.stars, ticks: r.ticks, key: ed.compiled.key, at: Date.now() };
    void ed.save();
    ed.flow.request(ed.spec, replay, 0);
    this.refresh("tool");
    this.toast(t("create.kept", { score: num(r.score) }), "ok");
  }

  // ─── Share ────────────────────────────────────────────────────────────────
  async share() {
    const ed = this.ed;
    const list = checks(ed);
    const errors = list.filter((c) => c.level === "error");
    if (errors.length || !ed.record.clear || !ed.clearValid()) {
      this.modal((card, close) => {
        card.append(el("h2", {}, t("share.almost")),
          note(t("share.needs")),
          el("ul", { class: "ce-need" },
            el("li", { class: errors.length ? "no" : "yes" }, errors.length ? t("share.redToFix", { n: errors.length }) : `${t("share.noRed")} ✓`),
            el("li", { class: ed.clearValid() ? "yes" : "no" }, ed.clearValid() ? `${t("share.keptClear")} ✓` : ed.record.clear ? t("share.clearNow") : t("share.clearOnce"))),
          el("div", { class: "ce-actions" },
            errors.length ? pill(t("share.openChecklist"), () => {
              close();
              ed.setTool("checklist");
            }, { color: "teal" }) : pill(t("share.testIt"), () => {
              close();
              void this.test();
            }, { color: "moss" }),
            pill(t("share.notNow"), close, { color: "stone" })));
      });
      return;
    }
    let closeIt = () => {};
    closeIt = this.modal((card) => {
      card.append(el("h2", {}, t("share.sharing")), note(t("share.sending")), el("div", { class: "ce-spin" }));
    });
    const out = await publish(ed);
    closeIt();
    this.refresh("tool");
    this.modal((card, close) => {
      if (out.ok) {
        const thumb = ed.record.thumb ? URL.createObjectURL(ed.record.thumb) : "";
        const link = el("input", { class: "ce-link", readonly: "", value: out.url, "aria-label": t("sheet.link") });
        card.append(
          el("h2", {}, t("share.outThere")),
          thumb ? el("img", { class: "ce-thumb", src: thumb, alt: "" }) : "",
          note(t("share.anyone", { code: out.code })),
          link,
          el("div", { class: "ce-actions" },
            pill(t("share.copyLink"), () => {
              void navigator.clipboard?.writeText(out.url).then(() => this.toast(t("share.copied"), "ok"), () => link.select());
              link.select();
            }, { color: "gold" }),
            pill(t("credits.ok"), close, { color: "moss" })),
        );
      } else {
        card.append(el("h2", {}, out.why === "offline" ? t("share.awayTitle") : t("share.notShared")), note(out.message),
          out.problems?.length ? el("ul", { class: "ce-need" }, ...out.problems.map((p) => el("li", { class: "no" }, p))) : "",
          el("div", { class: "ce-actions" }, pill(t("share.alright"), close, { color: "stone" })));
      }
    });
  }
}

export const fmtTime = (ticks: number) => clock(Math.ceil(ticks / 60));
