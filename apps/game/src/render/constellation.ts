import {
  AdditiveBlending, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DirectionalLight, Float32BufferAttribute, Group,
  HemisphereLight, Line, LineDashedMaterial, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Points,
  PointsMaterial, Raycaster, Scene, SphereGeometry, Sprite, SpriteMaterial, TorusGeometry, Vector2, Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { CONSTELLATION, WORLDS, getLevel } from "@lr/levels";
import { Sky } from "./sky";
import { makeLemmingModel, makePartGeometries } from "./lemmingParts";
import type { PostLook, View } from "./stage";
import { palette } from "./palette";

export type NodeState = "cleared" | "open" | "locked" | "hidden";

function label(text: string, color: string, size = 44): Sprite {
  const c = document.createElement("canvas");
  const g = c.getContext("2d")!;
  g.font = `700 ${size}px Caveat, cursive`;
  const w = Math.ceil(g.measureText(text).width) + 20;
  c.width = w;
  c.height = size + 20;
  g.font = `700 ${size}px Caveat, cursive`;
  g.fillStyle = color;
  g.shadowColor = "rgba(0,0,0,0.35)";
  g.shadowBlur = 8;
  g.fillText(text, 10, size);
  const s = new Sprite(new SpriteMaterial({ map: new CanvasTexture(c), transparent: true, depthWrite: false }));
  s.scale.set((w / (size + 20)) * 1.4, 1.4, 1);
  return s;
}

interface NodeObj {
  id: string;
  group: Group;
  island: Group;
  ring: Mesh;
  hit: Mesh;
  base: Vector3;
  state: NodeState;
}

export class ConstellationView implements View {
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(35, innerWidth / innerHeight, 0.1, 2000);
  look: PostLook = { saturation: 0.1, contrast: 0.05, vignette: 0.55, bloom: 1.1, grain: 0.15 };
  private nodes: NodeObj[] = [];
  private sky: Sky;
  private target = new Vector3();
  private goal = new Vector3();
  private dist = 58;
  private goalDist = 58;
  private yaw = -0.35;
  private pitch = 0.78;
  private ray = new Raycaster();
  mouse = new Vector2(-10, -10);
  hovered: string | null = null;
  selected: string | null = null;
  private walker: Group;
  private t = 0;
  private stars: Points;

  constructor(states: Record<string, NodeState>, starsOf: (id: string) => number) {
    const pal = palette("mirror");
    this.sky = new Sky({ ...pal, skyTop: "#141433", skyHorizon: "#5b4a8f", skyBottom: "#221a45" }, { sunDir: [0.3, 0.2, -1], sunColor: "#ffd9f0", sunIntensity: 1, hemiIntensity: 1, skyTint: "#ffffff", exposure: 1, night: true });
    this.scene.add(this.sky.mesh);
    this.scene.add(new HemisphereLight("#fff0f6", "#6a5aa8", 1.4));
    const sun = new DirectionalLight("#ffe6d0", 2.2);
    sun.position.set(20, 40, 30);
    this.scene.add(sun);

    // Background star dust.
    const n = 1400;
    const pos = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      const r = 150 + Math.random() * 200, a = Math.random() * Math.PI * 2, b = Math.acos(2 * Math.random() - 1);
      pos.set([Math.sin(b) * Math.cos(a) * r + 50, Math.cos(b) * r, Math.sin(b) * Math.sin(a) * r], k * 3);
    }
    const sg = new BufferGeometry();
    sg.setAttribute("position", new Float32BufferAttribute(pos, 3));
    this.stars = new Points(sg, new PointsMaterial({ color: "#fff6e0", size: 1.2, sizeAttenuation: true, transparent: true, opacity: 0.8, blending: AdditiveBlending, depthWrite: false }));
    this.scene.add(this.stars);

    const S = 3.1;
    const geo = makePartGeometries();
    const byId = new Map<string, NodeObj>();
    const block = new RoundedBoxGeometry(0.95, 0.95, 0.95, 2, 0.14);
    for (const node of CONSTELLATION) {
      const st = states[node.id] ?? "locked";
      if (st === "hidden") continue;
      const lv = getLevel(node.id)!;
      const world = WORLDS.find((w) => w.id === lv.world) ?? WORLDS[0]!;
      const wp = palette(lv.world);
      const g = new Group();
      g.position.set(node.pos[0] * S, node.pos[1] * S, node.pos[2] * S);
      const island = new Group();
      const locked = st === "locked";
      const top = new MeshStandardMaterial({ color: locked ? "#8d86a8" : wp.grass, roughness: 0.9 });
      const side = new MeshStandardMaterial({ color: locked ? "#6f6890" : wp.earth, roughness: 0.9 });
      const rock = new MeshStandardMaterial({ color: locked ? "#5a5478" : wp.stone, roughness: 0.9 });
      for (let x = -1; x <= 1; x++)
        for (let z = -1; z <= 1; z++) {
          const m = new Mesh(block, (x + z) % 2 ? top : top);
          m.position.set(x, 0, z);
          island.add(m);
          const s = new Mesh(block, side);
          s.position.set(x, -1, z);
          island.add(s);
        }
      const under = new Mesh(new CylinderGeometry(1.4, 0.3, 2.2, 7), rock);
      under.position.y = -2.6;
      island.add(under);
      if (!locked) {
        const accent = new Mesh(new SphereGeometry(0.35, 12, 10), new MeshStandardMaterial({ color: world.accent, emissive: world.accent, emissiveIntensity: st === "cleared" ? 0.8 : 0.3 }));
        accent.position.set(0.8, 0.8, -0.8);
        island.add(accent);
      }
      island.scale.setScalar(0.8);
      g.add(island);
      const ring = new Mesh(new TorusGeometry(1.7, 0.06, 8, 48), new MeshBasicMaterial({ color: st === "cleared" ? "#ffe08a" : "#ffffff", transparent: true, opacity: st === "open" ? 0.9 : st === "cleared" ? 0.6 : 0.15, toneMapped: false }));
      ring.rotation.x = Math.PI / 2;
      ring.position.y = -0.6;
      g.add(ring);
      const hit = new Mesh(new SphereGeometry(2, 8, 6), new MeshBasicMaterial({ visible: false }));
      g.add(hit);
      const stars = starsOf(node.id);
      if (st !== "locked") {
        const l = label(`${lv.name}${stars ? "  " + "★".repeat(stars) : ""}`, st === "cleared" ? "#ffe9b8" : "#ffffff", 40);
        l.scale.multiplyScalar(0.95);
        l.position.set(0, 2.4, 0);
        g.add(l);
      }
      this.scene.add(g);
      const obj: NodeObj = { id: node.id, group: g, island, ring, hit, base: g.position.clone(), state: st };
      hit.userData.id = node.id;
      this.nodes.push(obj);
      byId.set(node.id, obj);
    }

    // Edges: dashed ink lines, lit gold where the path is already walked.
    for (const node of CONSTELLATION) {
      const b = byId.get(node.id);
      if (!b) continue;
      for (const a of node.after) {
        const A = byId.get(a);
        if (!A) continue;
        const lit = A.state === "cleared" && b.state !== "locked";
        const g = new BufferGeometry().setFromPoints([A.base.clone().add(new Vector3(0, -0.5, 0)), b.base.clone().add(new Vector3(0, -0.5, 0))]);
        const line = new Line(g, new LineDashedMaterial({ color: lit ? "#ffd98a" : "#9d93c8", dashSize: 0.6, gapSize: 0.4, transparent: true, opacity: lit ? 0.95 : 0.4 }));
        line.computeLineDistances();
        this.scene.add(line);
      }
    }

    // World titles float above each cluster.
    for (const w of WORLDS) {
      const ns = this.nodes.filter((n) => getLevel(n.id)?.world === w.id && !n.id.startsWith("secret"));
      if (!ns.length) continue;
      const c = ns.reduce((acc, n) => acc.add(n.base), new Vector3()).multiplyScalar(1 / ns.length);
      const l = label(w.name, new Color(w.accent).lerp(new Color("#ffffff"), 0.4).getStyle(), 64);
      l.scale.multiplyScalar(1.5);
      l.position.copy(c).add(new Vector3(0, 5.5, 0));
      this.scene.add(l);
    }

    this.walker = makeLemmingModel(geo);
    this.walker.scale.setScalar(1.2);
    this.scene.add(this.walker);

    const open = this.nodes.filter((n) => n.state === "open");
    const focus = open[open.length - 1] ?? this.nodes[0]!;
    this.goal.copy(focus.base);
    this.target.copy(focus.base);
    this.selected = null;
  }

  select(id: string | null) {
    this.selected = id;
    const n = this.nodes.find((x) => x.id === id);
    if (n) {
      this.goal.copy(n.base).add(new Vector3(4, 0, 0));
      this.goalDist = 40;
    } else if (id === null) {
      // Overview: frame the whole sky.
      const c = this.nodes.reduce((acc, x) => acc.add(x.base), new Vector3()).multiplyScalar(1 / Math.max(1, this.nodes.length));
      this.goal.copy(c);
      const span = Math.max(...this.nodes.map((x) => x.base.distanceTo(c)));
      this.goalDist = Math.min(140, span * 2.2 + 20);
    }
  }

  pick(): string | null {
    this.ray.setFromCamera(this.mouse, this.camera);
    const hits = this.ray.intersectObjects(this.nodes.map((n) => n.hit));
    return (hits[0]?.object.userData.id as string | undefined) ?? null;
  }

  drag(dx: number, dy: number) {
    this.yaw -= dx * 0.004;
    this.pitch = Math.max(0.05, Math.min(1.2, this.pitch + dy * 0.003));
  }

  pan(dx: number) {
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.goal.addScaledVector(right, -dx * 0.05);
  }

  zoom(d: number) {
    this.goalDist = Math.max(14, Math.min(140, this.goalDist * Math.exp(d * 0.0012)));
  }

  update(dt: number, t: number) {
    this.t = t;
    const k = 1 - Math.exp(-dt * 3);
    this.target.lerp(this.goal, k);
    this.dist += (this.goalDist - this.dist) * k;
    this.camera.position.set(
      this.target.x + Math.sin(this.yaw) * Math.cos(this.pitch) * this.dist,
      this.target.y + Math.sin(this.pitch) * this.dist,
      this.target.z + Math.cos(this.yaw) * Math.cos(this.pitch) * this.dist,
    );
    this.camera.lookAt(this.target);
    this.hovered = this.pick();
    for (const n of this.nodes) {
      n.group.position.y = n.base.y + Math.sin(t * 0.8 + n.base.x) * 0.25;
      n.island.rotation.y = Math.sin(t * 0.3 + n.base.z) * 0.15;
      const hi = n.id === this.hovered || n.id === this.selected;
      const s = hi ? 1.15 : 1;
      n.group.scale.x += (s - n.group.scale.x) * k * 3;
      n.group.scale.y = n.group.scale.z = n.group.scale.x;
      n.ring.rotation.z = t * 0.3;
      (n.ring.material as MeshBasicMaterial).opacity = n.state === "open" ? 0.5 + 0.4 * Math.sin(t * 3) : (n.ring.material as MeshBasicMaterial).opacity;
    }
    const sel = this.nodes.find((n) => n.id === (this.selected ?? this.hovered)) ?? this.nodes.find((n) => n.state === "open");
    if (sel) {
      const a = t * 0.9;
      this.walker.position.copy(sel.group.position).add(new Vector3(Math.cos(a) * 0.9, 0.3, Math.sin(a) * 0.9));
      this.walker.rotation.y = -a;
      this.walker.position.y += Math.abs(Math.sin(t * 9)) * 0.08;
    }
    this.stars.rotation.y = t * 0.004;
    this.sky.update(t);
  }

  focus() {
    return { offset: 0, area: 0.6 };
  }

  dispose() {
    this.scene.traverse((o) => (o as unknown as { geometry?: { dispose(): void } }).geometry?.dispose());
  }
}
