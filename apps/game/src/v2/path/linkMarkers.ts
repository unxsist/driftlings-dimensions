import {
  CanvasTexture, CircleGeometry, CylinderGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardNodeMaterial, Quaternion, SRGBColorSpace, Vector3, type Camera,
} from "three/webgpu";
import { attribute, color, float, texture, uv, vec2 } from "three/tsl";
import { SPLAT_HEIGHT, type PathLevel, type PathSim, type Skill } from "@driftlings/pathsim";
import type { Thing } from "@driftlings/levels3";
import { lessonOf, type Lesson } from "../teach/demos";
import { skillFelt } from "../hud/lanternHud";
import type { FeltColor } from "../ui/kit";
import type { GroundProbe } from "../terrain/groundProbe";

const Q = 1024;
/** The atlas: square cells, this many pixels each, this many to a row. */
const CELL = 128, ROW = 8;
/** The disc's radius and how high it stands on its stake (world units, before the zoom's own scale). */
const DISC = 0.34, STAKE = 0.8;

/** What a link asks of a Driftling (or shows it), as the cards teach it: a skill, or a mechanic. */
function thingOf(level: PathLevel, e: number): { thing: Thing; danger?: boolean } | null {
  const E = level.edges[e]!;
  switch (E.kind) {
    case "bridge": return { thing: "builder" };
    case "tunnel": return { thing: "basher" };
    case "dig": return { thing: "digger" };
    case "blast": return { thing: "bomber" };
    case "climb": return { thing: "climber" };
    case "updraft": return { thing: "kite" };
    case "spirit": return { thing: "lantern" };
    case "lagoon": return { thing: "raft" };
    case "gust": return { thing: "floater" };
    case "lift": return { thing: E.power !== undefined ? "prism" : E.stone ? "stone-lift" : "wisp" };
    case "door": return { thing: "prism" };
    // A drop too high to land from needs an umbrella (in warning felt); a low one is just a drop.
    case "drop": return (E.drop ?? 0) > SPLAT_HEIGHT ? { thing: "floater", danger: true } : { thing: "drop" };
    case "crumble": case "gate": case "rune": case "bounce": case "cart": case "tide": return { thing: E.kind };
    default: return null;
  }
}

/** Links a skill opens for good: once open, their markers go (anyone can walk them then). */
const OPENS = new Set(["bridge", "tunnel", "dig", "blast", "spirit"]);

/** One marker: where it stands, what it's for. */
export interface LinkMark {
  edge: number;
  node: number;
  thing: Thing;
  lesson: Lesson;
  /** The skill it needs, if it's one. */
  skill?: Skill;
  /** A drop that's the end of anyone without an umbrella. */
  danger: boolean;
  /** Where its disc is (world). */
  at: Vector3;
  foot: Vector3;
  /** Shown now (0 … 1; gone once its link is open for good). */
  show: number;
}

/**
 * Felt markers at the start of every link that asks something of the Driftlings: a little
 * wooden stake beside the path with a felt badge on top, showing the skill the link needs (the
 * same felt and icon as the skill's disc on the shelf) or the mechanic it is (a drop, a gate, a
 * rune…). A drop too high to land from shows the umbrella on warning-coral felt. Markers turn
 * to face the camera and grow a little as it pulls back, so they read at any zoom; a link a skill
 * opens for good (a bridge built, a hill tunnelled) loses its marker. Two draws in all: the
 * badges (one atlas of every icon) and the stakes.
 */
export class LinkMarkers {
  readonly group = new Group();
  readonly marks: LinkMark[] = [];
  private discs: InstancedMesh | null = null;
  private stakes: InstancedMesh | null = null;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();
  private v = new Vector3();
  /** The marker under the pointer (-1: none): it stands a touch taller. */
  hover = -1;

