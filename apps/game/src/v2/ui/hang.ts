import "./hang.css";

/**
 * The hanging system: every rope in the UI runs from a real anchor (the log beam across the top,
 * a branch, a frame log) down to a real attach point (a brass eyelet on a sign or a button), and
 * its length comes from the layout, so nothing ever dangles in mid-air, at any size or UI scale.
 *
 * Markup (attributes, so any screen can use it from an HTML string):
 *
 *   <div class="sp-beam" data-anchor="beam"></div>                 an anchor (ropes tie round it)
 *   <div class="sign" ${hangOn("beam", { eyes: "14%,86%" })}>…</div>   a hanger: two ropes up to it
 *   ${lantern({ anchor: "beam", left: "24px", drop: 18 })}          a lantern on its own rope
 *
 * Anchor attributes: `data-anchor` (its name), `data-tie` (where ropes tie, as a fraction of its
 * height; 0.5), `data-knots="0"` (no rope wraps drawn, e.g. a branch's leaves hide them),
 * `data-tie-as="eye"` (the rope goes through an eyelet in it: a sign or button hung below another).
 * An element can be both a hanger and an anchor (a chain of buttons).
 * Hanger attributes: `data-hang` (the anchor's name), `data-eyes` (eyelet x positions: px from
 * the left, negative px from the right, or %), `data-eye-y` (eyelet height from the top, px),
 * `data-drop` (if set, the hanger is moved to hang this many px below the anchor's tie line),
 * `data-sway` (degrees; 0 for still), `data-eyelets="0"` (no brass eyelets: it has its own ring),
 * `data-ends="knot"` (a rope wrap at the hanger's end instead of an eyelet: a log hung from a log).
 * `data-eye-y` may also be a % of the hanger's height. Eyelet positions are from the hanger's
 * outer (border) edge, whatever border its board has.
 *
 * A breakpoint can hang a hanger elsewhere from CSS: `--hang-on: <anchor>` and `--hang-drop: <px>`
 * override `data-hang` and `data-drop` (e.g. on a phone the HUD's button log hangs from the level
 * sign instead of the beam). They don't inherit.
 *
 * Hangers sway by `rotate` about their anchor, and an entry animation may `transform: rotate()`
 * about the same point; don't position a hanger with `transform` (use left/top/margins): while
 * measuring, hangers are briefly set upright with `transform: none`.
 *
 * `rig(root)` watches a screen: it draws the ropes, knots and eyelets inside each hanger (so they
 * sway with it, about the anchor), and redraws them when anything resizes or a hanger is added.
 * A hanger whose anchor isn't there gets no ropes and the class `hang-free` instead.
 * `checkRigging()` lists any rope whose top end isn't on an anchor, whose bottom end isn't on its
 * hanger, or whose eyelet or wrap sits on a button (scripts/ui-capture.mjs).
 */

export interface HangOpts {
  /** Eyelet x positions along the hanger's top: "18%,82%" (default), "50%", "24,-24" (px). */
  eyes?: string;
  /** How far below the hanger's top edge the eyelets sit (px, default 10). */
  eyeY?: number;
  /** Hang this many px below the anchor's tie line (moves the hanger). */
  drop?: number;
  /** Sway amplitude in degrees (default 0.5; 0 for still). */
  sway?: number;
  /** Draw brass eyelets at the attach points (default true). */
  eyelets?: boolean;
}

/** The attributes that hang an element from an anchor, for an HTML string. */
export function hangOn(anchor: string, o: HangOpts = {}): string {
  let s = `data-hang="${anchor}"`;
  if (o.eyes) s += ` data-eyes="${o.eyes}"`;
  if (o.eyeY !== undefined) s += ` data-eye-y="${o.eyeY}"`;
  if (o.drop !== undefined) s += ` data-drop="${o.drop}"`;
  if (o.sway !== undefined) s += ` data-sway="${o.sway}"`;
  if (o.eyelets === false) s += ` data-eyelets="0"`;
  return s;
}

/** A glowing paper lantern on a rope from an anchor (the beam or a branch, never a board). */
export function lantern(o: { anchor: string; left?: string; right?: string; drop: number; size?: number; cls?: string; sway?: number }): string {
  const side = o.left !== undefined ? `left:${o.left}` : `right:${o.right ?? "0"}`;
  return `<div class="hang-lantern ${o.cls ?? ""}" ${hangOn(o.anchor, { eyes: "50%", eyeY: 1, drop: o.drop, sway: o.sway ?? 2.2, eyelets: false })} style="${side};width:${o.size ?? 46}px"><img src="/ui/kit/lantern.webp" alt=""></div>`;
}

