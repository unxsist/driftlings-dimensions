import { Vector3, type PerspectiveCamera } from "three/webgpu";

/** A word on the map: a point's name, a link's picture, a slope warning, the height bubble. */
export interface Label {
  key: string;
  at: Vector3;
  html: string;
  cls: string;
  /** Lift on screen (px) above its point. */
  dy?: number;
  /** A label you can press (a slope chip's fix). */
  onClick?(): void;
}

/**
 * Labels pinned to points in the world, drawn as HTML over the canvas (crisp at any size, and in
 * the game's own type). The editor sets the list when the level changes; positions follow the
 * camera every frame. Elements are pooled by key, so nothing is rebuilt while the camera moves.
 */
export class Labels {
  readonly el: HTMLDivElement;
  private items: Label[] = [];
  private pool = new Map<string, { el: HTMLElement; html: string; cls: string }>();
  private v = new Vector3();

  constructor(parent: HTMLElement, private camera: PerspectiveCamera) {
    this.el = document.createElement("div");
    this.el.className = "ce-labels";
    parent.append(this.el);
  }

  set(items: Label[]) {
    this.items = items;
    const keep = new Set(items.map((i) => i.key));
    for (const [k, v] of this.pool) if (!keep.has(k)) {
      v.el.remove();
      this.pool.delete(k);
    }
    for (const it of items) {
      let p = this.pool.get(it.key);
      if (!p) {
        const el = document.createElement("div");
        this.el.append(el);
        p = { el, html: "", cls: "" };
        this.pool.set(it.key, p);
      }
      if (p.html !== it.html) p.el.innerHTML = p.html = it.html;
      const cls = `ce-label ${it.cls}${it.onClick ? " press" : ""}`;
      if (p.cls !== cls) p.el.className = p.cls = cls;
      p.el.onpointerdown = it.onClick ? (e) => e.stopPropagation() : null;
      p.el.onclick = it.onClick ? (e) => {
        e.stopPropagation();
        it.onClick!();
      } : null;
    }
    this.place();
  }

  set visible(on: boolean) {
    this.el.style.display = on ? "" : "none";
  }

  /** Follow the camera. */
  place() {
    const w = innerWidth, h = innerHeight;
    for (const it of this.items) {
      const p = this.pool.get(it.key);
      if (!p) continue;
      this.v.copy(it.at).project(this.camera);
      const on = this.v.z < 1 && Math.abs(this.v.x) < 1.2 && Math.abs(this.v.y) < 1.2;
      p.el.style.display = on ? "" : "none";
      if (!on) continue;
      const x = (this.v.x + 1) * 0.5 * w, y = (1 - this.v.y) * 0.5 * h - (it.dy ?? 0);
      p.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
}