  constructor(private level: PathLevel, probe: GroundProbe) {
    level.edges.forEach((E, e) => {
      const what = thingOf(level, e);
      if (!what) return;
      const ends = E.oneWay ? [E.a] : [E.a, E.b];
      for (const n of ends) {
        const p = E.pts[n === E.a ? 0 : E.pts.length - 1]!, q = E.pts[n === E.a ? Math.min(E.pts.length - 1, 4) : Math.max(0, E.pts.length - 5)]!;
        let dx = q[0] - p[0], dz = q[2] - p[2];
        const l = Math.hypot(dx, dz) || 1;
        [dx, dz] = [dx / l, dz / l];
        // Beside the path, before the link starts, on open ground (not in a hill or over a drop):
        // the first of a few spots either side that's clear, else on the path's own edge.
        const px = p[0] / Q, py = p[1] / Q, pz = p[2] / Q;
        let foot: Vector3 | null = null;
        for (const [back, side] of [[0.3, 0.9], [0.3, -0.9], [0.8, 1.0], [0.8, -1.0], [0, 1.3], [0, -1.3], [1.2, 0.7], [1.2, -0.7]] as const) {
          const x = px - dx * back + dz * side, z = pz - dz * back - dx * side;
          const f = probe.floor(x, py, z, 0.5, 0.6);
          if (f === null || probe.density(x, f + 0.6, z) > -20 || probe.density(x, f + 1.6, z) > -20) continue;
          foot = new Vector3(x, f, z);
          break;
        }
        foot ??= new Vector3(px - dx * 0.6 + dz * 0.5, py, pz - dz * 0.6 - dx * 0.5);
        const lesson = lessonOf(what.thing);
        this.marks.push({ edge: e, node: n, thing: what.thing, lesson, skill: lesson.skill, danger: !!what.danger, foot, at: foot.clone().setY(foot.y + STAKE), show: 1 });
      }
    });
  }