export interface Rigging {
  /** Redraw every rope now (normally automatic). */
  refresh(): void;
  destroy(): void;
}

const PART = "hang-part";
/** Where the eyelets go when a hanger doesn't say. */
const EYES = "18%,82%";

/** Parse one eyelet position against a width. */
function eyeX(spec: string, w: number): number {
  const t = spec.trim();
  if (t.endsWith("%")) return (parseFloat(t) / 100) * w;
  const v = parseFloat(t);
  return v < 0 || Object.is(v, -0) ? w + v : v;
}

/**
 * Where a hanger's ropes come down: their x in its offset parent's px, from its layout box (no
 * sway, no entry animation), for layout code that keeps other things out of their way.
 */
export function ropeXs(el: HTMLElement): number[] {
  return (el.dataset.eyes ?? EYES).split(",").map((spec) => el.offsetLeft + eyeX(spec, el.offsetWidth));
}

let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

/** The anchor a hanger hangs from: `--hang-on` (set by a breakpoint) or `data-hang`. */
function hangName(el: HTMLElement, cs = getComputedStyle(el)): string {
  return cs.getPropertyValue("--hang-on").trim() || el.dataset.hang!;
}
/** How far below its anchor's tie line a hanger hangs: `--hang-drop` or `data-drop` (none: it stays put). */
function hangDrop(el: HTMLElement, cs: CSSStyleDeclaration): number | undefined {
  const v = cs.getPropertyValue("--hang-drop").trim() || el.dataset.drop;
  return v === undefined || v === "" ? undefined : Number(v);
}

