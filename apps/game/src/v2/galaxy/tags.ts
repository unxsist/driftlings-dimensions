import type { Vector3 } from "three/webgpu";

/** Where a point in the galaxy is on screen (CSS px), and whether it's behind the camera. */
type Project = (p: Vector3) => { x: number; y: number; behind: boolean };

/** Where a tag goes, round the thing it names. */
export interface TagSpot {
  /** Where the tag's bottom edge sits when it hangs above (the usual place). */
  above: () => Vector3;
  /** Where its top edge sits when the room above is taken (by the HUD, the screen's edge). */
  below: () => Vector3;
  /** Where its rope is tied: on top of the thing, or under it when the tag hangs below. */
  tie: (below: boolean) => Vector3;
}

interface Tag extends TagSpot {
  el: HTMLElement;
  rope: HTMLElement;
  /** Half its width and its height (CSS px), measured on resize. */
  hw: number;
  h: number;
  /** Its bottom-centre this frame, and whether it hangs below its thing. */
  x: number;
  y: number;
  low: boolean;
}

/** How far tags keep from the screen's edges, the HUD and each other (px). */
const GAP = 8;
/** How much a tag prefers hanging above its thing, and how much better the other side must be to change (px). */
const PREFER = 24, SWAY = 12;
/** What a tangle costs (px of moving instead): a rope crossing another, or running under a tag. */
const TANGLE = 160;

/** A rectangle on screen (CSS px). */
interface Box { l: number; t: number; r: number; b: number }
const boxOf = (t: Tag, x: number, y: number): Box => ({ l: x - t.hw, t: y - t.h, r: x + t.hw, b: y });
const meets = (a: Box, o: Box) => a.l < o.r + GAP && a.r > o.l - GAP && a.t < o.b + GAP && a.b > o.t - GAP;

/** A rope's run on screen, from a tag's middle to where it's tied. */
interface Run { x0: number; y0: number; x1: number; y1: number }
/** Whether two runs cross. */
function crosses(a: Run, b: Run): boolean {
  const side = (px: number, py: number, r: Run) => Math.sign((r.x1 - r.x0) * (py - r.y0) - (r.y1 - r.y0) * (px - r.x0));
  return side(a.x0, a.y0, b) !== side(a.x1, a.y1, b) && side(b.x0, b.y0, a) !== side(b.x1, b.y1, a);
}
/** Whether a run passes under a box (where another tag would hide it, and seem tied to that tag). */
function under(r: Run, o: Box): boolean {
  const inside = (x: number, y: number) => x > o.l && x < o.r && y > o.t && y < o.b;
  if (inside(r.x1, r.y1)) return true;
  const edges: Run[] = [{ x0: o.l, y0: o.t, x1: o.r, y1: o.t }, { x0: o.r, y0: o.t, x1: o.r, y1: o.b }, { x0: o.r, y0: o.b, x1: o.l, y1: o.b }, { x0: o.l, y0: o.b, x1: o.l, y1: o.t }];
  return edges.some((e) => crosses(r, e));
}

/**
 * The free spots near where a tag wants its bottom-centre (x0, y0), nearest first: on screen and
 * clear of everything in `taken`. Searched a few steps deep: from a spot that's in the way of
 * something, the tag tries just past each side of it (above, below, left, right), and so on.
 */
