/**
 * The trailer's title cards, in the game's own felt and wood (ui/sprites.css, the kit's fonts and
 * the logo), laid over the picture so they're captured in the frames. Every motion (a sign
 * dropping in on its ropes and swinging to rest, the logo settling and bobbing) is worked out from
 * `performance.now()` each frame, so the virtual clock steps it exactly; nothing is a CSS animation.
 *
 * - `line`: a honey-wood sign hung on two ropes from the top of the screen, a sprig on its corner.
 * - `logo`: the Driftlings: Dimensions logo, settling in and bobbing gently.
 * - `end`: the logo over a wooden plank with the game's address and a felt line under it.
 */
export type CardSpec =
  | { kind: "line"; text: string; sub?: string; size?: number; drop?: number; x?: number }
  | { kind: "logo"; width?: number; y?: number }
  | { kind: "end"; url: string; line?: string; width?: number };

interface Card {
  id: number;
  el: HTMLElement;
  spec: CardSpec;
  start: number;
  /** When it started fading out (and over how long). */
  out: number | null;
  outSecs: number;
}

const CSS = `
.cine { position: fixed; inset: 0; z-index: 60; pointer-events: none; overflow: hidden; font-family: var(--lf-title); color: var(--lf-ink); }
.cine .card { position: absolute; left: 0; top: 0; will-change: transform, opacity; }
.cine .hang { transform-origin: 50% 0; display: flex; flex-direction: column; align-items: center; }
.cine .hang .ropes { position: relative; width: 100%; }
.cine .hang .ropes .sp-rope { top: 0; height: 100%; }
.cine .sign { position: relative; padding: 16px 64px 22px; text-align: center; white-space: nowrap; }
.cine .sign .t { display: block; font-weight: 600; letter-spacing: 0.01em; line-height: 1.05; color: var(--lf-ink); text-shadow: 0 2px 0 rgba(255, 244, 222, 0.7); }
.cine .sign .s { display: block; margin-top: 6px; font-family: var(--lf-hand); font-size: 0.42em; color: var(--lf-ink-2); }
.cine .sign .eye { position: absolute; top: 2px; width: 22px; height: 22px; background: url(/ui/kit/eyelet.webp) center / contain no-repeat; }
.cine .sign .sp-sprig { right: -34px; top: -18px; width: 104px; transform: rotate(18deg); }
.cine .sign .sp-bloom { left: -30px; bottom: -22px; width: 92px; }
.cine .logo { display: block; filter: drop-shadow(0 18px 26px rgba(60, 24, 70, 0.45)); }
.cine .endcard { display: flex; flex-direction: column; align-items: center; gap: 6px; }
.cine .endcard .url { margin-top: -10px; padding: 14px 56px 18px; font-size: 54px; font-weight: 600; white-space: nowrap; color: var(--lf-ink); text-shadow: 0 2px 0 rgba(255, 244, 222, 0.7); }
.cine .endcard .line { margin-top: 10px; padding: 8px 34px 10px; font-size: 30px; font-weight: 600; white-space: nowrap; }
.cine .pointer { position: absolute; left: 0; top: 0; width: 34px; height: 40px; filter: drop-shadow(0 3px 3px rgba(60, 30, 20, 0.45)); display: none; }
.cine .pointer svg { width: 100%; height: 100%; overflow: visible; }
.cine .tapring { position: absolute; left: 0; top: 0; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%; border: 4px solid var(--lf-glow); opacity: 0; }
`;

/** A damped swing: an angle (degrees) `s` seconds after letting go from `a0`. */
const swing = (s: number, a0: number, period = 1.25, damp = 2.2) => a0 * Math.exp(-damp * s) * Math.cos((2 * Math.PI * s) / period);
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOut = (u: number) => 1 - (1 - u) ** 3;
/** Ease out with a little overshoot (a felt thing settling). */
const easeBack = (u: number) => {
  const c = 1.4;
  return 1 + (c + 1) * (u - 1) ** 3 + c * (u - 1) ** 2;
};

