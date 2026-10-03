import { BASE_Y, type TerrainGen } from "@driftlings/levels3";
import type { Editor } from "../editor";
import { edgePoints } from "../geometry";
import { KIND } from "../kinds";
import { t } from "../../i18n";

/**
 * The overview: the island from above (its heights shaded like a felt map, as the old level-graph
 * page drew them), the paths and points over it, and a cone for where the camera looks. Tap or
 * drag on it to fly there.
 */
export class Minimap {
  readonly el: HTMLDivElement;
  private cv: HTMLCanvasElement;
  private heights: HTMLCanvasElement | null = null;
  private view = { s: 1, ox: 0, oz: 0 };
  private lastCam = "";
  private dirty = true;

  constructor(parent: HTMLElement, private ed: Editor) {
    this.el = document.createElement("div");
    this.el.className = "ce-mini sp-sign";
    this.el.innerHTML = `<canvas aria-label="${t("create.mapLabel")}"></canvas>`;
    parent.append(this.el);
    this.cv = this.el.querySelector("canvas")!;
    let down = false;
    const fly = (e: PointerEvent) => {
      const r = this.cv.getBoundingClientRect();
      const x = (e.clientX - r.left) / this.view.s + this.view.ox, z = (e.clientY - r.top) / this.view.s + this.view.oz;
      this.ed.flyTo([x, this.ed.groundAt(x, z), z]);
    };
    this.cv.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      down = true;
      this.cv.setPointerCapture(e.pointerId);
      fly(e);
    });
    this.cv.addEventListener("pointermove", (e) => down && fly(e));
    this.cv.addEventListener("pointerup", () => (down = false));
  }

  /** The island regrew: shade its heights again. */
  regrow() {
    const t = this.ed.island.current?.gen.terrain;
    this.heights = t ? shade(t) : null;
    this.dirty = true;
  }

  /** The level changed: redraw (next frame). */
  touch() {
    this.dirty = true;
  }

  frame() {
    const rig = this.ed.world.rig;
    const cam = `${rig.yaw.toFixed(3)}|${rig.target.x.toFixed(2)}|${rig.target.z.toFixed(2)}|${rig.zoom.toFixed(3)}`;
    if (!this.dirty && cam === this.lastCam) return;
    this.lastCam = cam;
    this.dirty = false;
    this.draw();
  }

  private draw() {
    const cv = this.cv, r = cv.getBoundingClientRect();
    if (!r.width) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (cv.width !== Math.round(r.width * dpr)) {
      cv.width = Math.round(r.width * dpr);
      cv.height = Math.round(r.height * dpr);
    }
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, r.width, r.height);
    const t = this.ed.island.current?.gen.terrain;
    const W = t?.size[0] ?? 50, D = t?.size[2] ?? 40;
    const s = Math.min(r.width / W, r.height / D) * 0.96;
    this.view = { s, ox: W / 2 - r.width / 2 / s, oz: D / 2 - r.height / 2 / s };
    const toS = (x: number, z: number): [number, number] => [(x - this.view.ox) * s, (z - this.view.oz) * s];
    if (this.heights && t) {
      ctx.imageSmoothingEnabled = true;
      const [x0, y0] = toS(0, 0);
      ctx.drawImage(this.heights, x0, y0, t.nx * 0.25 * s, t.nz * 0.25 * s);
    }
    const spec = this.ed.spec;
    ctx.lineCap = ctx.lineJoin = "round";
    for (const e of spec.edges) {
      const pts = edgePoints(spec, e);
      if (pts.length < 2) continue;
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(...toS(p[0], p[2])) : ctx.moveTo(...toS(p[0], p[2]))));
      ctx.strokeStyle = "rgba(255,246,225,0.95)";
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.strokeStyle = (e.kind ?? "walk") === "walk" ? "#8a5428" : KIND[e.kind!].color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    for (const [, n] of Object.entries(spec.nodes)) {
      const [x, y] = toS(n.at[0], n.at[1]);
      ctx.beginPath();
      ctx.arc(x, y, n.entrance || n.exit ? 4.5 : 2.6, 0, Math.PI * 2);
      ctx.fillStyle = n.entrance ? "#a57cf2" : n.exit ? "#ffbf2a" : n.void ? "#ff8cc0" : "#fff6e3";
      ctx.fill();
      ctx.strokeStyle = "#4a2818";
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }
    // The camera: where it looks, and which way.
    const rig = this.ed.world.rig;
    const [cx, cy] = toS(rig.target.x, rig.target.z);
    const yaw = rig.yaw;
    const dx = -Math.sin(yaw), dz = -Math.cos(yaw);
    const reach = (12 + (1 - rig.zoom) * 40) * s;
    const spread = 0.42;
    ctx.beginPath();
    ctx.moveTo(cx - dx * reach * 0.35, cy - dz * reach * 0.35);
    const a = Math.atan2(dz, dx);
    ctx.arc(cx - dx * reach * 0.35, cy - dz * reach * 0.35, reach, a - spread, a + spread);
    ctx.closePath();
    ctx.fillStyle = "rgba(255,210,122,0.28)";
    ctx.fill();
    ctx.strokeStyle = "rgba(255,190,80,0.9)";
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = "#ffbf2a";
    ctx.fill();
  }
}

const clampB = (v: number) => Math.max(0, Math.min(255, Math.round(v)));

/** The island's heights as a little picture: tiers in deepening greens, cliffs in earth. */
function shade(t: TerrainGen): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = t.nx;
  c.height = t.nz;
  const cx = c.getContext("2d")!, img = cx.createImageData(t.nx, t.nz);
  for (let z = 0; z < t.nz; z++) for (let x = 0; x < t.nx; x++) {
    const k = z * t.nx + x, h = t.h[k]!, o = k * 4;
    if (Number.isNaN(h)) {
      img.data.set([0, 0, 0, 0], o);
      continue;
    }
    const tier = (h - BASE_Y) / 10;
    const hx = t.h[k + 1] ?? h, hz = t.h[k + t.nx] ?? h;
    const sh = Number.isNaN(hx) || Number.isNaN(hz) ? 0 : Math.max(-1, Math.min(1, (h - hx + h - hz) * 1.2));
    const cliff = Math.abs(h - (Number.isNaN(hx) ? h : hx)) > 0.9 || Math.abs(h - (Number.isNaN(hz) ? h : hz)) > 0.9;
    const base = cliff ? [168, 110, 68] : [118 - tier * 50, 184 + tier * 26, 86 - tier * 18];
    img.data.set([clampB(base[0]! + sh * 30), clampB(base[1]! + sh * 30), clampB(base[2]! + sh * 25), 255], o);
  }
  cx.putImageData(img, 0, 0);
  return c;
}