function freeSpots(t: Tag, x0: number, y0: number, taken: Box[], W: number, H: number): { x: number; y: number; d: number }[] {
  const cx = (x: number) => Math.min(Math.max(x, t.hw + GAP), W - t.hw - GAP);
  const cy = (y: number) => Math.min(Math.max(y, t.h + GAP), H - GAP);
  const start = { x: cx(x0), y: cy(y0) };
  const found: { x: number; y: number; d: number }[] = [];
  let frontier = [start];
  const seen = new Set<string>();
  for (let depth = 0; depth < 4 && frontier.length; depth++) {
    const next: { x: number; y: number }[] = [];
    for (const p of frontier) {
      const key = `${Math.round(p.x)},${Math.round(p.y)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const box = boxOf(t, p.x, p.y);
      const inWay = taken.filter((o) => meets(box, o));
      if (!inWay.length) {
        found.push({ ...p, d: Math.hypot(p.x - x0, p.y - y0) });
        continue;
      }
      for (const o of inWay) {
        next.push({ x: p.x, y: cy(o.b + GAP + t.h) }, { x: p.x, y: cy(o.t - GAP) }, { x: cx(o.l - GAP - t.hw), y: p.y }, { x: cx(o.r + GAP + t.hw), y: p.y });
      }
    }
    frontier = next;
  }
  // Nowhere free at all (a tiny window): stay put, on screen.
  if (!found.length) found.push({ ...start, d: Math.hypot(start.x - x0, start.y - y0) + 1e4 });
  return found.sort((a, b) => a.d - b.d);
}

/**
 * The galaxy's felt tags (the world names, the mystery's "???"): each floats over what it names and
 * is tied to it by a short rope, so it never hangs in the sky on its own. At any window size a tag
 * stays whole on screen and clear of the HUD (the beam, the sign, the button perch, the lanterns, the
 * hint) and of the other tags: it takes the free spot nearest its place above its thing, or below it
 * when that's nearer, where its rope crosses no other rope and runs under no other tag. The rope
 * stretches to stay tied.
 */
export class GalaxyTags {
  private tags: Tag[] = [];

  /** `keepOut`: the HUD pieces to keep clear of (measured every frame, so a perch that moves is fine). */
  constructor(private layer: HTMLElement, private keepOut: () => Element[]) {
    addEventListener("resize", () => this.measure());
    void document.fonts?.ready.then(() => this.measure());
  }

  add(el: HTMLElement, spot: TagSpot): void {
    const rope = document.createElement("i");
    rope.className = "tie";
    rope.setAttribute("aria-hidden", "true");
    this.layer.prepend(rope); // under every tag
    this.layer.appendChild(el);
    this.tags.push({ ...spot, el, rope, hw: 0, h: 0, x: 0, y: 0, low: false });
    this.measure();
  }

  measure(): void {
    for (const t of this.tags) {
      t.hw = t.el.offsetWidth / 2;
      t.h = t.el.offsetHeight;
    }
  }

  /** Lay the tags out for this frame. */
  place(project: Project): void {
    const W = innerWidth, H = innerHeight;
    const hud: Box[] = this.keepOut().map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }));
    const far = (p: { x: number; y: number; behind: boolean }) => p.behind || p.x < -0.2 * W || p.x > 1.2 * W || p.y < -0.2 * H || p.y > 1.2 * H;
    // Top of the screen first; each placed tag is then in the way of the rest.
    const wants = this.tags.map((t) => ({ t, a: project(t.above()), b: project(t.below()) })).sort((p, q) => p.a.y - q.a.y);
    const taken: Box[] = [...hud], tags: Box[] = [], runs: Run[] = [];
    const live: { t: Tag; tie: { x: number; y: number; behind: boolean } }[] = [];
    for (const { t, a, b } of wants) {
      // Something well off screen (or behind) loses its tag rather than pinning it to the edge.
      if (far(a) && far(b)) {
        this.hide(t);
        continue;
      }
      const ties = [project(t.tie(false)), project(t.tie(true))];
      // Every free spot on both sides, scored: how far it moved, a preference for above (PREFER), a
      // cost for changing sides (SWAY, so a tag doesn't flicker as things sway), and a big one for a
      // rope that would cross another rope or run under another tag (or a tag sat on another's rope).
      let best: { x: number; y: number; low: boolean; cost: number } | null = null;
      for (const low of [false, true]) {
        const tie = ties[low ? 1 : 0]!;
        for (const s of freeSpots(t, low ? b.x : a.x, low ? b.y + t.h : a.y, taken, W, H)) {
          let cost = s.d + (low ? PREFER : 0) + (low !== t.low ? SWAY : 0);
          if (best && cost >= best.cost) break;
          const run = { x0: s.x, y0: s.y - t.h / 2, x1: tie.x, y1: tie.y }, box = boxOf(t, s.x, s.y);
          const tangles = runs.filter((r) => crosses(run, r) || under(r, box)).length + tags.filter((o) => under(run, o)).length;
          cost += tangles * TANGLE;
          if (!best || cost < best.cost) best = { x: s.x, y: s.y, low, cost };
        }
      }
      t.x = best!.x;
      t.y = best!.y;
      t.low = best!.low;
      const tie = ties[t.low ? 1 : 0]!;
      const box = boxOf(t, t.x, t.y);
      taken.push(box);
      tags.push(box);
      runs.push({ x0: t.x, y0: t.y - t.h / 2, x1: tie.x, y1: tie.y });
      live.push({ t, tie });
    }
    for (const { t, tie } of live) {
      t.el.classList.remove("away");
      t.el.style.translate = `${t.x}px ${t.y}px`;
      // The rope, from the tag's middle (the felt hides that end) to where it's tied.
      const sx = t.x, sy = t.y - t.h / 2, dx = tie.x - sx, dy = tie.y - sy;
      t.rope.classList.toggle("away", tie.behind);
      t.rope.style.translate = `${sx}px ${sy}px`;
      t.rope.style.height = `${Math.hypot(dx, dy)}px`;
      t.rope.style.rotate = `${Math.atan2(-dx, dy)}rad`;
    }
  }

  private hide(t: Tag): void {
    t.el.classList.add("away");
    t.rope.classList.add("away");
  }
}
