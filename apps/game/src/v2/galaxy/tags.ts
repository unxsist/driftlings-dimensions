import type { Vector3 } from "three/webgpu";
import type { Rect } from "./frame";

/** Where a point in the galaxy is on screen (CSS px), and whether it's behind the camera. */
type Project = (p: Vector3) => { x: number; y: number; behind: boolean };

/** Where a tag's rope is tied: on top of the thing it names (`below` false), or under it. */
export type TagTie = (below: boolean) => Vector3;

interface Tag {
  el: HTMLElement;
  rope: HTMLElement;
  tie: TagTie;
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
/** How far into the open sky a rope's tie must be for its tag to show (px). */
const OPEN = 24;
/** How far a tag hangs above (or below) where its rope is tied, at the least (px). */
export const TAG_LIFT = 18;
/** How much a tag prefers hanging above its thing, and how much better the other side must be to change (px). */
const PREFER = 24, SWAY = 12;
/** What a tangle costs (px of moving instead): a rope crossing another, or running under a tag. */
const TANGLE = 160;
/** What covering islands costs (px of moving instead), per tag's worth of island hidden. */
const COVER = 260;
/** What a rope costs for each island of another world it runs across (it would seem tied there). */
const ACROSS = 60;

/** An island's box on screen, and the tag of the world it belongs to (null: scenery). */
export interface Isle { box: Rect; owner: HTMLElement | null }

const boxOf = (t: Tag, x: number, y: number): Rect => ({ l: x - t.hw, t: y - t.h, r: x + t.hw, b: y });
const meets = (a: Rect, o: Rect) => a.l < o.r + GAP && a.r > o.l - GAP && a.t < o.b + GAP && a.b > o.t - GAP;
const overlap = (a: Rect, o: Rect) => Math.max(0, Math.min(a.r, o.r) - Math.max(a.l, o.l)) * Math.max(0, Math.min(a.b, o.b) - Math.max(a.t, o.t));

/** A rope's run on screen, from a tag's middle to where it's tied. */
interface Run { x0: number; y0: number; x1: number; y1: number }
/** Whether two runs cross. */
function crosses(a: Run, b: Run): boolean {
  const side = (px: number, py: number, r: Run) => Math.sign((r.x1 - r.x0) * (py - r.y0) - (r.y1 - r.y0) * (px - r.x0));
  return side(a.x0, a.y0, b) !== side(a.x1, a.y1, b) && side(b.x0, b.y0, a) !== side(b.x1, b.y1, a);
}
/** Whether a run passes under a box (where another tag would hide it, and seem tied to that tag). */
function under(r: Run, o: Rect): boolean {
  const inside = (x: number, y: number) => x > o.l && x < o.r && y > o.t && y < o.b;
  if (inside(r.x1, r.y1)) return true;
  const edges: Run[] = [{ x0: o.l, y0: o.t, x1: o.r, y1: o.t }, { x0: o.r, y0: o.t, x1: o.r, y1: o.b }, { x0: o.r, y0: o.b, x1: o.l, y1: o.b }, { x0: o.l, y0: o.b, x1: o.l, y1: o.t }];
  return edges.some((e) => crosses(r, e));
}

/** A spot a tag could take: its bottom-centre, how far that is from where it wants to be, and how much island it hides. */
interface Spot { x: number; y: number; d: number; cover: number }

/**
 * The spots near where a tag wants its bottom-centre (x0, y0), nearest first: on screen and clear of
 * everything in `hard` (the HUD, the tags already placed), each with how much of the `soft` boxes
 * (the islands) it would hide. Searched a few steps deep: from a spot in the way of something, the
 * tag tries just past each side of it (above, below, left, right), and from a spot over islands, just
 * past each side of the island it hides most, and so on.
 */
function spots(t: Tag, x0: number, y0: number, hard: Rect[], soft: Rect[], W: number, H: number): Spot[] {
  const cx = (x: number) => Math.min(Math.max(x, t.hw + GAP), W - t.hw - GAP);
  const cy = (y: number) => Math.min(Math.max(y, t.h + GAP), H - GAP);
  const start = { x: cx(x0), y: cy(y0) };
  const area = 2 * t.hw * t.h;
  const found: Spot[] = [];
  let frontier = [start];
  const seen = new Set<string>();
  const around = (o: Rect, p: { x: number; y: number }) => [
    { x: p.x, y: cy(o.b + GAP + t.h) }, { x: p.x, y: cy(o.t - GAP) }, { x: cx(o.l - GAP - t.hw), y: p.y }, { x: cx(o.r + GAP + t.hw), y: p.y },
  ];
  for (let depth = 0; depth < 4 && frontier.length; depth++) {
    const next: { x: number; y: number }[] = [];
    for (const p of frontier) {
      const key = `${Math.round(p.x)},${Math.round(p.y)}`;
      if (seen.has(key) || seen.size > 200) continue;
      seen.add(key);
      const box = boxOf(t, p.x, p.y);
      const inWay = hard.filter((o) => meets(box, o));
      if (inWay.length) {
        for (const o of inWay) next.push(...around(o, p));
        continue;
      }
      let cover = 0, most: Rect | null = null, mostA = 0;
      for (const o of soft) {
        const a = overlap(box, o);
        cover += a;
        if (a > mostA) {
          mostA = a;
          most = o;
        }
      }
      found.push({ ...p, d: Math.hypot(p.x - x0, p.y - y0), cover: Math.min(cover / area, 2) });
      if (most && depth < 3) next.push(...around(most, p));
    }
    frontier = next;
  }
  // Nowhere free at all (a tiny window): stay put, on screen.
  if (!found.length) found.push({ ...start, d: Math.hypot(start.x - x0, start.y - y0) + 1e4, cover: 0 });
  return found.sort((a, b) => a.d - b.d);
}

/**
 * The galaxy's felt tags (the world names, the mystery's "???"): each hangs over what it names, tied
 * to it by a rope, so it never floats in the sky on its own. At any window size a tag stays whole on
 * screen and clear of the HUD (the beam, the sign, the button perch, the lanterns, the hint) and of
 * the other tags, and keeps off the islands where it can: it takes the spot nearest its place just
 * above where its rope is tied (or below its thing, when that's better), weighing how far it moved,
 * how much island it hides, and whether its rope would cross another rope or run under another tag.
 * The rope stretches to stay tied. A tag whose thing is off screen or behind the HUD is put away.
 */
export class GalaxyTags {
  private tags: Tag[] = [];
  /** What the tags were last laid out for (the window, where their ropes are tied on screen, when):
   * while nothing has moved a pixel, they stay as they are. */
  private laidFor: { W: number; H: number; ties: { x: number; y: number }[]; at: number } | null = null;

