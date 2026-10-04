import "./teach.css";
import type { DemoKey } from "@driftlings/levels3";
import { inset } from "../gfx/pipeline";
import { kitIcon } from "../ui/kit";
import { settings } from "../ui/settings";
import { audio } from "../audio";
import { demoLevel } from "./demos";
import { demoCaption, t } from "../i18n";
import type { Teacher } from "./teacher";

/** One demo in a window: which island, and what it says under the picture. */
export interface DemoEntry {
  key: DemoKey;
  caption: string;
}

export const entryOf = (key: DemoKey): DemoEntry => ({ key, caption: demoCaption(key, demoLevel(key).demo.caption) });

/**
 * A live demo window in a card: a felt-framed slot (the card's `.demo-slot`) that the game's
 * renderer draws the demo into (the post chain's inset, gfx/pipeline.ts), a caption under it,
 * and, with several demos, arrows and dots to go through them (or a swipe). With reduced motion
 * the demo holds still frames, with buttons to step through them.
 *
 * The cards sit over the canvas, so the window is a hole cut through the card overlay (a mask on
 * the card's `.card-wrap`); the picture is drawn in the canvas right under it. Both follow the
 * slot's corners every frame, so they stay together while the card swings in and sways. When
 * the slot is in a scrolling fold of the card, the hole is cut only where the fold shows it, and
 * fades with the fold's edges. (The HUD between the canvas and the card steps aside while a demo
 * card is up: teach.css.)
 */
export class DemoWindow {
  index = 0;
  /** Under the slot: the caption and the buttons. */
  readonly under: HTMLDivElement;
  private corners: HTMLSpanElement[];
  private wrap: HTMLElement | null;
  /** The scrolling fold of the card the slot sits in, if any. */
  private fold: HTMLElement | null;
  private maskKey = "";
  private gone = false;
  private shown = false;

  constructor(
    private teacher: Teacher,
    readonly slot: HTMLElement,
    private entries: DemoEntry[],
    /** `caption: false`: no caption under the demo (the intro card's lit "New here" line says it). */
    private o: { onChange?(i: number): void; label?: string; caption?: boolean } = {},
  ) {
    slot.classList.add("demo-live");
    slot.setAttribute("role", "img");
    // 0×0 markers at three corners: their screen positions give the slot's place, size and turn.
    this.corners = ["tl", "tr", "bl"].map((c) => {
      const s = document.createElement("span");
      s.className = `demo-corner ${c}`;
      slot.appendChild(s);
      return s;
    });
    this.wrap = slot.closest<HTMLElement>(".card-wrap");
    this.fold = slot.closest<HTMLElement>(".fold");
    this.under = document.createElement("div");
    this.under.className = "demo-under";
    slot.after(this.under);
    this.listen();
    teacher.open(this);
    this.select(0, false);
  }

  get entry(): DemoEntry {
    return this.entries[this.index]!;
  }

  /** Show demo `i` (wrapping round). */
  select(i: number, sound = true) {
    const n = this.entries.length;
    this.index = ((i % n) + n) % n;
    if (sound) audio.sfx("uiClick");
    this.render();
    this.o.onChange?.(this.index);
    if (this.teacher.top === this) void this.teacher.player.play(this.entry.key);
  }

  /** Swap in other demos (the library picking another lesson). */
  setEntries(entries: DemoEntry[], i = 0) {
    this.entries = entries;
    this.select(i, false);
  }

  /** Play again after a window on top of this one closed. */
  resume() {
    void this.teacher.player.play(this.entry.key);
  }