/** Hang everything under `root` (and keep it hung). */
export function rig(root: HTMLElement): Rigging {
  let queued = 0;
  let alive = true;
  const schedule = () => {
    if (queued || !alive) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      draw();
    });
  };
  const ro = new ResizeObserver(schedule);
  const watched = new Set<Element>();
  const watch = (el: Element) => {
    if (watched.has(el)) return;
    watched.add(el);
    ro.observe(el);
  };
  watch(root);

  function anchors(): Map<string, HTMLElement> {
    const m = new Map<string, HTMLElement>();
    // Anchors inside the root, and page-level ones (a card can hang from the HUD's beam).
    for (const a of document.querySelectorAll<HTMLElement>("[data-anchor]")) if (a.isConnected && a.offsetParent !== null) m.set(a.dataset.anchor!, a);
    return m;
  }

  function draw() {
    if (!alive) return;
    const hangers = [...root.querySelectorAll<HTMLElement>("[data-hang]")];
    if (root.matches("[data-hang]")) hangers.unshift(root);
    const anch = anchors();
    for (const a of anch.values()) watch(a);
    // Measure with every sway paused (a rotated box would skew the numbers).
    document.documentElement.classList.add("hang-measuring");
    const plans: { el: HTMLElement; ropes: { x: number; y: number; tx: number; ty: number }[]; bx: number; by: number; topEye: boolean; knotH: number; endKnot: number; sway: number; eyelets: boolean; free: boolean }[] = [];
    // Drops first (they move hangers), then measure for ropes.
    for (const el of hangers) {
      watch(el);
      const cs = getComputedStyle(el);
      const a = anch.get(hangName(el, cs));
      const drop = hangDrop(el, cs);
      if (!a || drop === undefined) continue;
      const ar = a.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const s = r.width / (el.offsetWidth || 1) || 1;
      const tie = ar.top + ar.height * Number(a.dataset.tie ?? 0.5);
      const want = tie + drop * s;
      const cur = parseFloat(cs.top) || 0;
      const next = cur + (want - r.top) / s;
      if (Math.abs(next - cur) > 0.5) el.style.top = `${next.toFixed(1)}px`;
    }
    for (const el of hangers) {
      const a = anch.get(hangName(el));
      if (!a) {
        plans.push({ el, ropes: [], bx: 0, by: 0, topEye: false, knotH: 0, endKnot: 0, sway: 0, eyelets: false, free: true });
        continue;
      }
      const ar = a.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const s = r.width / (el.offsetWidth || 1) || 1;
      const w = el.offsetWidth;
      const ey = el.dataset.eyeY ?? "10";
      const eyY = ey.endsWith("%") ? (parseFloat(ey) / 100) * el.offsetHeight : Number(ey);
      const tie = ar.top + ar.height * Number(a.dataset.tie ?? 0.5);
      const ropes = (el.dataset.eyes ?? EYES).split(",").map((spec) => {
        const x = eyeX(spec, w);
        const sx = r.left + x * s;
        // The rope rises straight up to the anchor; where the anchor is narrower, it angles in.
        const tx = Math.min(ar.right - 6 * s, Math.max(ar.left + 6 * s, sx));
        return { x, y: eyY, tx: (tx - r.left) / s, ty: (tie - r.top) / s };
      });
      // How the rope meets the anchor: wrapped round it (a log or branch), through an eyelet (a
      // sign or button above, `data-tie-as="eye"`), or nothing drawn (`data-knots="0"`).
      const tieEye = a.dataset.tieAs === "eye";
      const knotH = a.dataset.knots === "0" || tieEye ? 0 : Number(getComputedStyle(a).getPropertyValue("--knot")) || (ar.height / s) * 1.12;
      const endKnot = el.dataset.ends === "knot" ? Number(getComputedStyle(el).getPropertyValue("--knot")) || el.offsetHeight * 1.12 : 0;
      // Everything above is measured from the hanger's outer (border) edge, but its parts are
      // placed from inside its border (absolute positioning): a board with a border (a sign, a
      // log) needs them moved back by it.
      plans.push({ el, ropes, bx: el.clientLeft, by: el.clientTop, topEye: tieEye, knotH, endKnot, sway: Number(el.dataset.sway ?? 0.5), eyelets: el.dataset.eyelets !== "0" && !endKnot, free: false });
    }
    document.documentElement.classList.remove("hang-measuring");
    // Then write (no reads from here on: one layout per redraw).
    for (const p of plans) {
      const X = (v: number) => (v - p.bx).toFixed(1), Y = (v: number) => (v - p.by).toFixed(1);
      for (const e of p.el.querySelectorAll(`:scope > .${PART}`)) e.remove();
      const frag = document.createDocumentFragment();
      const part = (cls: string, css: string) => {
        const e = document.createElement("i");
        e.className = `${PART} ${cls}`;
        e.setAttribute("aria-hidden", "true");
        e.style.cssText = css;
        frag.append(e);
      };
      p.el.classList.toggle("hang-free", p.free);
      for (const rp of p.ropes) {
        const dx = rp.tx - rp.x, dy = rp.ty - rp.y;
        const len = Math.hypot(dx, dy);
        if (len < 1) continue;
        part("hang-rope", `left:${X(rp.x)}px;top:${Y(rp.y - len)}px;height:${len.toFixed(1)}px;rotate:${((Math.atan2(dx, -dy) * 180) / Math.PI).toFixed(2)}deg`);
        if (p.knotH) part("hang-knot", `left:${X(rp.tx)}px;top:${Y(rp.ty)}px;height:${p.knotH.toFixed(1)}px`);
        if (p.topEye) part("hang-eye", `left:${X(rp.tx)}px;top:${Y(rp.ty)}px`);
        if (p.eyelets) part("hang-eye", `left:${X(rp.x)}px;top:${Y(rp.y)}px`);
        if (p.endKnot) part("hang-knot end", `left:${X(rp.x)}px;top:${Y(rp.y)}px;height:${p.endKnot.toFixed(1)}px`);
      }
      p.el.prepend(frag);
      // Sway about the middle of the rope tops (the anchor), slower on longer ropes. (The
      // transform origin is from the outer edge, like the measurements.)
      if (p.ropes.length && p.sway > 0) {
        const ox = p.ropes.reduce((a, r) => a + r.tx, 0) / p.ropes.length;
        const oy = p.ropes.reduce((a, r) => a + r.ty, 0) / p.ropes.length;
        const len = p.ropes.reduce((a, r) => a + Math.hypot(r.tx - r.x, r.ty - r.y), 0) / p.ropes.length;
        p.el.style.transformOrigin = `${ox.toFixed(1)}px ${oy.toFixed(1)}px`;
        p.el.style.setProperty("--sway-a", `${p.sway}deg`);
        if (!p.el.style.getPropertyValue("--sway-t")) {
          p.el.style.setProperty("--sway-t", `${(3.2 + Math.sqrt(Math.max(10, len)) * 0.35 + rnd() * 1.2).toFixed(2)}s`);
          p.el.style.setProperty("--sway-d", `${(-rnd() * 8).toFixed(2)}s`);
        }
        p.el.classList.add("hang-sways");
      } else p.el.classList.remove("hang-sways");
    }
    // (Our own parts coming and going isn't news.)
    mo.takeRecords();
  }

  // New hangers (a card, a rebuilt HUD) and anchors: redraw. So too when something else wipes a
  // hanger's ropes (its contents replaced with innerHTML, as a status board's are).
  const HUNG = "[data-hang],[data-anchor]";
  const mo = new MutationObserver((list) => {
    for (const m of list) {
      for (const n of m.addedNodes) if (n instanceof HTMLElement && !n.classList.contains(PART) && (n.matches(HUNG) || n.querySelector(HUNG))) return schedule();
      for (const n of m.removedNodes) {
        if (!(n instanceof HTMLElement)) continue;
        if (n.classList.contains(PART) ? (m.target as Element).isConnected : n.matches(HUNG) || n.querySelector(HUNG)) return schedule();
      }
    }
  });
  mo.observe(root, { childList: true, subtree: true });
  // A hanger that animates in (a card dropping) is measured again when it lands.
  root.addEventListener("animationend", schedule);
  root.addEventListener("transitionend", schedule);
  addEventListener("resize", schedule);
  void document.fonts?.ready.then(schedule);
  schedule();
  return {
    refresh: draw,
    destroy() {
      alive = false;
      cancelAnimationFrame(queued);
      ro.disconnect();
      mo.disconnect();
      root.removeEventListener("animationend", schedule);
      root.removeEventListener("transitionend", schedule);
      removeEventListener("resize", schedule);
    },
  };
}

