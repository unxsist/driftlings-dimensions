import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, Vector3, type Material } from "three/webgpu";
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
  /** The surface with its cut-outs (the builders' planks, the cutaway window). */
  readonly material: Material = terrainMaterial();
  /** The same surface never cut out, far cheaper to draw: what most batches use (`cutAround`). */
  readonly solidMaterial: Material = this.material.userData.solid as Material;
  /** Whether `cutAround` has been called (until then, every batch is drawn with the cut-outs). */
  private cutting = false;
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
  /**
   * The full loads being meshed (the first, or a `reload`), by id: their chunk meshes so far, how
   * many workers are still meshing a share of them, and who waits for them.
   */
  private loads = new Map<number, { meshes: ChunkMesh[]; parts: number; done: (chunks: ChunkMesh[]) => void }>();
  private nextLoad = 0;
  /** Workers meshing a share of the first load (gone once they're done). */
  private helpers = new Set<Worker>();

  /** Drawn as the other phase's watercolor ghost (echo levels). */
  private ghostMat: Material | null = null;
  ghost = false;

  /**
   * The baked field this terrain shows, as baked (never edited since), if the caller said which
   * (`source`): reloading it is pointless (`shows`).
   */
  private source: Uint8Array | null;
  /**
   * Edits sent to the worker (brushes, carves), and how many of them it has meshed and sent back:
   * an edit is drawn once `editsShown` reaches its number (see GroundProbe).
   */
  edits = 0;
  editsShown = 0;

  /** `source`: the bytes `fieldBytes` is a copy of (see `shows`). */
  constructor(fieldBytes: Uint8Array, otherBytes?: Uint8Array, rootTop = -Infinity, source?: Uint8Array) {
    this.rootTop = rootTop;
    this.source = otherBytes ? null : (source ?? null);
    this.worker = this.spawn();
    // A hidden stand-in drawn with each material: the first frame's warm-up (gfx/warmUp.ts)
    // shows them, so both shaders compile behind the loading screen, whichever batches use which.
    for (const mat of [this.material, this.solidMaterial]) this.group.add(standIn(mat));
    // The first meshing is shared out to a few helper workers too (the island's thousand chunks
    // were half a second on one); the terrain's own worker keeps the field for carving after.
    const count = Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 4) - 3));
    const id = this.nextLoad++;
    this.ready = new Promise((res) => this.loads.set(id, { meshes: [], parts: count, done: () => res() }));
    for (let index = 1; index < count; index++) {
      const own = fieldBytes.slice(), theirs = otherBytes?.slice();
      const helper = this.spawn();
      this.helpers.add(helper);
      helper.postMessage({ type: "meshShare", load: id, share: { index, count }, bytes: own.buffer, otherBytes: theirs?.buffer, rootTop }, [own.buffer, ...(theirs ? [theirs.buffer] : [])]);
    }
    this.worker.postMessage({ type: "load", load: id, share: { index: 0, count }, bytes: fieldBytes.buffer, otherBytes: otherBytes?.buffer, rootTop }, [fieldBytes.buffer, ...(otherBytes ? [otherBytes.buffer] : [])]);
  }

  /** A terrain worker, its answers heard. */
  private spawn(): Worker {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (ev) => this.hear(ev.data, w);
    w.onerror = (e) => console.error("[terrain] worker error", e.message);
    w.onmessageerror = () => console.error("[terrain] worker message error");
    return w;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private hear(msg: any, from: Worker) {
    if (msg.type === "meshes") {
      this.dims = msg.dims as [number, number, number];
      this.oy = (msg.oy as number | undefined) ?? 0;
      // A full load's share waits for the rest (each batch is built once, from all its chunks);
      // edits show straight away.
      const load = msg.load !== undefined ? this.loads.get(msg.load as number) : undefined;
      if (load) load.meshes.push(...(msg.meshes as ChunkMesh[]));
      else {
        this.apply(msg.meshes as ChunkMesh[]);
        // An edit's chunks (each edit sends back exactly one batch, in order).
        if (msg.load === undefined) this.editsShown++;
      }
    }
    if (msg.type === "carved") console.log(`[terrain] carved ${msg.cells} cells, remeshing ${msg.chunks} chunks`);
    if (msg.type === "baked" || msg.type === "shareDone") {
      if (msg.type === "baked") console.log(`[terrain] bake ${Math.round(msg.ms[0])} ms, mesh ${Math.round(msg.ms[1])} ms`);
      else {
        from.terminate();
        this.helpers.delete(from);
      }
      const load = this.loads.get(msg.load as number);
      if (load && --load.parts === 0) {
        this.loads.delete(msg.load as number);
        // In chunk order, as one worker would have sent them (the grass and flowers are scattered
        // over them in this order).
        load.meshes.sort((a, b) => a.ci - b.ci);
        this.apply(load.meshes);
        if (!this.initial.length) this.initial = load.meshes.map((m) => ({ ...m, positions: m.positions.slice(), normals: m.normals.slice(), mats: m.mats.slice(), indices: m.indices.slice() }));
        this.latest = load.meshes;
        load.done(this.latest);
        this.onBaked?.(this.latest);
      }
    }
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

  /**
   * Each frame, before drawing: the batches the cutaway window can reach (gfx/cutaway.ts: the
   * tube of `radius` from the camera toward the focus, above the focus) and those with a plank
   * in them draw with the cut-outs; every other batch with the solid twin. Same picture.
   */
  cutAround(camera: Vector3, focus: Vector3, radius: number, on: boolean) {
    this.cutting = true;
    if (this.ghost) return;
    for (const m of this.batches.values()) {
      const box = m.geometry.boundingBox!;
      const cut = m.userData.wood === true || (on && box.max.y > focus.y + 0.1 && tubeReaches(box, camera, focus, radius + 0.25));
      m.material = cut ? this.material : this.solidMaterial;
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
    g.computeBoundingBox();
    const mesh = new Mesh(g, this.ghost && this.ghostMat ? this.ghostMat : this.material);
    // A builder's plank (wood in the field) is cut out of the mesh: such a batch always needs the cut.
    const mats = g.getAttribute("matw").array as Float32Array;
    let wood = false;
    for (let k = 2; k < mats.length && !wood; k += 4) wood = mats[k]! > 0.35;
    mesh.userData.wood = wood;
    if (this.ghost) mesh.renderOrder = 4;
    else if (this.cutting && !wood) mesh.material = this.solidMaterial;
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
    this.source = null;
    const id = this.nextLoad++;
    const baked = new Promise<ChunkMesh[]>((res) => this.loads.set(id, { meshes: [], parts: 1, done: res }));
    this.worker.postMessage({ type: "load", load: id, bytes: fieldBytes.buffer, brushes, otherBytes: otherBytes?.buffer, otherBrushes, rootTop: this.rootTop }, [fieldBytes.buffer, ...(otherBytes ? [otherBytes.buffer] : [])]);
    return baked;
  }

  /** Replay the simulation's terrain edits (identical integer brushes → identical mesh). */
  applyBrushes(brushes: unknown[], otherBrushes: unknown[] = []) {
    if (!brushes.length && !otherBrushes.length) return;
    this.source = null;
    this.edits++;
    this.worker.postMessage({ type: "brushes", brushes, otherBrushes });
  }

  /**
   * Whether this terrain shows exactly the field baked into `bytes` (the very array it was made
   * from, never edited since): then putting it back as baked (a level's first start, a restart
   * before anything was dug) needs no reload, which would mesh the whole island again.
   */
  shows(bytes: Uint8Array): boolean {
    return this.source === bytes;
  }

  carve(x: number, y: number, z: number, r: number) {
    this.source = null;
    console.log(`[terrain] carve request ${x.toFixed(1)},${y.toFixed(1)},${z.toFixed(1)} r${r}`);
    this.edits++;
    this.worker.postMessage({ type: "carve", x, y, z, r });
  }

  get chunks(): Mesh[] {
    return [...this.meshes.values()];
  }

  /** Stop the worker and free every mesh and the materials (the ghost one too, if set). */
  dispose() {
    this.worker.terminate();
    for (const w of this.helpers) w.terminate();
    this.loads.clear();
    this.onBaked = null;
    this.onUpdate = () => {};
    for (const m of this.meshes.values()) m.geometry.dispose();
    for (const m of this.batches.values()) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.meshes.clear();
    this.batches.clear();
    for (const c of [...this.group.children]) (c as Mesh).geometry?.dispose();
    this.material.dispose();
    this.solidMaterial.dispose();
    this.ghostMat?.dispose();
    this.group.removeFromParent();
  }
}

/** A hidden, empty mesh drawn with `mat` (one degenerate triangle): for the warm-up only. */
function standIn(mat: Material): Mesh {
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(new Float32Array(9), 3));
  g.setAttribute("normal", new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  g.setAttribute("matw", new BufferAttribute(new Float32Array(12), 4));
  g.setAttribute("bothPhases", new BufferAttribute(new Float32Array(3), 1));
  g.setIndex([0, 1, 2]);
  const m = new Mesh(g, mat);
  m.name = "terrain-warm";
  m.visible = false;
  m.castShadow = m.receiveShadow = true;
  m.raycast = () => {};
  return m;
}

const near = new Vector3();
/** Whether the tube of `r` round the segment from `a` toward `b` (to 0.93 of the way) reaches the box. */
function tubeReaches(box: Box3, a: Vector3, b: Vector3, r: number): boolean {
  // The distance from a point on the segment to the box is convex along it: a ternary search.
  const at = (t: number) => box.distanceToPoint(near.lerpVectors(a, b, t));
  let lo = 0, hi = 0.93;
  for (let k = 0; k < 24; k++) {
    const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
    if (at(m1) <= at(m2)) hi = m2;
    else lo = m1;
  }
  return at((lo + hi) / 2) < r;
}