  private render() {
    const n = this.entries.length, still = settings().access.reduceMotion;
    const e = this.entry;
    this.slot.setAttribute("aria-label", `${this.o.label ?? t("demo.label")}: ${e.caption}`);
    const cap = this.o.caption !== false;
    if (!cap) this.slot.title = e.caption;
    const arrow = (cls: string, title: string) => `<button class="dw-btn sp-disc ${cls}" style="--disc:url(/ui/kit/disc_cream.webp)" title="${title}" aria-label="${title}">${kitIcon("back", "dw-ic")}</button>`;
    this.under.innerHTML = `
      ${cap ? `<p class="demo-cap">${e.caption}</p>` : ""}
      ${n > 1 || still ? `<div class="demo-nav">
        ${n > 1 ? `${arrow("dw-prev", t("demo.prev"))}<span class="dw-dots">${this.entries.map((_, k) => `<button class="dw-dot${k === this.index ? " on" : ""}" aria-label="${t("demo.dot", { k: k + 1, n })}"></button>`).join("")}</span>${arrow("dw-next", t("demo.next"))}` : ""}
        ${still ? `<span class="dw-steps">${arrow("dw-back", t("demo.earlier"))}<span class="dw-at"></span>${arrow("dw-on", t("demo.later"))}</span>` : ""}
      </div>` : ""}`;
    const on = (sel: string, f: () => void) => this.under.querySelectorAll<HTMLButtonElement>(sel).forEach((b) => (b.onclick = (ev) => {
      ev.stopPropagation();
      f();
    }));
    on(".dw-prev", () => this.select(this.index - 1));
    on(".dw-next", () => this.select(this.index + 1));
    this.under.querySelectorAll<HTMLButtonElement>(".dw-dot").forEach((b, k) => (b.onclick = (ev) => {
      ev.stopPropagation();
      this.select(k);
    }));
    const p = this.teacher.player;
    const label = () => {
      const at = this.under.querySelector(".dw-at");
      if (at) at.textContent = p.frames.length ? `${p.frame + 1} / ${p.frames.length}` : "";
    };
    p.onFrame = label;
    label();
    on(".dw-back", () => (p.step(-1), audio.sfx("uiClick")));
    on(".dw-on", () => (p.step(1), audio.sfx("uiClick")));
  }