  /** Paint every marker's badge into one atlas, and make the two instanced meshes. */
  async load(): Promise<void> {
    const kinds: string[] = [];
    const keyOf = (m: LinkMark) => `${m.thing}${m.danger ? "!" : ""}`;
    for (const m of this.marks) if (!kinds.includes(keyOf(m))) kinds.push(keyOf(m));
    const rows = Math.max(1, Math.ceil(kinds.length / ROW));
    const canvas = document.createElement("canvas");
    canvas.width = CELL * ROW;
    canvas.height = CELL * rows;
    const g = canvas.getContext("2d")!;
    const img = (src: string) => new Promise<HTMLImageElement | null>((res) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => res(null);
      i.src = src;
    });
    await Promise.all(kinds.map(async (k, c) => {
      const m = this.marks.find((x) => keyOf(x) === k)!;
      const felt: FeltColor = m.danger ? "coral" : m.skill ? skillFelt(m.skill) : m.lesson.color ?? "sky";
      const x = (c % ROW) * CELL, y = Math.floor(c / ROW) * CELL;
      const [disc, icon] = await Promise.all([
        img(`/ui/kit/disc_${felt}.webp`),
        m.skill ? img(`/ui/kit/icon_${m.skill}.webp`) : m.lesson.icon ? img(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(m.lesson.icon.replace("<svg ", `<svg xmlns="http://www.w3.org/2000/svg" width="${CELL}" height="${CELL}" `))}`) : Promise.resolve(null),
      ]);
      if (disc) g.drawImage(disc, x, y, CELL, CELL);
      else {
        g.fillStyle = "#e6d0ae";
        g.beginPath();
        g.arc(x + CELL / 2, y + CELL / 2, CELL / 2, 0, Math.PI * 2);
        g.fill();
      }
      if (icon) {
        const s = m.skill ? 0.74 : 0.56;
        g.drawImage(icon, x + (CELL * (1 - s)) / 2, y + (CELL * (1 - s)) / 2, CELL * s, CELL * s);
      }
    }));
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = 4;
    const n = Math.max(1, this.marks.length);
    const cells = new Float32Array(n * 2);
    this.marks.forEach((m, k) => {
      const c = kinds.indexOf(keyOf(m));
      cells.set([(c % ROW) / ROW, 1 - (Math.floor(c / ROW) + 1) / rows], k * 2);
    });
    const geo = new CircleGeometry(1, 28);
    geo.setAttribute("aCell", new InstancedBufferAttribute(cells, 2));
    const mat = new MeshStandardNodeMaterial({ roughness: 0.95 });
    const at = uv().mul(vec2(1 / ROW, 1 / rows)).add(attribute("aCell", "vec2"));
    const felt = texture(tex, at);
    mat.colorNode = felt.rgb;
    // A little glow of its own, so a badge still reads at dusk and in the caves.
    mat.emissiveNode = felt.rgb.mul(float(0.22));
    this.discs = new InstancedMesh(geo, mat, n);
    this.discs.instanceMatrix.setUsage(DynamicDrawUsage);
    this.discs.frustumCulled = false;
    this.discs.castShadow = false;
    const wood = new MeshStandardNodeMaterial({ roughness: 0.9 });
    wood.colorNode = color("#7a5232");
    this.stakes = new InstancedMesh(new CylinderGeometry(0.035, 0.045, 1, 6).translate(0, 0.5, 0), wood, n);
    this.stakes.instanceMatrix.setUsage(DynamicDrawUsage);
    this.stakes.frustumCulled = false;
    this.stakes.castShadow = true;
    this.group.add(this.discs, this.stakes);
  }

  /** The marker nearest (x, y) on screen within its badge, or -1. */
  pick(camera: Camera, x: number, y: number): number {
    let best = -1, bd = Infinity;
    this.marks.forEach((m, k) => {
      if (m.show < 0.5 || !this.group.visible) return;
      const p = this.v.copy(m.at).project(camera);
      if (p.z > 1) return;
      const px = (p.x * 0.5 + 0.5) * innerWidth, py = (-p.y * 0.5 + 0.5) * innerHeight;
      // The badge's radius on screen, from a point at its rim.
      const r = this.v.copy(m.at).addScaledVector(camera.up, DISC * this.scaleFor(camera, m)).project(camera);
      const reach = Math.max(18, Math.abs((-r.y * 0.5 + 0.5) * innerHeight - py) * 1.3);
      const d = Math.hypot(px - x, py - y);
      if (d < reach && d < bd) [best, bd] = [k, d];
    });
    return best;
  }

  private scaleFor(camera: Camera, m: LinkMark): number {
    const d = camera.position.distanceTo(m.at);
    return Math.max(0.85, Math.min(2.3, d / 13));
  }

  /** Each frame: gone where a link is open for good, turned to the camera, sized for the zoom. */
  update(sim: PathSim, camera: Camera, dt: number, still: boolean, now: number, size = 1) {
    if (!this.discs || !this.stakes) return;
    const k = still ? 1 : Math.min(1, dt * 5);
    const yaw = Math.atan2(camera.position.x - 0, camera.position.z - 0);
    this.marks.forEach((m, i) => {
      const E = this.level.edges[m.edge]!;
      const want = OPENS.has(E.kind) && sim.open[m.edge] ? 0 : 1;
      m.show += (want - m.show) * k;
      const s = m.show * this.scaleFor(camera, m) * size * (i === this.hover ? 1.18 : 1);
      // Facing the camera (turning only about the upright), with a breath of a sway.
      const face = Math.atan2(camera.position.x - m.at.x, camera.position.z - m.at.z) || yaw;
      const sway = still ? 0 : Math.sin(now * 1.3 + i * 1.7) * 0.05;
      this.q.setFromAxisAngle(this.v.set(0, 1, 0), face);
      const top = m.foot.y + STAKE * s;
      m.at.set(m.foot.x, top, m.foot.z);
      this.m.compose(this.s.set(m.foot.x, top, m.foot.z), this.q.multiply(new Quaternion().setFromAxisAngle(this.v.set(0, 0, 1), sway)), this.s.clone().set(DISC * s, DISC * s, DISC * s));
      this.discs!.setMatrixAt(i, this.m);
      this.m.compose(this.s.set(m.foot.x, m.foot.y - 0.05, m.foot.z), this.q.identity(), this.v.set(Math.max(0.001, s), STAKE * s + 0.05, Math.max(0.001, s)));
      this.stakes!.setMatrixAt(i, this.m);
    });
    this.discs.count = this.stakes.count = Math.max(1, this.marks.length);
    if (!this.marks.length) {
      this.m.makeScale(0, 0, 0);
      this.discs.setMatrixAt(0, this.m);
      this.stakes.setMatrixAt(0, this.m);
    }
    this.discs.instanceMatrix.needsUpdate = true;
    this.stakes.instanceMatrix.needsUpdate = true;
  }
}
