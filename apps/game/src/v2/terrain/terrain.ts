import { BufferAttribute, BufferGeometry, Group, Mesh, type Material } from "three/webgpu";
import { terrainMaterial } from "./terrainMaterial";

interface ChunkMesh {
  ci: number;
  positions: Float32Array;
  normals: Float32Array;
  mats: Float32Array;
  indices: Uint32Array;
  shared?: Float32Array;
}

/** Terrain = chunk meshes streamed from the worker; carving remeshes only dirty chunks. */
export class Terrain {
  readonly group = new Group();
  readonly material: Material = terrainMaterial();
  private meshes = new Map<number, Mesh>();
  private worker: Worker;
  onUpdate: (chunks: Mesh[]) => void = () => {};
  /** Raw mesh data of the initial bake (for scattering grass/flowers). */
  initial: ChunkMesh[] = [];
  ready: Promise<void>;

  /** Drawn as the other phase's watercolor ghost (echo levels). */
  private ghostMat: Material | null = null;
  ghost = false;

  constructor(fieldBytes: Uint8Array, otherBytes?: Uint8Array) {
    this.worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    this.ready = new Promise((res) => {
      this.worker.onmessage = (ev) => {
        const msg = ev.data;
        if (msg.type === "meshes") {
          if (!this.initial.length) this.initial = (msg.meshes as ChunkMesh[]).map((m) => ({ ...m, positions: m.positions.slice(), normals: m.normals.slice(), mats: m.mats.slice(), indices: m.indices.slice() }));
          this.apply(msg.meshes as ChunkMesh[]);
        }
        if (msg.type === "carved") console.log(`[terrain] carved ${msg.cells} cells, remeshing ${msg.chunks} chunks`);
        if (msg.type === "baked") {
          console.log(`[terrain] bake ${Math.round(msg.ms[0])} ms, mesh ${Math.round(msg.ms[1])} ms`);
          res();
        }
      };
    });
    this.worker.onerror = (e) => console.error("[terrain] worker error", e.message);
    this.worker.onmessageerror = () => console.error("[terrain] worker message error");
    this.worker.postMessage({ type: "load", bytes: fieldBytes.buffer, otherBytes: otherBytes?.buffer }, [fieldBytes.buffer, ...(otherBytes ? [otherBytes.buffer] : [])]);
  }

  /** Show this terrain solid, or as a ghost (with the given ghost material). */
  setGhost(on: boolean, mat?: Material) {
    if (mat) this.ghostMat = mat;
    this.ghost = on;
    for (const m of this.meshes.values()) {
      m.material = on && this.ghostMat ? this.ghostMat : this.material;
      m.castShadow = !on;
      m.renderOrder = on ? 4 : 0;
    }
  }

  private apply(list: ChunkMesh[]) {
    const changed: Mesh[] = [];
    for (const c of list) {
      const old = this.meshes.get(c.ci);
      if (old) {
        this.group.remove(old);
        old.geometry.dispose();
        this.meshes.delete(c.ci);
      }
      if (!c.indices.length) continue;
      const g = new BufferGeometry();
      g.setAttribute("position", new BufferAttribute(c.positions, 3));
      g.setAttribute("normal", new BufferAttribute(c.normals, 3));
      g.setAttribute("matw", new BufferAttribute(c.mats, 4));
      g.setAttribute("bothPhases", new BufferAttribute(c.shared ?? new Float32Array(c.positions.length / 3), 1));
      g.setIndex(new BufferAttribute(c.indices, 1));
      g.computeBoundingSphere();
      g.computeBoundingBox();
      const mesh = new Mesh(g, this.ghost && this.ghostMat ? this.ghostMat : this.material);
      if (this.ghost) mesh.renderOrder = 4;
      mesh.castShadow = !this.ghost;
      mesh.receiveShadow = true;
      mesh.userData.chunk = c.ci;
      this.group.add(mesh);
      this.meshes.set(c.ci, mesh);
      changed.push(mesh);
    }
    this.onUpdate(changed);
  }

  /** Reset to pristine baked terrain (restart), optionally with edits re-applied (rewind). */
  reload(fieldBytes: Uint8Array, brushes?: unknown[], otherBytes?: Uint8Array, otherBrushes?: unknown[]) {
    this.worker.postMessage({ type: "load", bytes: fieldBytes.buffer, brushes, otherBytes: otherBytes?.buffer, otherBrushes }, [fieldBytes.buffer, ...(otherBytes ? [otherBytes.buffer] : [])]);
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
}