/**
 * Every rope whose top end isn't on its anchor (more than `slack` px away), whose bottom end isn't
 * on its hanger, or that hangs from nothing; and every eyelet or rope wrap drawn over a button.
 * An empty list means everything is tied on. For captures and tests.
 */
export function checkRigging(slack = 4): string[] {
  const bad: string[] = [];
  const anch = new Map<string, DOMRect>();
  for (const a of document.querySelectorAll<HTMLElement>("[data-anchor]")) if (a.offsetParent !== null) anch.set(a.dataset.anchor!, a.getBoundingClientRect());
  const off = (p: { x: number; y: number }, r: DOMRect, d: number) => p.x < r.left - d || p.x > r.right + d || p.y < r.top - d || p.y > r.bottom + d;
  for (const el of document.querySelectorAll<HTMLElement>("[data-hang]")) {
    if (el.offsetParent === null) continue;
    const name = hangName(el);
    const ar = anch.get(name);
    const ropes = el.querySelectorAll<HTMLElement>(":scope > .hang-rope");
    const label = `${el.className.split(" ")[0] || el.tagName} → ${name}`;
    if (!ar) {
      if (ropes.length) bad.push(`${label}: ropes but no anchor`);
      continue;
    }
    if (!ropes.length) bad.push(`${label}: no ropes`);
    const hr = el.getBoundingClientRect();
    for (const r of ropes) {
      // The rope's box rotates about its bottom end (the hanger's eyelet): the top end is the
      // corner the rope leans towards, the bottom end the opposite one.
      const b = r.getBoundingClientRect();
      const ang = (parseFloat(r.style.rotate) || 0) * (Math.PI / 180);
      const mid = (b.left + b.right) / 2;
      const top = { x: ang > 0 ? b.right : ang < 0 ? b.left : mid, y: b.top };
      const end = { x: ang > 0 ? b.left : ang < 0 ? b.right : mid, y: b.bottom };
      if (off(top, ar, slack)) bad.push(`${label}: rope top at ${Math.round(top.x)},${Math.round(top.y)} is off the anchor`);
      // The bottom end on the hanger's own board (not past the end of a log).
      if (off(end, hr, 0)) bad.push(`${label}: rope end at ${Math.round(end.x)},${Math.round(end.y)} is off the hanger`);
    }
    // An eyelet or a wrap is tied to the wood, never drawn over a button on it (buttons are
    // discs and pills: rounded boxes).
    const buttons = [...el.querySelectorAll<HTMLElement>("button")].map((b) => b.getBoundingClientRect());
    const onButton = (c: { x: number; y: number }, half: number, b: DOMRect) => {
      const r = Math.min(b.width, b.height) / 2;
      const dx = Math.max(b.left + r - c.x, 0, c.x - (b.right - r)), dy = Math.max(b.top + r - c.y, 0, c.y - (b.bottom - r));
      return Math.hypot(dx, dy) - r < half - 2;
    };
    for (const p of el.querySelectorAll<HTMLElement>(":scope > .hang-eye, :scope > .hang-knot.end")) {
      const pr = p.getBoundingClientRect();
      const c = { x: (pr.left + pr.right) / 2, y: (pr.top + pr.bottom) / 2 };
      if (buttons.some((b) => b.width > 0 && onButton(c, pr.width / 2, b))) bad.push(`${label}: ${p.classList.contains("hang-eye") ? "eyelet" : "rope wrap"} at ${Math.round(c.x)},${Math.round(c.y)} is on a button`);
    }
  }
  return bad;
}

(window as unknown as Record<string, unknown>).__rigCheck = checkRigging;