  /** Swipes on the window go through the demos (touch screens). */
  private listen() {
    let x0 = 0, y0 = 0, id = -1;
    this.slot.addEventListener("pointerdown", (e) => {
      id = e.pointerId;
      x0 = e.clientX;
      y0 = e.clientY;
    });
    this.slot.addEventListener("pointerup", (e) => {
      if (e.pointerId !== id) return;
      id = -1;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      if (this.entries.length > 1 && Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.5) this.select(this.index + (dx < 0 ? 1 : -1));
    });
    this.slot.addEventListener("pointercancel", () => (id = -1));
    // Arrow keys go through them too, while this window is on top.
    const onKey = (e: KeyboardEvent) => {
      if (this.teacher.top !== this || this.entries.length < 2) return;
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        this.select(this.index + (e.key === "ArrowRight" ? 1 : -1));
      }
    };
    addEventListener("keydown", onKey);
    this.unlisten = () => removeEventListener("keydown", onKey);
  }
  private unlisten = () => {};

  /**
   * Each frame, while on top: put the inset where the slot is now and cut the card's hole there.
   * Returns how much it shows (the card's fade), 0 once it's gone.
   */
  track(): number {
    if (this.gone) return 0;
    const wrap = this.wrap;
    if (!this.slot.isConnected || !wrap || wrap.classList.contains("closing")) {
      this.dispose();
      return 0;
    }
    const [a, b, c] = this.corners.map((m) => m.getBoundingClientRect());
    const ux = b!.left - a!.left, uy = b!.top - a!.top, vx = c!.left - a!.left, vy = c!.top - a!.top;
    const w = Math.hypot(ux, uy), h = Math.hypot(vx, vy);
    if (w < 8 || h < 8) return 0;
    // The window in screen UV: its corner, and the inverse of its edges.
    const W = innerWidth, H = innerHeight;
    const ax = ux / W, ay = uy / H, bx = vx / W, by = vy / H;
    const det = ax * by - bx * ay;
    inset.origin.value.set(a!.left / W, a!.top / H);
    inset.axes.value.set(by / det, -bx / det, -ay / det, ax / det);
    inset.size.value.set(w, h);
    const r = parseFloat(getComputedStyle(this.slot).borderTopLeftRadius) || 0;
    inset.radius.value = r;
    // The picture's resolution: the slot's, in device pixels (less on the low preset).
    const dpr = Math.min(devicePixelRatio, 2) * (settings().graphics.preset === "low" ? 0.6 : 1);
    const k = Math.min(1, 1000 / (w * dpr));
    this.teacher.stage.setSize(w * dpr * k, h * dpr * k);
    // Only the rows the fold shows: the picture is drawn there and nowhere else (the overlay
    // round the card is see-through), and the hole through the card's overlay is cut there.
    const rows = this.shows(h);
    inset.rows.value.set(rows[0] / h, rows[1] / h);
    const wr = wrap.getBoundingClientRect();
    const key = [a!.left - wr.left, a!.top - wr.top, ux, uy, vx, vy, wr.width, wr.height, ...rows].map((v) => v.toFixed(1)).join(",");
    if (this.shown && key !== this.maskKey) this.cut(key);
    return Number(getComputedStyle(wrap).opacity) || 0;
  }

  /**
   * The rows of the slot its fold shows, from its top edge (screen px, `h` the slot's height
   * there; they can run past the slot): the fold's visible box, and how far its edges fade.
   */
  private shows(h: number): [number, number, number, number] {
    const all: [number, number, number, number] = [-1e4, 1e4, 0, 0];
    const fold = this.fold;
    if (!fold || fold.scrollHeight <= fold.clientHeight) return all;
    // The slot's place in the fold's content (the fold is its offset parent, or above it).
    let top = 0, e: HTMLElement | null = this.slot;
    while (e && e !== fold) {
      top += e.offsetTop;
      e = e.offsetParent as HTMLElement | null;
    }
    if (e !== fold || !this.slot.offsetHeight) return all;
    const s = h / this.slot.offsetHeight;
    const cs = getComputedStyle(fold);
    const fade = (p: string) => (parseFloat(cs.getPropertyValue(p)) || 0) * s;
    const y0 = (fold.scrollTop - top) * s;
    return [y0, y0 + fold.clientHeight * s, fade("--lh-fade-top"), fade("--lh-fade-end")];
  }

  /** The picture is drawn: cut the hole (or close it while the picture isn't there). */
  live(on: boolean) {
    if (on === this.shown || this.gone) return;
    this.shown = on;
    if (!on) {
      this.maskKey = "";
      this.wrap?.style.removeProperty("mask-image");
      this.wrap?.style.removeProperty("-webkit-mask-image");
    }
  }

  private cut(key: string) {
    this.maskKey = key;
    const [x, y, ux, uy, vx, vy, W, H, y0, y1, f0, f1] = key.split(",").map(Number) as number[];
    const w = Math.hypot(ux!, uy!), h = Math.hypot(vx!, vy!);
    const r = parseFloat(getComputedStyle(this.slot).borderTopLeftRadius) || 0;
    // Opaque everywhere but a rounded rectangle, turned and placed like the slot, and only along
    // the rows the fold shows (a gradient down the slot: the card stays where the fold hides it,
    // and comes in softly where the fold's edges fade, clear bands and all, as the fold's own
    // mask in hud/lanternHud.css).
    const m = `matrix(${ux! / w} ${uy! / w} ${vx! / h} ${vy! / h} ${x} ${y})`;
    const span = Math.max(1, y1! - y0!);
    const at = (d: number) => Math.min(0.5, d / span).toFixed(4);
    const stop = (o: string, c: string) => `<stop offset='${o}' stop-color='${c}'/>`;
    const g = `<linearGradient id='g' gradientUnits='userSpaceOnUse' x1='0' y1='${y0}' x2='0' y2='${y1}'>${stop("0", "white")}${stop(at(f0! * 0.2), "white")}${stop(at(f0!), "black")}${stop(String(1 - +at(f1!)), "black")}${stop(String(1 - +at(f1! * 0.5)), "white")}${stop("1", "white")}</linearGradient>`;
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${W}' height='${H}'><defs>${g}<mask id='m'><rect width='100%' height='100%' fill='white'/><rect width='${w}' height='${h}' rx='${r}' transform='${m}' fill='url(#g)'/></mask></defs><rect width='100%' height='100%' mask='url(#m)'/></svg>`;
    const url = `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
    const s = this.wrap!.style;
    s.setProperty("mask-image", url);
    s.setProperty("-webkit-mask-image", url);
    s.setProperty("mask-size", "100% 100%");
    s.setProperty("mask-repeat", "no-repeat");
  }

  dispose() {
    if (this.gone) return;
    this.live(false);
    this.gone = true;
    this.unlisten();
    if (this.teacher.player.onFrame) this.teacher.player.onFrame = null;
    this.teacher.close(this);
  }
}
