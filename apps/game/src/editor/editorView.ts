import {
  BoxGeometry, BufferGeometry, Color, ConeGeometry, DirectionalLight, EdgesGeometry, Float32BufferAttribute, Fog, Group,
  HemisphereLight, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, PlaneGeometry, Raycaster, Scene, SphereGeometry,
  Vector2, Vector3, type Material, type Object3D,
} from "three";
import { DIR_VEC, Mat, Simulation, type Pos } from "@lr/sim";
import { CameraRig, snapAzimuth } from "../render/camera";
import { Entities } from "../render/entities";
import { Foliage, windUniforms } from "../render/foliage";
import { makePartGeometries } from "../render/lemmingParts";
import { TIMES, palette, type Lighting, type Palette } from "../render/palette";
import { Sky } from "../render/sky";
import type { PostLook, View } from "../render/stage";
import { Terrain } from "../render/terrain";
import { VoxelGrid } from "@lr/sim";
import { dirty, entityAt, level, savedCam, setSavedCam } from "./store";

export interface RayHit {
  /** The solid voxel (or entity cell) the ray hit. */
  cell: Pos;
  /** Outward face normal of the hit. */
  normal: Pos;
  entity: boolean;
}

const INK = "#3b3350";

/**
 * The editor's 3D view: the level as a diorama (same terrain, entities, foliage,
 * sky and light as play) plus editing aids: a build-height grid, a hover box,
 * a drag preview and the level bounds.
 */
export class EditorView implements View {
  readonly scene = new Scene();
  readonly rig: CameraRig;
  look: PostLook = { saturation: 0, contrast: 0, vignette: 0.3, bloom: 0.5, grain: 0.12 };
  mouse = new Vector2(-10, -10);
  private pal!: Palette;
  private light!: Lighting;
  private styleGroup = new Group();
  private content = new Group();
  private terrain: Terrain | null = null;
  private foliage: Foliage | null = null;
  private entities: Entities | null = null;
  private sim: Simulation | null = null;
  private sky: Sky | null = null;
  private partGeo = makePartGeometries();
  private sharedGeo = new Set<unknown>();
  private aids = new Group();
  private gridLines: LineSegments | null = null;
  private gridFill: Mesh | null = null;
  private bounds: LineSegments | null = null;
  private hoverBox: Group;
  private hoverFill: MeshBasicMaterial;
  private hoverEdge: LineBasicMaterial;
  private marker: Mesh;
  private overlays = new Group();
  private grid!: VoxelGrid;
  private raycaster = new Raycaster();
  private layerY = -1;
  viewPhase = 0;
  /** Called when the style changes so the stage can rebuild post passes with the new look. */
  onLook: () => void = () => {};

  constructor() {
    this.rig = new CameraRig(window.innerWidth / window.innerHeight);
    this.rig.free = true;
    for (const v of Object.values(this.partGeo)) this.sharedGeo.add(v);
    this.scene.add(this.styleGroup, this.content, this.aids, this.overlays);

    this.hoverFill = new MeshBasicMaterial({ color: "#6fc39a", transparent: true, opacity: 0.22, depthWrite: false, depthTest: false, toneMapped: false });
    this.hoverEdge = new LineBasicMaterial({ color: "#2f7a55", transparent: true, opacity: 0.95, toneMapped: false });
    const box = new BoxGeometry(1, 1, 1);
    this.hoverBox = new Group();
    const fill = new Mesh(box, this.hoverFill);
    fill.renderOrder = 10;
    const edges = new LineSegments(new EdgesGeometry(box), this.hoverEdge);
    edges.renderOrder = 11;
    this.hoverBox.add(fill, edges);
    this.hoverBox.visible = false;
    this.aids.add(this.hoverBox);

    this.marker = new Mesh(new SphereGeometry(0.22, 16, 10), new MeshBasicMaterial({ color: "#ffcf5a", toneMapped: false, transparent: true, opacity: 0.9, depthTest: false }));
    this.marker.renderOrder = 12;
    this.marker.visible = false;
    this.aids.add(this.marker);

    this.rig.frame(level.size);
    if (!savedCam) this.rig.zoom(180);
    else {
      this.rig.target.set(...savedCam.target);
      this.rig.focusOn(this.rig.target.clone());
      this.rig.azimuth = savedCam.azimuth;
      this.rig.elevation = savedCam.elevation;
      this.rig.snap = savedCam.snap;
      this.zoomTo(savedCam.distance);
    }
    dirty.style = dirty.size = dirty.terrain = dirty.entities = true;
    this.sync();
  }

