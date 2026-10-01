import { Vector2, type WebGPURenderer } from "three/webgpu";

/**
 * Developer performance stats: FPS, CPU and GPU frame time, draw calls, triangles, memory and a
 * frame-time graph, in a small panel in the corner (Settings › Graphics › Performance stats, F3,
 * or `?stats`). The numbers are also on `window.__perf` for scripts (scripts/perf.mjs).
 */
export type StatsMode = "off" | "fps" | "full";

const HISTORY = 240;
const BUDGET = 1000 / 60;

/** Rolling samples, with median and 95th percentile. */
class Series {
  private buf = new Float32Array(HISTORY);
  private n = 0;
  private i = 0;
  push(v: number) {
    this.buf[this.i] = v;
    this.i = (this.i + 1) % HISTORY;
    this.n = Math.min(this.n + 1, HISTORY);
  }
  last(): number {
    return this.n ? this.buf[(this.i + HISTORY - 1) % HISTORY]! : 0;
  }
  /** Oldest first. */
  at(k: number): number {
    return this.buf[(this.i - this.n + k + HISTORY) % HISTORY]!;
  }
  get size() {
    return this.n;
  }
  quantile(q: number): number {
    if (!this.n) return 0;
    const s = Array.from(this.buf.subarray(0, this.n)).sort((a, b) => a - b);
    return s[Math.min(this.n - 1, Math.floor(q * this.n))]!;
  }
  clear() {
    this.n = 0;
    this.i = 0;
  }
}

/** Where load time went: stage → milliseconds (filled by ui/loading.ts). */
export const loadTimes: Record<string, number> = {};

export class PerfStats {
  readonly el: HTMLDivElement;
  private text: HTMLPreElement;
  private graph: HTMLCanvasElement;
  private mode: StatsMode = "off";
  readonly cpu = new Series();
  readonly gpu = new Series();
  readonly interval = new Series();
  private start = 0;
  private lastStart = 0;
  private lastPaint = 0;
  private resolving = false;
  private pendingFrames = 0;
  private draws = 0;
  private tris = 0;
  private gpuTimed: boolean;
  private size = new Vector2();
  /** When the first frame was drawn (ms since the page started loading). */
  firstFrame = 0;

  constructor(private renderer: WebGPURenderer) {
    this.gpuTimed = (renderer.backend as unknown as { trackTimestamp?: boolean }).trackTimestamp === true;
    renderer.info.autoReset = false;
    const el = document.createElement("div");
    el.className = "perf-stats";
    el.style.cssText =
      "position:fixed;left:8px;top:50%;transform:translateY(-50%);z-index:95;pointer-events:none;font:11px/1.35 ui-monospace,Menlo,monospace;color:#f4ecff;background:rgba(24,14,40,.78);border-radius:10px;padding:7px 9px;box-shadow:0 4px 14px rgba(0,0,0,.3);min-width:150px";
    this.text = document.createElement("pre");
    this.text.style.cssText = "margin:0;white-space:pre";
    this.graph = document.createElement("canvas");
    this.graph.width = HISTORY;
    this.graph.height = 48;
    this.graph.style.cssText = "display:block;width:240px;height:48px;margin-top:5px;border-radius:5px;background:rgba(255,255,255,.06)";
    el.append(this.text, this.graph);
    el.hidden = true;
    document.body.appendChild(el);
    this.el = el;
    const w = window as unknown as { __perf: unknown; __perfStats: unknown };
    w.__perf = this.snapshot.bind(this);
    w.__perfStats = this;
  }

  setMode(m: StatsMode) {
    this.mode = m;
    this.el.hidden = m === "off";
    this.graph.hidden = m !== "full";
  }
  get shown() {
    return this.mode;
  }

  /** A frame starts (it passed the fps cap). */
  begin(now: number) {
    if (!this.firstFrame) this.firstFrame = now;
    if (this.lastStart) this.interval.push(now - this.lastStart);
    this.lastStart = now;
    this.start = now;
    this.renderer.info.reset();
  }

