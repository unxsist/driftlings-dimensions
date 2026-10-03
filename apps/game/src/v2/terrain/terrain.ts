import { BufferAttribute, BufferGeometry, Group, Mesh, type Material } from "three/webgpu";
import { terrainMaterial } from "./terrainMaterial";

/** One chunk's mesh data, as the terrain worker sends it. */
export interface ChunkMesh {
  ci: number;
  positions: Float32Array;
  normals: Float32Array;
  mats: Float32Array;
  indices: Uint32Array;
  shared?: Float32Array;
}

/** Chunks per render batch along each axis: a batch draws 2×2×2 chunks as one mesh. */
const BATCH = 2;
/** Under the land (the island's root, which nothing carves) a batch is 2×4×2 chunks. */
const BATCH_ROOT_Y = 4;
/** A chunk's height in world units (32 cells of ¼). */
const CHUNK_UNITS = 8;

/**
 * Terrain = chunk meshes streamed from the worker; carving remeshes only dirty chunks.
 * Each chunk keeps its own mesh for raycasting (not in the scene); what's drawn is one merged
 * mesh per batch of neighbouring chunks, rebuilt when one of its chunks changes, so the island
 * costs a few dozen draw calls rather than a hundred or more (twice: shadows too).
 */
export class Terrain {
  readonly group = new Group();
  readonly material: Material = terrainMaterial();
  private meshes = new Map<number, Mesh>();
  private batches = new Map<number, Mesh>();
  /** The field's size in chunks (to find a chunk's batch); set from the first bake. */
  private dims: [number, number, number] | null = null;
  /** The field's first cell row (below 0 where the island's root hangs), from the worker. */
  private oy = 0;
  /**
   * World y of the rock's top under the land (the level's root rim; set by the dressing): batches
   * wholly below it are bigger and cast no shadow (there's nothing under them to shade, and the
   * land above shades them).
   */
  rootTop: number;
  private worker: Worker;
  onUpdate: (chunks: Mesh[]) => void = () => {};
  /** Raw mesh data of the initial bake (for scattering grass/flowers). */
  initial: ChunkMesh[] = [];
  /**
   * Raw mesh data of the latest full bake (the first, or the last `reload`). It's shared with the
   * chunks' geometry: read it, don't change it.
   */
  latest: ChunkMesh[] = [];
  /** Called after every full bake (the first and each `reload`) with its chunk data. */
  onBaked: ((chunks: ChunkMesh[]) => void) | null = null;
  ready: Promise<void>;
  /** Who waits for the bakes asked for so far, in order (the worker answers them in order). */
  private waiting: ((chunks: ChunkMesh[]) => void)[] = [];
  /** The last batch of chunk meshes (a full bake's, when "baked" follows it). */
  private lastMeshes: ChunkMesh[] = [];

  /** Drawn as the other phase's watercolor ghost (echo levels). */
  private ghostMat: Material | null = null;
  ghost = false;

  constructor(fieldBytes: Uint8Array, otherBytes?: Uint8Array, rootTop = -Infinity) {
    this.rootTop = rootTop;
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.ready = new Promise((res) => this.waiting.push(() => res()));
    this.worker.onmessage = (ev) => {
      const msg = ev.data;
      if (msg.type === "meshes") {
        this.dims = msg.dims as [number, number, number];
        this.oy = (msg.oy as number | undefined) ?? 0;
        if (!this.initial.length) this.initial = (msg.meshes as ChunkMesh[]).map((m) => ({ ...m, positions: m.positions.slice(), normals: m.normals.slice(), mats: m.mats.slice(), indices: m.indices.slice() }));
        this.lastMeshes = msg.meshes as ChunkMesh[];
        this.apply(msg.meshes as ChunkMesh[]);
      }
      if (msg.type === "carved") console.log(`[terrain] carved ${msg.cells} cells, remeshing ${msg.chunks} chunks`);
      if (msg.type === "baked") {
        console.log(`[terrain] bake ${Math.round(msg.ms[0])} ms, mesh ${Math.round(msg.ms[1])} ms`);
        this.latest = this.lastMeshes;
        this.waiting.shift()?.(this.latest);
        this.onBaked?.(this.latest);
      }
    };
    this.worker.onerror = (e) => console.error("[terrain] worker error", e.message);
    this.worker.onmessageerror = () => console.error("[terrain] worker message error");
    this.worker.postMessage({ type: "load", bytes: fieldBytes.buffer, otherBytes: otherBytes?.buffer, rootTop }, [fieldBytes.buffer, ...(otherBytes ? [otherBytes.buffer] : [])]);
  }

  /** Show this terrain solid, or as a ghost (with the given ghost material). */
  setGhost(on: boolean, mat?: Material) {
    if (mat) this.ghostMat = mat;
    this.ghost = on;
    for (const m of this.batches.values()) {
      m.material = on && this.ghostMat ? this.ghostMat : this.material;
      m.castShadow = !on && !m.userData.root;
      m.renderOrder = on ? 4 : 0;
    }
  }

