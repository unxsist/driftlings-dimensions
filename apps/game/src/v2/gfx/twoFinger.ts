/**
 * Two-finger gestures on a touch screen: pinch to zoom, drag both fingers to pan, twist to turn.
 * One-finger drags and taps stay with the page's own pointer handling; while `active` it
 * should ignore touches, so a pinch never ends in a tap.
 */
export interface TwoFingerMoves {
  /** The fingers' spread changed by this factor (> 1: they moved apart). */
  pinch(k: number): void;
  /** Their midpoint moved by this many screen pixels. */
  pan(dx: number, dy: number): void;
  /** The line between them turned by this many radians (clockwise on screen is positive). */
  turn(da: number): void;
  /** A second finger landed: the page should drop any one-finger drag in progress. */
  start?(): void;
}

export class TwoFinger {
  private fingers = new Map<number, { x: number; y: number }>();
  private last: { cx: number; cy: number; d: number; a: number } | null = null;
  /** From the moment a second finger lands until every finger has lifted. */
  active = false;

  constructor(el: HTMLElement, private on: TwoFingerMoves) {
    // Capture, so this sees a finger before the page's own handlers on the same element.
    el.addEventListener("pointerdown", (e) => this.down(e), { capture: true });
    addEventListener("pointermove", (e: PointerEvent) => this.move(e), { capture: true });
    addEventListener("pointerup", (e: PointerEvent) => this.up(e), { capture: true });
    addEventListener("pointercancel", (e: PointerEvent) => this.up(e), { capture: true });
  }

  private measure() {
    const [p, q] = [...this.fingers.values()] as [{ x: number; y: number }, { x: number; y: number }];
    return { cx: (p.x + q.x) / 2, cy: (p.y + q.y) / 2, d: Math.max(1, Math.hypot(q.x - p.x, q.y - p.y)), a: Math.atan2(q.y - p.y, q.x - p.x) };
  }

  private down(e: PointerEvent) {
    if (e.pointerType !== "touch") return;
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.fingers.size === 2) {
      this.active = true;
      this.last = this.measure();
      this.on.start?.();
    }
  }

  private move(e: PointerEvent) {
    const f = this.fingers.get(e.pointerId);
    if (!f) return;
    f.x = e.clientX;
    f.y = e.clientY;
    if (this.fingers.size !== 2 || !this.last) return;
    const m = this.measure(), l = this.last;
    let da = m.a - l.a;
    if (da > Math.PI) da -= Math.PI * 2;
    if (da < -Math.PI) da += Math.PI * 2;
    this.on.pinch(m.d / l.d);
    this.on.pan(m.cx - l.cx, m.cy - l.cy);
    this.on.turn(da);
    this.last = m;
  }

  private up(e: PointerEvent) {
    if (!this.fingers.delete(e.pointerId)) return;
    this.last = this.fingers.size === 2 ? this.measure() : null;
    if (this.fingers.size === 0) this.active = false;
  }
}