  get camera() {
    return this.rig.camera;
  }

  /** Right after `frame()` the rig's (private) goal distance equals `distance`; zoom() scales it to `d`. */
  private zoomTo(d: number) {
    this.rig.maxDist = Math.max(this.rig.maxDist, d);
    this.rig.zoom(Math.log(d / Math.max(0.01, this.rig.distance)) / 0.0012);
    this.rig.distance = d;
  }

  /** Snap the camera to one of the four diorama angles (perspective links care about these). */
  snapTo(s: number) {
    this.rig.free = false;
    this.rig.setSnap(s);
  }

  get snap() {
    return this.rig.snap;
  }

  /** Remember the pose so the next EditorView (after a playtest) starts where we left off. */
  saveCam() {
    // Read the actual angles off the camera: the rig's orbit offsets are private.
    const t = this.rig.target, c = this.camera.position;
    const dx = c.x - t.x, dy = c.y - t.y, dz = c.z - t.z;
    const dist = Math.hypot(dx, dy, dz) || this.rig.distance;
    setSavedCam({ target: [t.x, t.y, t.z], distance: dist, azimuth: Math.atan2(dx, dz), elevation: Math.asin(Math.max(-1, Math.min(1, dy / dist))), snap: this.rig.snap });
  }

  // ─── Building ─────────────────────────────────────────────────────────────

  private disposeTree(o: Object3D) {
    o.traverse((c) => {
      const m = c as unknown as { geometry?: BufferGeometry; material?: Material | Material[] };
      if (m.geometry && !this.sharedGeo.has(m.geometry)) m.geometry.dispose();
      const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
      for (const mm of mats) mm.dispose();
    });
  }

  private buildStyle() {
    this.disposeTree(this.styleGroup);
    this.styleGroup.clear();
    this.pal = palette(level.world);
    this.light = TIMES[level.tod ?? "golden"];
    const pal = this.pal, light = this.light;
    this.look = { saturation: pal.saturation, contrast: pal.contrast, vignette: pal.vignette * 0.55, bloom: pal.bloom * 0.8 + (light.night ? 0.3 : 0), grain: 0.12 };
    this.scene.fog = new Fog(new Color(pal.fog).multiply(new Color(light.skyTint)), 80, 320);

    const hemi = new HemisphereLight(pal.hemiSky, pal.hemiGround, light.hemiIntensity * 1.08);
    const sun = new DirectionalLight(light.sunColor, light.sunIntensity);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 4;
    const [sx, sy, sz] = level.size;
    const ext = Math.max(sx, sy, sz) * 0.9;
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -ext;
    sc.right = sc.top = ext;
    sc.near = 1;
    sc.far = ext * 5;
    const center = new Vector3(sx / 2, sy / 3, sz / 2);
    sun.position.copy(center).addScaledVector(new Vector3(...light.sunDir).normalize(), ext * 2.2);
    sun.target.position.copy(center);
    this.sky = new Sky(pal, light);
    this.styleGroup.add(hemi, sun, sun.target, this.sky.mesh);

    // Terrain & foliage depend on the palette.
    if (this.terrain) {
      this.content.remove(this.terrain.group);
      this.terrain.dispose();
    }
    if (this.foliage) {
      this.content.remove(this.foliage.group);
      this.disposeTree(this.foliage.group);
    }
    this.terrain = new Terrain(pal);
    this.terrain.setViewPhase(this.viewPhase);
    this.foliage = new Foliage(level, pal);
    this.content.add(this.terrain.group, this.foliage.group);
    dirty.terrain = dirty.entities = true;
    this.onLook();
  }