  /** `keepOut`: the HUD pieces to keep clear of (measured every frame, so a perch that moves is fine). */
  constructor(private layer: HTMLElement, private keepOut: () => Element[]) {
    addEventListener("resize", () => this.measure());
    void document.fonts?.ready.then(() => this.measure());
  }

  add(el: HTMLElement, tie: TagTie): void {
    const rope = document.createElement("i");
    rope.className = "tie";
    rope.setAttribute("aria-hidden", "true");
    this.layer.prepend(rope); // under every tag
    this.layer.appendChild(el);
    this.tags.push({ el, rope, tie, hw: 0, h: 0, x: 0, y: 0, low: false });
    this.measure();
  }

  measure(): void {
    this.laidFor = null;
    for (const t of this.tags) {
      t.hw = t.el.offsetWidth / 2;
      t.h = t.el.offsetHeight;
    }
  }

  /** A tag's size on screen (CSS px). */
  size(el: HTMLElement): { w: number; h: number } {
    const t = this.tags.find((x) => x.el === el);
    return { w: (t?.hw ?? 0) * 2, h: t?.h ?? 0 };
  }

  /** Lay the tags out for this frame, keeping off `isles` (the islands' boxes on screen) where they can. */
  place(project: Project, isles: () => Isle[]): void {
    const W = innerWidth, H = innerHeight, now = performance.now();
    const wants = this.tags.map((t) => ({ t, up: project(t.tie(false)), down: project(t.tie(true)) }));
    const was = this.laidFor;
    if (was && was.W === W && was.H === H && now - was.at < 500 && wants.every(({ up }, i) => Math.abs(up.x - was.ties[i]!.x) < 1 && Math.abs(up.y - was.ties[i]!.y) < 1)) return;
    this.laidFor = { W, H, ties: wants.map(({ up }) => ({ x: up.x, y: up.y })), at: now };
    const hud: Rect[] = this.keepOut().map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ l: r.left, t: r.top, r: r.right, b: r.bottom }));
    // A rope is only tied where it can be seen: on screen, out in the open sky (OPEN px clear of the
    // edges and the HUD, so its thing is more than a sliver peeping out).
    const open = (p: { x: number; y: number; behind: boolean }) => !p.behind && p.x > OPEN && p.x < W - OPEN && p.y > OPEN && p.y < H - OPEN
      && !hud.some((b) => p.x > b.l - OPEN && p.x < b.r + OPEN && p.y > b.t - OPEN && p.y < b.b + OPEN);
    const islands = isles(), isleBoxes = islands.map((i) => i.box);
    const taken: Rect[] = [...hud], tags: Rect[] = [], runs: Run[] = [];
    const live: { t: Tag; tie: { x: number; y: number; behind: boolean } }[] = [];
    // Top of the screen first; each placed tag is then in the way of the rest.
    for (const { t, up, down } of [...wants].sort((p, q) => p.up.y - q.up.y)) {
      // Something off screen or behind the HUD (another world, from close up) loses its tag rather
      // than pinning it to the edge on a rope to nowhere.
      const sides = [false, true].filter((low) => open(low ? down : up));
      if (!sides.length) {
        this.hide(t);
        continue;
      }
      // Every spot on both sides, scored: how far it moved, a preference for above (PREFER), a cost
      // for changing sides (SWAY, so a tag doesn't flicker as things sway), the island it hides
      // (COVER), a cost for each island of another world the rope runs across (ACROSS), and a big
      // one for a rope that would cross another rope or run under another tag (or a tag sat on
      // another's rope).
      const others = islands.filter((i) => i.owner !== t.el).map((i) => i.box);
      let best: { x: number; y: number; low: boolean; cost: number } | null = null;
      for (const low of sides) {
        const tie = low ? down : up;
        const y0 = low ? tie.y + TAG_LIFT + t.h : tie.y - TAG_LIFT;
        for (const s of spots(t, tie.x, y0, taken, isleBoxes, W, H)) {
          let cost = s.d + (low ? PREFER : 0) + (low !== t.low ? SWAY : 0);
          if (best && cost >= best.cost) break; // (the rest are further still)
          cost += s.cover * COVER;
          if (best && cost >= best.cost) continue;
          const run = { x0: s.x, y0: s.y - t.h / 2, x1: tie.x, y1: tie.y }, box = boxOf(t, s.x, s.y);
          const tangles = runs.filter((r) => crosses(run, r) || under(r, box)).length + tags.filter((o) => under(run, o)).length;
          cost += tangles * TANGLE;
          if (best && cost >= best.cost) continue;
          cost += others.filter((o) => under(run, o)).length * ACROSS;
          if (!best || cost < best.cost) best = { x: s.x, y: s.y, low, cost };
        }
      }
      t.x = best!.x;
      t.y = best!.y;
      t.low = best!.low;
      const tie = t.low ? down : up;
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
