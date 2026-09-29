import {
  ShaderMaterial, Sprite, SpriteMaterial,
  AdditiveBlending, BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group,
  IcosahedronGeometry, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, Points, PointsMaterial, Quaternion, TorusGeometry, Vector3,
} from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
const ni = (g: BufferGeometry): BufferGeometry => (g.index ? g.toNonIndexed() : g);
import type { Level } from "@lr/sim";
import type { Lighting, Palette } from "./palette";

function cloudTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 128;
  const g = c.getContext("2d")!;
  const puffs: [number, number, number][] = [[70, 80, 40], [110, 60, 50], [160, 70, 42], [195, 85, 30], [130, 90, 38], [50, 92, 24]];
  for (const [x, y, r] of puffs) {
    const gr = g.createRadialGradient(x, y - r * 0.3, r * 0.1, x, y, r);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.7, "rgba(250,246,255,0.95)");
    gr.addColorStop(1, "rgba(240,236,250,0)");
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  // Soft lavender underside, like painted clouds.
  const under = g.createLinearGradient(0, 60, 0, 128);
  under.addColorStop(0, "rgba(200,190,230,0)");
  under.addColorStop(1, "rgba(200,190,230,0.55)");
  g.globalCompositeOperation = "source-atop";
  g.fillStyle = under;
  g.fillRect(0, 0, 256, 128);
  return new CanvasTexture(c);
}

function softDot(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.4, "rgba(255,255,255,0.5)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  return new CanvasTexture(c);
}

interface Butterfly {
  center: Vector3;
  phase: number;
  speed: number;
  r: number;
  color: Color;
  flee: number;
  offset: Vector3;
}

/**
 * Everything alive that isn't a lemming: clouds, butterflies, fireflies, pollen,
 * rain, lightning, and each world's backdrop framing. Purely cosmetic: it runs
 * outside the deterministic sim and never affects gameplay.
 */
export class Ambient {
  readonly group = new Group();
  private cloudData: { p: Vector3; s: number; v: number }[] = [];
  private flies: Butterfly[] = [];
  private wings: InstancedMesh;
  private motes: Points;
  private moteVel: Float32Array;
  private rain: LineSegments | null = null;
  private gears: Mesh[] = [];
  private center: Vector3;
  private extent: number;
  flash = 0;
  private nextFlash = 6;
  readonly world: string;
  private night: boolean;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();