  private buildAids() {
    for (const o of [this.gridLines, this.gridFill, this.bounds]) {
      if (!o) continue;
      this.aids.remove(o);
      this.disposeTree(o);
    }
    const [sx, sy, sz] = level.size;
    const pts: number[] = [];
    for (let x = 0; x <= sx; x++) pts.push(x, 0, 0, x, 0, sz);
    for (let z = 0; z <= sz; z++) pts.push(0, 0, z, sx, 0, z);
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(pts, 3));
    this.gridLines = new LineSegments(g, new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.22, depthWrite: false, toneMapped: false }));
    this.gridLines.renderOrder = 5;
    const fill = new PlaneGeometry(sx, sz);
    fill.rotateX(-Math.PI / 2);
    fill.translate(sx / 2, 0, sz / 2);
    this.gridFill = new Mesh(fill, new MeshBasicMaterial({ color: "#fdf7ec", transparent: true, opacity: 0.1, depthWrite: false, toneMapped: false }));
    this.gridFill.renderOrder = 4;
    const bb = new EdgesGeometry(new BoxGeometry(sx, sy, sz));
    bb.translate(sx / 2, sy / 2, sz / 2);
    this.bounds = new LineSegments(bb, new LineBasicMaterial({ color: INK, transparent: true, opacity: 0.35, toneMapped: false }));
    this.aids.add(this.gridLines, this.gridFill, this.bounds);
    const y = this.layerY;
    this.layerY = -1;
    if (y >= 0) this.setLayer(y);
    this.rig.bounds.min.set(-4, -4, -4);
    this.rig.bounds.max.set(sx + 4, sy + 4, sz + 4);
    this.rig.maxDist = Math.max(sx, sy * 1.3, sz) * 4 + 20;
  }

  private buildEntities() {
    if (this.entities) {
      this.content.remove(this.entities.group);
      this.disposeTree(this.entities.group);
    }
    this.entities = new Entities(level, this.pal, this.light, this.partGeo);
    this.entities.hatchOpen = 0.35;
    this.content.add(this.entities.group);
    this.sim = new Simulation(level);

    // Editor-only overlays: entrance facing arrows and teleporter pair threads.
    this.disposeTree(this.overlays);
    this.overlays.clear();
    const arrowMat = new MeshBasicMaterial({ color: "#e98b7c", toneMapped: false });
    for (const e of level.entrances) {
      const v = DIR_VEC[e.facing]!;
      const a = new Mesh(new ConeGeometry(0.16, 0.42, 10), arrowMat);
      a.position.set(e.pos[0] + 0.5 + v[0] * 0.95, e.pos[1] + 0.8, e.pos[2] + 0.5 + v[2] * 0.95);
      a.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(v[0], v[1], v[2]));
      this.overlays.add(a);
      // A faint drop line so you can see where lemmings will land.
      let y = e.pos[1] - 1;
      while (y > 0 && this.grid && !this.grid.solid(e.pos[0], y, e.pos[2], 0) && !this.grid.solid(e.pos[0], y, e.pos[2], 1)) y--;
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute([e.pos[0] + 0.5, e.pos[1] + 0.3, e.pos[2] + 0.5, e.pos[0] + 0.5, y + 1, e.pos[2] + 0.5], 3));
      this.overlays.add(new LineSegments(g, new LineBasicMaterial({ color: "#e98b7c", transparent: true, opacity: 0.6, toneMapped: false })));
    }
    const hz = level.hazards ?? [];
    for (const h of hz) {
      if (h.kind !== "teleporter" || h.receiver) continue;
      const r = hz.find((o) => o.kind === "teleporter" && o.receiver && o.pair === h.pair);
      if (!r) continue;
      const a = new Vector3(h.pos[0] + 0.5, h.pos[1] + 0.1, h.pos[2] + 0.5);
      const b = new Vector3(r.pos[0] + 0.5, r.pos[1] + 0.1, r.pos[2] + 0.5);
      const pts: number[] = [];
      const lift = Math.max(1.5, a.distanceTo(b) * 0.3);
      for (let k = 0; k <= 24; k++) {
        const t = k / 24;
        const p = a.clone().lerp(b, t);
        p.y += Math.sin(t * Math.PI) * lift;
        pts.push(p.x, p.y, p.z);
        if (k > 0 && k < 24) pts.push(p.x, p.y, p.z);
      }
      const g = new BufferGeometry();
      g.setAttribute("position", new Float32BufferAttribute(pts, 3));
      this.overlays.add(new LineSegments(g, new LineBasicMaterial({ color: "#ff8fd0", transparent: true, opacity: 0.7, toneMapped: false })));
    }
  }

  /** Apply pending rebuilds flagged by the store. */
  sync() {
    if (dirty.style) {
      dirty.style = false;
      this.buildStyle();
    }
    if (dirty.size) {
      dirty.size = false;
      this.buildAids();
    }
    if (dirty.terrain) {
      dirty.terrain = false;
      this.grid = new VoxelGrid(level.size[0], level.size[1], level.size[2], level.mat, level.phase);
      this.terrain!.rebuild(this.grid);
      this.foliage!.rebuild(this.grid);
      dirty.entities = true;
    }
    if (dirty.entities) {
      dirty.entities = false;
      this.buildEntities();
    }
  }

  // ─── Editing aids ────────────────────────────────────────────────────────

  setLayer(y: number) {
    if (y === this.layerY) return;
    this.layerY = y;
    this.gridLines?.position.set(0, y, 0);
    this.gridFill?.position.set(0, y - 0.001, 0);
  }

  setViewPhase(p: number) {
    this.viewPhase = p;
    this.terrain?.setViewPhase(p);
  }

  /** Show the hover/preview box over the inclusive cell range a..b. */
  setHover(a: Pos | null, b: Pos | null = null, color = "#6fc39a") {
    if (!a) {
      this.hoverBox.visible = false;
      return;
    }
    const c = b ?? a;
    const x0 = Math.min(a[0], c[0]), y0 = Math.min(a[1], c[1]), z0 = Math.min(a[2], c[2]);
    const x1 = Math.max(a[0], c[0]) + 1, y1 = Math.max(a[1], c[1]) + 1, z1 = Math.max(a[2], c[2]) + 1;
    this.hoverBox.visible = true;
    this.hoverBox.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    this.hoverBox.scale.set(x1 - x0 + 0.04, y1 - y0 + 0.04, z1 - z0 + 0.04);
    this.hoverFill.color.set(color);
    this.hoverEdge.color.set(color).multiplyScalar(0.6);
  }

  setMarker(p: Pos | null) {
    this.marker.visible = !!p;
    if (p) this.marker.position.set(p[0] + 0.5, p[1] + 0.3, p[2] + 0.5);
  }

  // ─── Picking ──────────────────────────────────────────────────────────────

  private ray() {
    this.raycaster.setFromCamera(this.mouse, this.camera);
    return this.raycaster.ray;
  }

  /**
   * Voxel DDA (Amanatides & Woo) from the camera through the mouse. Returns the first
   * solid voxel, or with `entities` the first cell holding an entity, whichever is nearer.
   */
  pick(entities = false): RayHit | null {
    const { origin: o, direction: d } = this.ray();
    const [sx, sy, sz] = level.size;
    // Clip the ray to the level box.
    let t0 = 0, t1 = 1e4;
    const lo = [0, 0, 0], hi = [sx, sy, sz], O = [o.x, o.y, o.z], D = [d.x, d.y, d.z];
    let entryAxis = -1;
    for (let a = 0; a < 3; a++) {
      if (Math.abs(D[a]!) < 1e-9) {
        if (O[a]! < lo[a]! || O[a]! > hi[a]!) return null;
        continue;
      }
      let ta = (lo[a]! - O[a]!) / D[a]!, tb = (hi[a]! - O[a]!) / D[a]!;
      if (ta > tb) [ta, tb] = [tb, ta];
      if (ta > t0) {
        t0 = ta;
        entryAxis = a;
      }
      t1 = Math.min(t1, tb);
      if (t0 > t1) return null;
    }
    const eps = 1e-6;
    const p = [O[0]! + D[0]! * (t0 + eps), O[1]! + D[1]! * (t0 + eps), O[2]! + D[2]! * (t0 + eps)];
    const cell = [Math.min(sx - 1, Math.max(0, Math.floor(p[0]!))), Math.min(sy - 1, Math.max(0, Math.floor(p[1]!))), Math.min(sz - 1, Math.max(0, Math.floor(p[2]!)))];
    const step = D.map((v) => (v > 0 ? 1 : v < 0 ? -1 : 0));
    const tMax = [0, 0, 0], tDelta = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      if (step[a] === 0) {
        tMax[a] = Infinity;
        tDelta[a] = Infinity;
      } else {
        const next = cell[a]! + (step[a]! > 0 ? 1 : 0);
        tMax[a] = t0 + (next - p[a]!) / D[a]!;
        tDelta[a] = Math.abs(1 / D[a]!);
      }
    }
    let axis = entryAxis;
    for (let n = 0; n < 512; n++) {
      const [x, y, z] = cell as [number, number, number];
      const solid = level.mat[x + sx * (z + sz * y)] !== Mat.AIR;
      const ent = entities && !solid && entityAt(cell) !== null;
      if (solid || ent) {
        const normal: Pos = [0, 0, 0];
        if (axis >= 0) normal[axis] = -step[axis]!;
        else normal[1] = 1;
        return { cell: [x, y, z], normal, entity: ent };
      }
      // Advance to the next cell.
      let a = 0;
      if (tMax[1]! < tMax[a]!) a = 1;
      if (tMax[2]! < tMax[a]!) a = 2;
      if (tMax[a]! > t1) return null;
      cell[a]! += step[a]!;
      if (cell[a]! < 0 || cell[a]! >= hi[a]!) return null;
      tMax[a]! += tDelta[a]!;
      axis = a;
    }
    return null;
  }

  /** The cell where the mouse ray crosses the horizontal plane through the middle of row `y`. */
  planeCell(y: number, clamp = false): Pos | null {
    const { origin: o, direction: d } = this.ray();
    if (Math.abs(d.y) < 1e-6) return null;
    const t = (y + (clamp ? 0.5 : 0) - o.y) / d.y;
    if (t <= 0) return null;
    let x = Math.floor(o.x + d.x * t), z = Math.floor(o.z + d.z * t);
    const [sx, , sz] = level.size;
    if (clamp) {
      x = Math.max(0, Math.min(sx - 1, x));
      z = Math.max(0, Math.min(sz - 1, z));
    } else if (x < 0 || z < 0 || x >= sx || z >= sz) return null;
    return [x, y, z];
  }

  // ─── View ─────────────────────────────────────────────────────────────────

  focus() {
    return { offset: 0, area: 1 };
  }

  update(dt: number, t: number) {
    this.sync();
    this.rig.update(dt);
    if (this.entities && this.sim) {
      this.sim.snap = this.rig.snap;
      this.entities.update(this.sim, t, dt, (s) => (this.rig.free ? this.rig.alignment(s) : s === this.rig.snap ? 1 : 0));
    }
    this.terrain?.update(t);
    this.sky?.update(t, 0);
    windUniforms.uTime.value = t;
    const pulse = 0.2 + 0.08 * Math.sin(t * 5);
    this.hoverFill.opacity = pulse;
    this.marker.scale.setScalar(1 + 0.2 * Math.sin(t * 6));
  }

  dispose() {
    this.saveCam();
    this.terrain?.dispose();
    this.disposeTree(this.scene);
  }
}

export { snapAzimuth };