export function cinemaCards() {
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
  const root = document.createElement("div");
  root.className = "cine lf";
  document.body.appendChild(root);
  const cards: Card[] = [];
  let nextId = 1;
  // A pointer for the shots that show the game's UI being used (the island editor): the screen
  // capture has no cursor of its own. Cream felt with the ink's outline; a golden ring on a tap.
  const pointer = document.createElement("div");
  pointer.className = "pointer";
  pointer.innerHTML = `<svg viewBox="0 0 34 40"><path d="M3 2 L3 31 L10.5 24.5 L15.5 36 L21 33.6 L16 22.4 L26 22 Z" fill="var(--lf-cream)" stroke="var(--lf-ink)" stroke-width="2.6" stroke-linejoin="round"/></svg>`;
  const ring = document.createElement("div");
  ring.className = "tapring";
  root.append(ring, pointer);
  let tapAt = -1e9, px = 0, py = 0;

  function build(spec: CardSpec): HTMLElement {
    const el = document.createElement("div");
    el.className = "card";
    if (spec.kind === "line") {
      const size = spec.size ?? 66;
      const drop = spec.drop ?? 120;
      el.innerHTML = `<div class="hang">
          <div class="ropes" style="height:${drop}px"><span class="sp-rope" style="left:calc(50% - var(--rw) - 4px)"></span><span class="sp-rope" style="left:calc(50% + var(--rw) - 3px)"></span></div>
          <div class="sign sp-sign" style="font-size:${size}px"><i class="eye"></i><i class="eye"></i><span class="t"></span>${spec.sub ? `<span class="s"></span>` : ""}<i class="sp-sprig"></i></div>
        </div>`;
      el.querySelector<HTMLElement>(".t")!.textContent = spec.text;
      if (spec.sub) el.querySelector<HTMLElement>(".s")!.textContent = spec.sub;
    } else if (spec.kind === "logo") {
      el.innerHTML = `<img class="logo" src="/ui/logo_driftlings.webp" alt="Driftlings: Dimensions" style="width:${spec.width ?? 760}px">`;
    } else {
      el.innerHTML = `<div class="endcard">
          <img class="logo" src="/ui/logo_driftlings.webp" alt="Driftlings: Dimensions" style="width:${spec.width ?? 640}px">
          <div class="url sp-sign"></div>
          ${spec.line ? `<div class="line sp-pill moss"></div>` : ""}
        </div>`;
      el.querySelector<HTMLElement>(".url")!.textContent = spec.url;
      if (spec.line) el.querySelector<HTMLElement>(".line")!.textContent = spec.line;
    }
    return el;
  }

  /** Place a line card's ropes over its sign's eyelets, once it has a size. */
  function rigLine(el: HTMLElement) {
    const sign = el.querySelector<HTMLElement>(".sign")!;
    const w = sign.offsetWidth;
    const rw = Math.max(60, w / 2 - 70);
    el.style.setProperty("--rw", `${rw}px`);
    const eyes = sign.querySelectorAll<HTMLElement>(".eye");
    eyes[0]!.style.left = `${w / 2 - rw - 11 - 2}px`;
    eyes[1]!.style.left = `${w / 2 + rw - 11 - 1}px`;
  }

  return {
    show(spec: CardSpec): number {
      const el = build(spec);
      el.style.opacity = "0";
      root.appendChild(el);
      if (spec.kind === "line") rigLine(el);
      const card: Card = { id: nextId++, el, spec, start: performance.now(), out: null, outSecs: 0.6 };
      cards.push(card);
      this.frame(performance.now());
      return card.id;
    },
    hide(id?: number, secs = 0.6) {
      for (const c of cards) if ((id === undefined || c.id === id) && c.out === null) (c.out = performance.now()), (c.outSecs = Math.max(0.01, secs));
    },
    /** Show the pointer at (x, y) (CSS px); `tap`: it presses here now. */
    pointer(x: number, y: number, tap = false) {
      px = x;
      py = y;
      pointer.style.display = "block";
      if (tap) tapAt = performance.now();
      this.frame(performance.now());
    },
    /** Lay every card out for this moment. */
    frame(now: number) {
      // The pointer dips as it presses, and a ring spreads from where it tapped.
      const ts = (now - tapAt) / 1000;
      const dip = ts < 0.25 ? 1 - Math.abs(ts / 0.125 - 1) : 0;
      pointer.style.transform = `translate(${px - 3}px, ${py - 2}px) scale(${1 - 0.12 * dip})`;
      const r = Math.min(1, ts / 0.45);
      ring.style.opacity = ts < 0.45 ? String(0.9 * (1 - r)) : "0";
      ring.style.transform = `translate(${px}px, ${py}px) scale(${0.4 + 0.9 * r})`;
      for (let i = cards.length - 1; i >= 0; i--) {
        const c = cards[i]!;
        const s = (now - c.start) / 1000;
        const fadeOut = c.out === null ? 1 : 1 - clamp01((now - c.out) / 1000 / c.outSecs);
        if (fadeOut <= 0) {
          c.el.remove();
          cards.splice(i, 1);
          continue;
        }
        const W = innerWidth, H = innerHeight;
        const w = c.el.offsetWidth, h = c.el.offsetHeight;
        const spec = c.spec;
        if (spec.kind === "line") {
          // Drops in from above the screen on its ropes and swings to rest; lifts away when it goes.
          const fall = easeBack(clamp01(s / 0.85));
          const lift = c.out === null ? 0 : easeOut(clamp01((now - c.out) / 1000 / c.outSecs));
          const y = -h + (h + 0) * fall - lift * (h * 0.5);
          const x = (spec.x ?? 0.5) * W - w / 2;
          const a = swing(Math.max(0, s - 0.35), 5.5) + Math.sin(s * 1.3) * 0.35;
          c.el.style.transform = `translate(${x}px, ${y}px)`;
          c.el.querySelector<HTMLElement>(".hang")!.style.transform = `rotate(${a}deg)`;
          c.el.style.opacity = String(clamp01(s / 0.25) * fadeOut);
        } else if (spec.kind === "logo") {
          // Settles in (a little overshoot), then bobs as the menu's logo does.
          const k = easeBack(clamp01(s / 1.1));
          const scale = 0.82 + 0.18 * k;
          const bob = Math.sin(s * 1.6) * 6;
          const x = W / 2 - w / 2, y = (spec.y ?? 0.42) * H - h / 2 + bob;
          c.el.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
          c.el.style.opacity = String(clamp01(s / 0.6) * fadeOut);
        } else {
          const k = easeOut(clamp01(s / 1.2));
          const bob = Math.sin(s * 1.4) * 5;
          const x = W / 2 - w / 2, y = H * 0.47 - h / 2 + (1 - k) * 30 + bob;
          c.el.style.transform = `translate(${x}px, ${y}px) scale(${0.94 + 0.06 * k})`;
          c.el.style.opacity = String(clamp01(s / 0.8) * fadeOut);
        }
      }
    },
  };
}