  /** The frame's rendering has been submitted. */
  end() {
    const now = performance.now();
    this.cpu.push(now - this.start);
    const r = this.renderer.info.render;
    this.draws = r.drawCalls;
    this.tris = r.triangles;
    // GPU time: resolving returns the total over every frame since the last resolve.
    this.pendingFrames++;
    if (this.gpuTimed && !this.resolving) {
      this.resolving = true;
      const frames = this.pendingFrames;
      this.pendingFrames = 0;
      void this.renderer.resolveTimestampsAsync("render").then((ms) => {
        this.resolving = false;
        if (typeof ms === "number" && ms > 0) this.gpu.push(ms / frames);
      }, () => (this.resolving = false));
    }
    if (this.mode !== "off" && now - this.lastPaint > 250) {
      this.lastPaint = now;
      this.paint();
    }
  }

  /** Stats for scripts: medians and 95th percentiles over the last few seconds. */
  snapshot() {
    const info = this.renderer.info;
    const fps = this.interval.size ? 1000 / this.interval.quantile(0.5) : 0;
    return {
      fps,
      cpu: { median: this.cpu.quantile(0.5), p95: this.cpu.quantile(0.95) },
      gpu: this.gpuTimed ? { median: this.gpu.quantile(0.5), p95: this.gpu.quantile(0.95) } : null,
      frame: { median: this.interval.quantile(0.5), p95: this.interval.quantile(0.95) },
      drawCalls: this.draws,
      triangles: this.tris,
      memory: { geometries: info.memory.geometries, textures: info.memory.textures },
      load: { ...loadTimes },
      firstFrame: this.firstFrame,
    };
  }

  /** Start over (after warm-up, before measuring). */
  reset() {
    this.cpu.clear();
    this.gpu.clear();
    this.interval.clear();
  }

  private paint() {
    const s = this.snapshot();
    const fmt = (v: number) => v.toFixed(1).padStart(5);
    if (this.mode === "fps") {
      this.text.textContent = `${Math.round(s.fps)} fps`;
      return;
    }
    const size = this.renderer.getDrawingBufferSize(this.size);
    const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const lines = [
      `${Math.round(s.fps)} fps   frame ${fmt(s.frame.median)} ms`,
      `cpu  ${fmt(s.cpu.median)} ms  p95 ${fmt(s.cpu.p95)}`,
      s.gpu ? `gpu  ${fmt(s.gpu.median)} ms  p95 ${fmt(s.gpu.p95)}` : "gpu  (no timestamps)",
      `draws ${s.drawCalls}   tris ${(s.triangles / 1000).toFixed(0)}k`,
      `geo ${s.memory.geometries}  tex ${s.memory.textures}`,
      `${size.x}×${size.y} @${this.renderer.getPixelRatio().toFixed(2)}x${heap ? `  heap ${(heap.usedJSHeapSize / 1048576).toFixed(0)} MB` : ""}`,
    ];
    const load = Object.entries(s.load);
    if (load.length) lines.push(`load ${load.map(([k, v]) => `${k} ${Math.round(v)}`).join(" · ")}`);
    this.text.textContent = lines.join("\n");
    this.drawGraph();
  }

  private drawGraph() {
    const g = this.graph.getContext("2d");
    if (!g) return;
    const w = this.graph.width, h = this.graph.height, max = BUDGET * 3;
    g.clearRect(0, 0, w, h);
    const y = (ms: number) => h - Math.min(1, ms / max) * h;
    g.fillStyle = "rgba(255,255,255,.18)";
    g.fillRect(0, y(BUDGET), w, 1);
    const plot = (s: Series, colour: string) => {
      g.strokeStyle = colour;
      g.beginPath();
      const off = w - s.size;
      for (let k = 0; k < s.size; k++) {
        const px = off + k, py = y(s.at(k));
        if (k) g.lineTo(px, py);
        else g.moveTo(px, py);
      }
      g.stroke();
    };
    plot(this.interval, "#ffc04a");
    plot(this.cpu, "#5ae0ff");
    if (this.gpuTimed) plot(this.gpu, "#ff6ad8");
  }
}