  constructor(level: Level, pal: Palette, light: Lighting, reduced: boolean) {
    this.world = level.world ?? "meadow";
    this.night = light.night;
    const [sx, sy, sz] = level.size;
    this.center = new Vector3(sx / 2, sy / 3, sz / 2);
    this.extent = Math.max(sx, sz);

    // Clouds: painted soft billboards (kept out of the depth buffer so AO never speckles them).
    const cloudTex = cloudTexture();
    for (let k = 0; k < 22; k++) {
      const a = (k / 22) * Math.PI * 2 + Math.random();
      const below = Math.random() < 0.7;
      const r = this.extent * (below ? 0.4 + Math.random() * 1.7 : 1.9 + Math.random() * 1.2);
      const y = below ? -6 - Math.random() * 14 : sy * 0.4 + Math.random() * 6;
      const mat = new SpriteMaterial({ map: cloudTex, color: pal.cloud, transparent: true, depthWrite: false, opacity: this.world === "void" ? 0.18 : 0.9, fog: false });
      const sp = new Sprite(mat);
      const s = 6 + Math.random() * 10;
      sp.scale.set(s * 1.8, s, 1);
      sp.position.set(this.center.x + Math.cos(a) * r, y, this.center.z + Math.sin(a) * r);
      sp.renderOrder = -5;
      this.group.add(sp);
      this.cloudData.push({ p: sp.position, s, v: 0.2 + Math.random() * 0.4 });
    }

    // Butterflies (day) — two flapping wings each.
    const wing = new PlaneGeometry(0.16, 0.12);
    wing.translate(0.08, 0, 0);
    this.wings = new InstancedMesh(wing, new MeshStandardMaterial({ side: DoubleSide, roughness: 0.7 }), 64);
    this.wings.instanceMatrix.setUsage(DynamicDrawUsage);
    this.wings.frustumCulled = false;
    this.group.add(this.wings);
    const nFlies = light.night || this.world === "void" || this.world === "clockwork" ? 0 : reduced ? 4 : 9;
    for (let k = 0; k < nFlies; k++) {
      this.flies.push({
        center: new Vector3(Math.random() * sx, level.size[1] * 0.4 + Math.random() * 3, Math.random() * sz),
        phase: Math.random() * 10, speed: 0.4 + Math.random() * 0.5, r: 1.5 + Math.random() * 3,
        color: new Color(pal.flowers[k % pal.flowers.length]!), flee: 0, offset: new Vector3(),
      });
    }

    // Motes: pollen by day, fireflies at night, embers in clockwork, ink specks in the void.
    const n = reduced ? 60 : 180;
    const pos = new Float32Array(n * 3);
    this.moteVel = new Float32Array(n * 3);
    for (let k = 0; k < n; k++) {
      pos[k * 3] = Math.random() * sx * 1.4 - sx * 0.2;
      pos[k * 3 + 1] = Math.random() * sy * 1.2;
      pos[k * 3 + 2] = Math.random() * sz * 1.4 - sz * 0.2;
      this.moteVel[k * 3] = (Math.random() - 0.5) * 0.2;
      this.moteVel[k * 3 + 1] = (Math.random() - 0.3) * 0.1;
      this.moteVel[k * 3 + 2] = (Math.random() - 0.5) * 0.2;
    }
    const mg = new BufferGeometry();
    mg.setAttribute("position", new BufferAttribute(pos, 3).setUsage(DynamicDrawUsage));
    const moteColor = light.night ? "#fff2a0" : this.world === "clockwork" ? "#ffc070" : this.world === "void" ? "#ffffff" : "#fff8e0";
    this.motes = new Points(mg, new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color(moteColor) }, uSize: { value: (light.night ? 0.3 : 0.14) * innerHeight * 0.9 }, uOpacity: { value: light.night ? 0.95 : 0.6 } },
      vertexShader: `uniform float uSize; void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = uSize / -mv.z; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(uColor * a, a * uOpacity); }`,
    }));
    this.motes.frustumCulled = false;
    this.group.add(this.motes);

    // Rain for the storm world.
    if (this.world === "storm") {
      const rn = reduced ? 300 : 900;
      const rp = new Float32Array(rn * 6);
      for (let k = 0; k < rn; k++) {
        const x = Math.random() * sx * 1.6 - sx * 0.3, y = Math.random() * 30 - 5, z = Math.random() * sz * 1.6 - sz * 0.3;
        rp.set([x, y, z, x - 0.05, y - 0.5, z], k * 6);
      }
      const rg = new BufferGeometry();
      rg.setAttribute("position", new BufferAttribute(rp, 3).setUsage(DynamicDrawUsage));
      this.rain = new LineSegments(rg, new LineBasicMaterial({ color: "#cfe3f0", transparent: true, opacity: 0.35 }));
      this.rain.frustumCulled = false;
      this.group.add(this.rain);
    }

    this.buildBackdrop(level, pal);
  }

  private buildBackdrop(level: Level, pal: Palette) {
    const [sx, , sz] = level.size;
    const c = this.center;
    if (this.world === "clockwork") {
      // Giant brass gears turning slowly behind the level: we're inside a pocket watch.
      const brass = new MeshStandardMaterial({ color: "#c9a063", metalness: 0.8, roughness: 0.35 });
      const specs: [number, number, number, number, number][] = [[-6, 6, -14, 9, 18], [sx + 4, 12, -10, 6, 12], [sx * 0.5, -6, sz + 12, 11, 22], [-10, -2, sz * 0.6, 5, 10]];
      for (const [x, y, z, r, teeth] of specs) {
        const parts = [ni(new CylinderGeometry(r, r, 0.8, 48)), ni(new TorusGeometry(r * 0.55, 0.35, 8, 40))];
        for (let k = 0; k < teeth; k++) {
          const t = new CylinderGeometry(0.5, 0.7, 0.8, 4);
          const a = (k / teeth) * Math.PI * 2;
          t.rotateZ(Math.PI / 2);
          t.translate(Math.cos(a) * (r + 0.4), 0, Math.sin(a) * (r + 0.4));
          parts.push(ni(t));
        }
        const g = new Mesh(mergeGeometries(parts)!, brass);
        g.position.set(x, y, z);
        g.rotation.x = Math.PI / 2 + (Math.random() - 0.5) * 0.4;
        g.userData.speed = (0.08 / r) * (Math.random() < 0.5 ? -1 : 1) * 8;
        this.gears.push(g);
        this.group.add(g);
      }
    } else if (this.world === "mirror") {
      // A still mirror lake beneath the level reflecting the upside-down world.
      const mirror = new Reflector(new PlaneGeometry(sx * 6, sz * 6), { textureWidth: 1024, textureHeight: 1024, color: new Color(pal.skyHorizon).multiplyScalar(0.8) });
      mirror.rotation.x = -Math.PI / 2;
      mirror.position.set(c.x, -3, c.z);
      this.group.add(mirror);
    } else if (this.world === "garden") {
      // Marble arches and columns floating around, Escher style.
      const marble = new MeshStandardMaterial({ color: "#f7f3ec", roughness: 0.4 });
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        const col = new Mesh(new CylinderGeometry(0.5, 0.5, 6 + (k % 3) * 3, 16), marble);
        col.position.set(c.x + Math.cos(a) * this.extent, -2 + (k % 3) * 2, c.z + Math.sin(a) * this.extent);
        col.rotation.z = k % 2 ? Math.PI / 2 : 0;
        const arch = new Mesh(new TorusGeometry(2, 0.35, 10, 24, Math.PI), marble);
        arch.position.copy(col.position).add(new Vector3(0, 5, 0));
        arch.rotation.y = a;
        this.group.add(col, arch);
      }
    } else if (this.world === "meadow") {
      // Little floating islets drifting in the distance.
      const soil = new MeshStandardMaterial({ color: pal.earth, roughness: 0.9 });
      const grass = new MeshStandardMaterial({ color: pal.grass, roughness: 1 });
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2 + 0.4;
        const r = this.extent * 1.1 + (k % 2) * 6;
        const s = 1 + (k % 3);
        const rock = new Mesh(new CylinderGeometry(s, s * 0.2, s * 1.6, 7), soil);
        const top = new Mesh(new CylinderGeometry(s * 1.05, s, 0.4, 7), grass);
        top.position.y = s * 0.8 + 0.1;
        const g = new Group();
        g.add(rock, top);
        g.position.set(c.x + Math.cos(a) * r, -2 + (k % 3) * 4, c.z + Math.sin(a) * r);
        g.userData.bob = k;
        this.gears.push(g as unknown as Mesh);
        this.group.add(g);
      }
    }
  }

  scare(at: Vector3) {
    for (const f of this.flies) if (f.center.distanceTo(at) < 6) f.flee = 2.5;
  }

  update(t: number, dt: number) {
    for (const cd of this.cloudData) {
      cd.p.x += cd.v * dt;
      if (cd.p.x > this.center.x + this.extent * 2.6) cd.p.x = this.center.x - this.extent * 2.6;
    }

    let w = 0;
    const flap = new Quaternion();
    for (const f of this.flies) {
      f.flee = Math.max(0, f.flee - dt);
      const sp = f.speed * (1 + f.flee * 2);
      f.phase += dt * sp;
      const p = new Vector3(f.center.x + Math.cos(f.phase) * f.r, f.center.y + Math.sin(f.phase * 2.3) * 0.6 + f.flee * 1.5, f.center.z + Math.sin(f.phase * 1.3) * f.r);
      const heading = Math.atan2(-Math.sin(f.phase) , Math.cos(f.phase * 1.3));
      const a = Math.sin(t * 18 + f.phase * 3) * 0.9;
      for (const side of [1, -1]) {
        flap.setFromAxisAngle(new Vector3(0, 1, 0), heading).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), side * a));
        this.s.set(side, 1, 1);
        this.m.compose(p, flap, this.s);
        this.wings.setMatrixAt(w, this.m);
        this.wings.setColorAt(w, f.color);
        w++;
      }
    }
    this.wings.count = w;
    this.wings.instanceMatrix.needsUpdate = true;
    if (this.wings.instanceColor) this.wings.instanceColor.needsUpdate = true;

    const pa = this.motes.geometry.getAttribute("position") as BufferAttribute;
    const arr = pa.array as Float32Array;
    for (let k = 0; k < arr.length; k += 3) {
      arr[k]! += (this.moteVel[k]! + Math.sin(t * 0.7 + k) * 0.05) * dt;
      arr[k + 1]! += (this.moteVel[k + 1]! + Math.cos(t * 0.5 + k) * 0.03) * dt;
      arr[k + 2]! += this.moteVel[k + 2]! * dt;
      if (arr[k + 1]! > this.center.y * 4) arr[k + 1] = 0;
      if (arr[k + 1]! < -2) arr[k + 1] = this.center.y * 3;
    }
    pa.needsUpdate = true;
    const mm = this.motes.material as ShaderMaterial;
    if (this.night) mm.uniforms.uOpacity!.value = 0.6 + 0.4 * Math.sin(t * 3);

    if (this.rain) {
      const ra = this.rain.geometry.getAttribute("position") as BufferAttribute;
      const r = ra.array as Float32Array;
      for (let k = 0; k < r.length; k += 6) {
        r[k + 1]! -= 22 * dt;
        r[k + 4]! -= 22 * dt;
        if (r[k + 4]! < -8) {
          r[k + 1]! += 34;
          r[k + 4]! += 34;
        }
      }
      ra.needsUpdate = true;
      this.nextFlash -= dt;
      if (this.nextFlash < 0) {
        this.flash = 1;
        this.nextFlash = 6 + Math.random() * 10;
      }
    }
    this.flash = Math.max(0, this.flash - dt * 3);

    for (const g of this.gears) {
      if (g.userData.speed) g.rotation.y += g.userData.speed * dt;
      if (g.userData.bob !== undefined) g.position.y += Math.sin(t * 0.4 + g.userData.bob) * dt * 0.15;
    }
  }
}

export { MeshBasicMaterial };