  private apply(list: ChunkMesh[]) {
    const changed: Mesh[] = [];
    const dirty = new Set<number>();
    for (const c of list) {
      const old = this.meshes.get(c.ci);
      if (old) {
        old.geometry.dispose();
        this.meshes.delete(c.ci);
      }
      dirty.add(this.batchOf(c.ci));
      if (!c.indices.length) continue;
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(c.positions, 3));
      g.setAttribute("normal", new BufferAttribute(c.normals, 3));
      g.setAttribute("matw", new BufferAttribute(c.mats, 4));
      g.setAttribute("bothPhases", new BufferAttribute(c.shared ?? new Float32Array(c.positions.length / 3), 1));
      g.setIndex(new BufferAttribute(c.indices, 1));
      g.computeBoundingSphere();
      g.computeBoundingBox();
      // For raycasts only (camera occlusion, picking the ground): the batches are what's drawn.
      const mesh = new Mesh(g, this.material);
      mesh.userData.chunk = c.ci;
      this.meshes.set(c.ci, mesh);
      changed.push(mesh);
    }
    for (const b of dirty) this.rebuildBatch(b);
    this.onUpdate(changed);
  }

  /** Which batch a chunk belongs to (chunk index = x + cx·(z + cz·y), as in @driftlings/field). */
  private batchOf(ci: number): number {
    const [cx, , cz] = this.dims ?? [1, 1, 1];
    const x = ci % cx, z = Math.floor(ci / cx) % cz, y = Math.floor(ci / (cx * cz));
    // Batch rows: under the land, tall ones (counted down from 4096); above, the usual.
    const by = this.underLand(y) ? 4096 - Math.floor(y / BATCH_ROOT_Y) : Math.floor(y / BATCH);
    return Math.floor(x / BATCH) + by * 1024 + Math.floor(z / BATCH) * 8388608;
  }

  /** Whether chunk row `y` lies wholly under the land, in the root's rock. */
  private underLand(y: number): boolean {
    return (this.oy * 0.25) + (y + 1) * CHUNK_UNITS <= this.rootTop - 1;
  }

  /** Re-merge one batch from its chunks' meshes. */
  private rebuildBatch(b: number) {
    const old = this.batches.get(b);
    if (old) {
      this.group.remove(old);
      old.geometry.dispose();
      this.batches.delete(b);
    }
    const parts = [...this.meshes.values()].filter((m) => this.batchOf(m.userData.chunk as number) === b);
    if (!parts.length) return;
    let verts = 0, idx = 0;
    for (const p of parts) {
      verts += p.geometry.getAttribute("position").count;
      idx += p.geometry.index!.count;
    }
    const g = new BufferGeometry();
    const cat = (name: string, size: number) => {
      const out = new Float32Array(verts * size);
      let o = 0;
      for (const p of parts) {
        const a = p.geometry.getAttribute(name).array as Float32Array;
        out.set(a, o);
        o += a.length;
      }
      g.setAttribute(name, new BufferAttribute(out, size));
    };
    cat("position", 3);
    cat("normal", 3);
    cat("matw", 4);
    cat("bothPhases", 1);
    const index = new Uint32Array(idx);
    let io = 0, base = 0;
    for (const p of parts) {
      const src = p.geometry.index!.array;
      for (let k = 0; k < src.length; k++) index[io++] = src[k]! + base;
      base += p.geometry.getAttribute("position").count;
    }
    g.setIndex(new BufferAttribute(index, 1));
    g.computeBoundingSphere();
    const mesh = new Mesh(g, this.ghost && this.ghostMat ? this.ghostMat : this.material);
    if (this.ghost) mesh.renderOrder = 4;
    const [cx, , cz] = this.dims ?? [1, 1, 1];
    const root = this.underLand(Math.floor((parts[0]!.userData.chunk as number) / (cx * cz)));
    mesh.userData.root = root;
    mesh.castShadow = !this.ghost && !root;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.batches.set(b, mesh);
  }

  /**
   * Reset to pristine baked terrain (restart), optionally with edits re-applied (rewind), or show
   * a freshly baked field (the editor). Resolves with the new bake's chunk data once it's drawn
   * (`onBaked` hears of it too).
   */
  reload(fieldBytes: Uint8Array, brushes?: unknown[], otherBytes?: Uint8Array, otherBrushes?: unknown[]): Promise<ChunkMesh[]> {
    const baked = new Promise<ChunkMesh[]>((res) => this.waiting.push(res));
    this.worker.postMessage({ type: "load", bytes: fieldBytes.buffer, brushes, otherBytes: otherBytes?.buffer, otherBrushes, rootTop: this.rootTop }, [fieldBytes.buffer, ...(otherBytes ? [otherBytes.buffer] : [])]);
    return baked;
  }

  /** Replay the simulation's terrain edits (identical integer brushes → identical mesh). */
  applyBrushes(brushes: unknown[], otherBrushes: unknown[] = []) {
    if (brushes.length || otherBrushes.length) this.worker.postMessage({ type: "brushes", brushes, otherBrushes });
  }

  carve(x: number, y: number, z: number, r: number) {
    console.log(`[terrain] carve request ${x.toFixed(1)},${y.toFixed(1)},${z.toFixed(1)} r${r}`);
    this.worker.postMessage({ type: "carve", x, y, z, r });
  }

  get chunks(): Mesh[] {
    return [...this.meshes.values()];
  }

  /** Stop the worker and free every mesh and the materials (the ghost one too, if set). */
  dispose() {
    this.worker.terminate();
    this.waiting = [];
    this.onBaked = null;
    this.onUpdate = () => {};
    for (const m of this.meshes.values()) m.geometry.dispose();
    for (const m of this.batches.values()) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.meshes.clear();
    this.batches.clear();
    this.material.dispose();
    this.ghostMat?.dispose();
    this.group.removeFromParent();
  }
}
