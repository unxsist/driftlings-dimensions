import { Vector3 } from "three/webgpu";
import { BASE_Y, type Generated, type LevelSpec } from "@driftlings/levels3";
import { worldDefOf } from "../path/levelWorld";
import type { WorldDef } from "../world/worldDefs";
import { looseGenerate } from "./loose";

/**
 * The island layer: the terrain grows again (in a worker) about 400 ms after an edit to the paths,
 * points, meadows or brooks has settled, and the island is re-dressed around it. A newer edit
 * stops a bake still running (its worker is let go). Scenery-only edits (how much scenery,
 * lantern posts) re-dress without baking; props and weather never touch the island.
 *
 * Each regrown island gets a fresh terrain (the dressing bakes its own from the new bytes), so an
 * island that grew or shrank never keeps stale chunks.
 */
export type GrowState = "idle" | "waiting" | "growing";

/** What of a level shapes its terrain. */
export function terrainKey(spec: LevelSpec): string {
  return JSON.stringify([
    Object.entries(spec.nodes).map(([k, n]) => [k, n.at, n.h, !!n.void, !!n.entrance, !!n.exit]),
    spec.edges.map((e) => [e.from, e.to, e.kind ?? "walk", e.via ?? [], e.width, e.margin, !!e.cave, !!e.deck]),
    spec.lands ?? [], spec.brooks ?? [],
  ]);
}
/** What of a level shapes its dressing (on top of the terrain). */
export function dressKey(spec: LevelSpec): string {
  return JSON.stringify([spec.id, spec.world, spec.decor ?? {}, Object.entries(spec.nodes).map(([k, n]) => [k, !!n.lantern]), (spec.skills.lantern ?? 0) > 0]);
}

export interface Grown {
  spec: LevelSpec;
  gen: Generated;
  def: WorldDef;
  bytes: Uint8Array;
}

export class IslandGrower {
  /** The island on show (its spec, generated maps, look and baked terrain). */
  current: Grown | null = null;
  state: GrowState = "idle";
  onState: (s: GrowState) => void = () => {};
  /** The island has been rebuilt (re-dress it with this). */
  onGrown: (g: Grown, terrainChanged: boolean) => Promise<void> = async () => {};
  private worker: Worker | null = null;
  private gen = 0;
  private timer = 0;
  private want: LevelSpec | null = null;
  private keys = { terrain: "", dress: "" };
  private waiters: (() => void)[] = [];
  private busy = false;
  /** What the grow in progress is doing: a bake can be stopped, a re-dress is let finish. */
  private phase: "bake" | "dress" | null = null;

  /** The ground's height at (x, z) on the island as last grown. */
  groundAt = (x: number, z: number): number => {
    const t = this.current?.gen.terrain;
    if (!t) return BASE_Y;
    const h = t.heightAt(x, z);
    return Number.isNaN(h) ? BASE_Y - 3 : h;
  };
  /** On the island (not over the sky)? */
  onIsland(x: number, z: number): boolean {
    const t = this.current?.gen.terrain;
    return !!t && !Number.isNaN(t.heightAt(x, z)) && x >= 0 && z >= 0 && x < t.size[0] && z < t.size[2];
  }

  /** Grow the island for this level now (the first one, or a level just opened). */
  async growNow(spec: LevelSpec): Promise<Grown> {
    window.clearTimeout(this.timer);
    this.want = null;
    return this.grow(structuredClone(spec), true);
  }

  /** The level changed: grow again once edits settle (if anything that shapes the island changed). */
  request(spec: LevelSpec, delay = 400) {
    const tk = terrainKey(spec), dk = dressKey(spec);
    if (tk === this.keys.terrain && dk === this.keys.dress && !this.busy) {
      this.want = null;
      window.clearTimeout(this.timer);
      if (this.state === "waiting") this.setState("idle");
      return;
    }
    this.want = structuredClone(spec);
    this.setState(this.busy ? "growing" : "waiting");
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.kick(), delay);
  }

  /** Whatever is pending, grow it now and wait for the island to be current (before a test). */
  async flush(): Promise<void> {
    window.clearTimeout(this.timer);
    if (this.want) void this.kick();
    if (!this.busy && !this.want) return;
    // (A safety net: a bake that never answers doesn't hold a test up for ever.)
    await Promise.race([new Promise<void>((res) => this.waiters.push(res)), new Promise<void>((res) => setTimeout(res, 20000))]);
  }

  get pending() {
    return this.busy || !!this.want;
  }

  private kick() {
    const spec = this.want;
    if (!spec || this.phase === "dress") return;
    this.want = null;
    void this.grow(spec, false).catch((e) => {
      console.error("[create] the island didn't grow:", e);
      // Never leave anyone waiting on an island that won't come.
      this.busy = false;
      this.phase = null;
      this.setState("idle");
      for (const w of this.waiters.splice(0)) w();
    });
  }

  private setState(s: GrowState) {
    if (s === this.state) return;
    this.state = s;
    this.onState(s);
  }

  private async grow(spec: LevelSpec, first: boolean): Promise<Grown> {
    const g = ++this.gen;
    this.busy = true;
    this.setState("growing");
    const tk = terrainKey(spec), dk = dressKey(spec);
    const terrainChanged = first || tk !== this.keys.terrain || !this.current;
    let bytes = this.current?.bytes;
    this.phase = "bake";
    if (terrainChanged) {
      // A bake still running is for an older edit: let it go.
      this.worker?.terminate();
      const w = (this.worker = new Worker(new URL("../terrain/editBakeWorker.ts", import.meta.url), { type: "module" }));
      bytes = await new Promise<Uint8Array>((resolve, reject) => {
        w.onmessage = (ev: MessageEvent<{ gen: number; bytes: Uint8Array; ms: number }>) => {
          console.log(`[create] island baked in ${Math.round(ev.data.ms)} ms`);
          resolve(ev.data.bytes);
        };
        w.onerror = (e) => reject(new Error(e.message));
        w.postMessage({ gen: g, spec });
      }).finally(() => {
        if (this.worker === w) {
          w.terminate();
          this.worker = null;
        }
      });
    }
    // A newer edit came in meanwhile: that one wins (it's already asked for).
    if (g !== this.gen) return this.current!;
    const gen = looseGenerate(spec);
    this.phase = "dress";
    const def = worldDefOf(gen, Promise.resolve(bytes!));
    // The editor shows placed props live (create/props.ts), not merged into the dressing.
    delete def.props;
    const grown: Grown = { spec, gen, def, bytes: bytes! };
    try {
      await this.onGrown(grown, terrainChanged);
    } finally {
      this.phase = null;
    }
    this.current = grown;
    this.keys = { terrain: tk, dress: dk };
    this.busy = false;
    if (this.want) {
      this.setState("waiting");
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => this.kick(), 60);
    } else {
      this.setState("idle");
      for (const w of this.waiters.splice(0)) w();
    }
    return grown;
  }

  /** Footpaths to mow through the grass (as the play page does). */
  trails(): Vector3[][] {
    const c = this.current?.gen.compiled;
    if (!c) return [];
    return c.edges.filter((e) => (e.kind === "walk" || e.kind === "tunnel" || e.kind === "blast") && !e.cave).map((e) => e.pts.map((p) => new Vector3(p[0], p[1], p[2])));
  }
}
