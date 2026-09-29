import {
  AdditiveBlending, BoxGeometry, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, Object3D, OctahedronGeometry, PlaneGeometry, PointLight, ShaderMaterial, SphereGeometry, TorusGeometry, Vector3,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { DIR_VEC, type Level, type Simulation } from "@lr/sim";
import { makeLemmingModel, type PartGeometries } from "./lemmingParts";
import type { Palette, Lighting } from "./palette";

const center = (p: readonly number[]) => new Vector3(p[0]! + 0.5, p[1]! + 0.5, p[2]! + 0.5);

function waterMaterial(color: string, lava: boolean): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    uniforms: { uTime: { value: 0 }, uColor: { value: new Color(color) }, uLava: { value: lava ? 1 : 0 } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vW;
      void main() {
        vec3 p = position;
        vec4 w = modelMatrix * vec4(p, 1.0);
        w.y += sin(w.x * 1.7 + uTime * 1.6) * 0.04 + cos(w.z * 1.3 + uTime * 1.2) * 0.04;
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uLava;
      uniform vec3 uColor;
      varying vec3 vW;
      void main() {
        float c = sin(vW.x * 3.1 + uTime) * sin(vW.z * 2.7 - uTime * 1.3);
        float band = smoothstep(0.55, 0.95, c);
        vec3 col = mix(uColor, vec3(1.0), band * (uLava > 0.5 ? 0.0 : 0.45));
        col = mix(col, vec3(1.0, 0.85, 0.4), band * uLava * 0.8);
        gl_FragColor = vec4(col, uLava > 0.5 ? 0.95 : 0.78);
      }`,
  });
}

function shimmerMaterial(color: string): ShaderMaterial {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    blending: AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new Color(color) }, uAmount: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec3 vW; varying vec2 vUv;
      void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uAmount; uniform vec3 uColor; varying vec3 vW; varying vec2 vUv;
      void main() {
        float s = 0.5 + 0.5 * sin(vW.x * 6.0 + vW.z * 6.0 - uTime * 4.0);
        float edge = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
        gl_FragColor = vec4(uColor * (0.6 + 0.8 * s), uAmount * (0.35 + 0.65 * s) * (0.4 + 0.6 * edge));
      }`,
  });
}

interface Anim {
  obj: Object3D;
  kind: "gem" | "golden" | "pad" | "gate" | "tele" | "water" | "link" | "exit" | "hatch" | "belt" | "creature";
  base: Vector3;
  index?: number;
  mat?: ShaderMaterial;
  extra?: Object3D[];
}

export class Entities {
  readonly group = new Group();
  private anims: Anim[] = [];
  private level: Level;
  hatchOpen = 0;

  constructor(level: Level, pal: Palette, light: Lighting, geo: PartGeometries) {
    this.level = level;
    const wood = new MeshStandardMaterial({ color: "#c99a6b", roughness: 0.8 });
    const woodDark = new MeshStandardMaterial({ color: "#9d7250", roughness: 0.85 });
    const cream = new MeshStandardMaterial({ color: "#fff4e2", roughness: 0.85 });
    const roofMat = new MeshStandardMaterial({ color: new Color(pal.accent).lerp(new Color("#ff9e8a"), 0.35), roughness: 0.7 });
    const glow = new MeshBasicMaterial({ color: "#ffd9a0", toneMapped: false });

    // Entrance: a floating wooden trapdoor with doors that swing open.
    for (const e of level.entrances) {
      const g = new Group();
      const c = center(e.pos);
      g.position.set(c.x, c.y + 0.75, c.z);
      const frame = new Mesh(new RoundedBoxGeometry(1.25, 0.22, 1.25, 2, 0.06), wood);
      frame.castShadow = true;
      g.add(frame);
      const top = new Mesh(new ConeGeometry(0.85, 0.5, 4), woodDark);
      top.rotation.y = Math.PI / 4;
      top.position.y = 0.36;
      top.castShadow = true;
      g.add(top);
      const doors: Object3D[] = [];
      for (const side of [-1, 1]) {
        const pivot = new Group();
        pivot.position.set(side * 0.5, -0.12, 0);
        const d = new Mesh(new BoxGeometry(0.5, 0.05, 0.9), woodDark);
        d.position.x = -side * 0.25;
        d.castShadow = true;
        pivot.add(d);
        g.add(pivot);
        doors.push(pivot);
      }
      this.group.add(g);
      this.anims.push({ obj: g, kind: "hatch", base: g.position.clone(), extra: doors });
    }

    // Exits: a round cottage with a glowing doorway, a pennant, and a lantern at night.
    for (const ex of level.exits) {
      const g = new Group();
      const c = center(ex.pos);
      g.position.set(c.x, c.y - 0.5, c.z);
      if (ex.secret) {
        const mound = new Mesh(new SphereGeometry(0.55, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), new MeshStandardMaterial({ color: pal.foliage, roughness: 1 }));
        mound.scale.set(1, 0.6, 1);
        const hole = new Mesh(new SphereGeometry(0.22, 12, 8), new MeshBasicMaterial({ color: "#2a2230" }));
        hole.position.set(0, 0.12, 0.4);
        hole.scale.set(1, 0.9, 0.4);
        g.add(mound, hole);
      } else {
        const base = new Mesh(new CylinderGeometry(0.5, 0.55, 0.85, 18), cream);
        base.position.y = 0.43;
        const roof = new Mesh(new ConeGeometry(0.72, 0.7, 18), roofMat);
        roof.position.y = 1.2;
        const ring = new Mesh(new TorusGeometry(0.56, 0.05, 8, 32), glow);
        ring.rotation.x = Math.PI / 2;
        ring.position.y = 0.04;
        const pole = new Mesh(new CylinderGeometry(0.015, 0.015, 0.5, 5), woodDark);
        pole.position.y = 1.7;
        const flag = new Mesh(new PlaneGeometry(0.28, 0.16), new MeshStandardMaterial({ color: "#ff8fa3", side: DoubleSide }));
        flag.position.set(0.14, 1.85, 0);
        for (let k = 0; k < 4; k++) {
          const door = new Mesh(new PlaneGeometry(0.3, 0.46), glow);
          const a = (k / 4) * Math.PI * 2;
          door.position.set(Math.sin(a) * 0.53, 0.3, Math.cos(a) * 0.53);
          door.rotation.y = a;
          g.add(door);
        }
        base.castShadow = roof.castShadow = true;
        base.receiveShadow = true;
        g.add(base, roof, ring, pole, flag);
        if (light.night) {
          const pl = new PointLight("#ffc98a", 3, 5, 1.5);
          pl.position.y = 0.6;
          g.add(pl);
        }
        this.anims.push({ obj: flag, kind: "exit", base: flag.position.clone() });
      }
      this.group.add(g);
    }

    // Hazards & pickups.
    const gemMat = new MeshStandardMaterial({ color: "#8ff0ff", roughness: 0.15, metalness: 0.1, emissive: "#3ab8d0", emissiveIntensity: 0.6 });
    const goldMat = new MeshStandardMaterial({ color: "#ffcf5a", roughness: 0.25, metalness: 1 });
    (level.hazards ?? []).forEach((h, index) => {
      const c = center(h.pos);
      switch (h.kind) {
        case "collectible": {
          const m = new Mesh(new OctahedronGeometry(0.2, 0), gemMat);
          m.position.copy(c);
          m.castShadow = true;
          this.group.add(m);
          this.anims.push({ obj: m, kind: "gem", base: c.clone(), index });
          break;
        }
        case "golden": {
          const g = makeLemmingModel(geo, goldMat);
          g.scale.setScalar(1.15);
          const ped = new Mesh(new CylinderGeometry(0.22, 0.26, 0.1, 16), cream);
          ped.position.y = -0.05;
          const w = new Group();
          w.add(g, ped);
          w.position.set(c.x, c.y - 0.45, c.z);
          this.group.add(w);
          this.anims.push({ obj: w, kind: "golden", base: w.position.clone(), index, extra: [g] });
          break;
        }
        case "water":
        case "lava": {
          const sz = h.size ?? [1, 1, 1];
          const mat = waterMaterial(h.kind === "lava" ? "#ff7a4a" : pal.water, h.kind === "lava");
          const m = new Mesh(new PlaneGeometry(sz[0], sz[2], Math.max(2, sz[0] * 3), Math.max(2, sz[2] * 3)), mat);
          m.rotation.x = -Math.PI / 2;
          m.position.set(h.pos[0] + sz[0] / 2, h.pos[1] + sz[1] - 0.1, h.pos[2] + sz[2] / 2);
          m.renderOrder = 3;
          this.group.add(m);
          this.anims.push({ obj: m, kind: "water", base: m.position.clone(), index, mat });
          break;
        }
        case "gravityPad": {
          const g = new Group();
          const col = ["#ff9f8a", "#ff9f8a", "#9fe0ff", "#9fe0ff", "#c6f59a", "#c6f59a"][h.dir ?? 3]!;
          const tile = new Mesh(new RoundedBoxGeometry(0.8, 0.08, 0.8, 2, 0.03), new MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.5, roughness: 0.5 }));
          tile.position.y = -0.46;
          g.add(tile);
          const arrows: Object3D[] = [];
          const dv = DIR_VEC[h.dir ?? 3]!;
          for (let k = 0; k < 3; k++) {
            const a = new Mesh(new ConeGeometry(0.1, 0.18, 4), new MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, toneMapped: false }));
            a.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(dv[0], dv[1], dv[2]));
            g.add(a);
            arrows.push(a);
          }
          g.position.copy(c);
          this.group.add(g);
          this.anims.push({ obj: g, kind: "pad", base: c.clone(), extra: arrows, index });
          break;
        }
        case "phaseGate": {
          const mat = shimmerMaterial("#b9a3ff");
          mat.uniforms.uAmount!.value = 1;
          const arch = new Mesh(new TorusGeometry(0.45, 0.06, 10, 32, Math.PI), new MeshStandardMaterial({ color: "#d8ccff", emissive: "#9b85ff", emissiveIntensity: 0.6 }));
          const veil = new Mesh(new PlaneGeometry(0.85, 0.9), mat);
          veil.position.y = -0.05;
          const g = new Group();
          g.add(arch, veil);
          g.position.set(c.x, c.y - 0.45, c.z);
          arch.position.y = 0.45;
          veil.position.y = 0.42;
          this.group.add(g);
          this.anims.push({ obj: g, kind: "gate", base: g.position.clone(), mat });
          break;
        }
        case "conveyor": {
          const sz = h.size ?? [1, 1, 1];
          const dv = DIR_VEC[h.dir ?? 0]!;
          const mat = new ShaderMaterial({
            uniforms: { uTime: { value: 0 }, uDir: { value: new Vector3(dv[0], dv[1], dv[2]) } },
            vertexShader: `varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
            fragmentShader: `uniform float uTime; uniform vec3 uDir; varying vec3 vW;
              void main(){ float t = dot(vW, uDir) - uTime * 6.6; float stripe = step(0.5, fract(t)); vec3 a = vec3(0.36,0.33,0.42), b = vec3(0.98,0.8,0.42);
                gl_FragColor = vec4(mix(a, b, stripe * 0.85), 1.0); }`,
          });
          const m = new Mesh(new BoxGeometry(sz[0] - 0.08, 0.09, sz[2] - 0.08), mat);
          m.position.set(h.pos[0] + sz[0] / 2, h.pos[1] + 0.03, h.pos[2] + sz[2] / 2);
          m.receiveShadow = true;
          this.group.add(m);
          this.anims.push({ obj: m, kind: "belt", base: m.position.clone(), mat });
          break;
        }
        case "creature": {
          // The Snorlump: a big sleepy fluffball. Eyes open and teeth show when it wakes.
          const g = new Group();
          const fur = new MeshStandardMaterial({ color: "#b79ad8", roughness: 0.95 });
          const body = new Mesh(new IcosahedronGeometry(0.75, 3), fur);
          body.scale.set(1.15, 0.8, 1);
          body.position.y = 0.1;
          body.castShadow = true;
          const ears: Mesh[] = [];
          for (const sx of [-1, 1]) {
            const e = new Mesh(new ConeGeometry(0.18, 0.4, 8), fur);
            e.position.set(sx * 0.45, 0.72, 0);
            e.rotation.z = -sx * 0.4;
            g.add(e);
            ears.push(e);
          }
          const eyeMat = new MeshBasicMaterial({ color: "#2a2233" });
          const eyes: Mesh[] = [];
          for (const sx of [-1, 1]) {
            const e = new Mesh(new SphereGeometry(0.1, 10, 8), eyeMat);
            e.position.set(sx * 0.3, 0.3, 0.72);
            e.scale.set(1.3, 0.15, 0.5);
            g.add(e);
            eyes.push(e);
          }
          const mouth = new Mesh(new SphereGeometry(0.2, 12, 8), new MeshBasicMaterial({ color: "#5a2340" }));
          mouth.position.set(0, 0.02, 0.74);
          mouth.scale.set(1.4, 0.1, 0.4);
          const zzz = new Mesh(new TorusGeometry(0.08, 0.025, 6, 12), new MeshBasicMaterial({ color: "#ffffff", transparent: true }));
          g.add(body, mouth, zzz);
          g.position.set(c.x, c.y - 0.5, c.z);
          this.group.add(g);
          this.anims.push({ obj: g, kind: "creature", base: g.position.clone(), index, extra: [body, eyes[0]!, eyes[1]!, mouth, zzz] });
          break;
        }
        case "teleporter": {
          const g = new Group();
          const disc = new Mesh(new CylinderGeometry(0.4, 0.42, 0.06, 24), new MeshStandardMaterial({ color: h.receiver ? "#bfe8ff" : "#ffd9f0", emissive: h.receiver ? "#5fb8ff" : "#ff8fd0", emissiveIntensity: 0.7 }));
          disc.position.y = -0.47;
          g.add(disc);
          const rings: Object3D[] = [];
          for (let k = 0; k < 3; k++) {
            const r = new Mesh(new TorusGeometry(0.34, 0.015, 6, 24), new MeshBasicMaterial({ color: h.receiver ? "#9fdcff" : "#ffb8e8", transparent: true, toneMapped: false }));
            r.rotation.x = Math.PI / 2;
            g.add(r);
            rings.push(r);
          }
          g.position.copy(c);
          this.group.add(g);
          this.anims.push({ obj: g, kind: "tele", base: c.clone(), extra: rings });
          break;
        }
      }
    });

    // Perspective links: phantom bridges that solidify when the camera lines them up.
    (level.links ?? []).forEach((l, index) => {
      const a = center(l.from).add(new Vector3(0, -0.45, 0));
      const b = center(l.to).add(new Vector3(0, -0.45, 0));
      const len = a.distanceTo(b);
      const mat = shimmerMaterial("#ffe6a8");
      const m = new Mesh(new BoxGeometry(0.7, 0.12, len, 1, 1, Math.max(2, Math.round(len * 2))), mat);
      m.position.copy(a).lerp(b, 0.5);
      m.lookAt(b);
      m.renderOrder = 4;
      const sparks = new Mesh(new IcosahedronGeometry(0.12, 1), new MeshBasicMaterial({ color: "#fff2c0", transparent: true, toneMapped: false }));
      sparks.position.copy(center(l.from));
      this.group.add(m, sparks);
      this.anims.push({ obj: m, kind: "link", base: m.position.clone(), index, mat, extra: [sparks] });
    });
  }

  /**
   * @param align per-link 0..1: how close the camera is to that link's snap angle.
   */
  update(sim: Simulation, t: number, dt: number, align: (snap: number) => number) {
    for (const a of this.anims) {
      switch (a.kind) {
        case "gem":
          a.obj.visible = !sim.collected[a.index!];
          a.obj.rotation.y = t * 1.8;
          a.obj.position.y = a.base.y + Math.sin(t * 2.2 + a.base.x) * 0.08;
          break;
        case "golden":
          a.obj.visible = !sim.collected[a.index!];
          a.extra![0]!.rotation.y = t * 0.8;
          break;
        case "water": {
          a.mat!.uniforms.uTime!.value = t;
          const top = sim.hazardHeight(a.index!);
          const h = this.level.hazards![a.index!]!;
          const target = h.pos[1] + top - 0.1;
          a.obj.position.y += (target - a.obj.position.y) * Math.min(1, dt * 2);
          break;
        }
        case "pad":
          a.extra!.forEach((ar, k) => {
            const dv = DIR_VEC[this.level.hazards![a.index!]!.dir ?? 3]!;
            const p = ((t * 0.8 + k / 3) % 1) - 0.5;
            ar.position.set(dv[0] * p * 0.7, dv[1] * p * 0.7 - (dv[1] === 0 ? 0.3 : 0), dv[2] * p * 0.7);
            ((ar as Mesh).material as MeshBasicMaterial).opacity = Math.sin((p + 0.5) * Math.PI) * 0.9;
          });
          break;
        case "gate":
          a.mat!.uniforms.uTime!.value = t;
          break;
        case "tele":
          a.extra!.forEach((r, k) => {
            const p = (t * 0.7 + k / 3) % 1;
            r.position.y = -0.45 + p * 0.9;
            r.scale.setScalar(1 - p * 0.4);
            ((r as Mesh).material as MeshBasicMaterial).opacity = Math.sin(p * Math.PI);
          });
          break;
        case "link": {
          const l = this.level.links![a.index!]!;
          const on = sim.snap === l.snap;
          const al = align(l.snap);
          const amount = on ? 0.9 + 0.1 * Math.sin(t * 3) : al > 0.6 ? (al - 0.6) * 1.2 : 0.05 * (0.5 + 0.5 * Math.sin(t * 2));
          a.mat!.uniforms.uAmount!.value += (amount - a.mat!.uniforms.uAmount!.value) * Math.min(1, dt * 6);
          a.mat!.uniforms.uTime!.value = t;
          const sp = a.extra![0]! as Mesh;
          sp.scale.setScalar(0.6 + 0.4 * Math.sin(t * 5) + al);
          (sp.material as MeshBasicMaterial).opacity = 0.3 + 0.7 * al;
          break;
        }
        case "exit":
          a.obj.rotation.y = Math.sin(t * 3) * 0.3;
          break;
        case "belt":
          a.mat!.uniforms.uTime!.value = sim.tick / 60;
          break;
        case "creature": {
          const awake = sim.creatures[a.index!]! > sim.tick;
          const [body, e1, e2, mouth, zzz] = a.extra as Mesh[];
          const breathe = awake ? 1 + Math.sin(t * 14) * 0.04 : 1 + Math.sin(t * 1.6) * 0.06;
          body!.scale.set(1.15 * breathe, 0.8 / breathe, 1 * breathe);
          const eyeY = awake ? 1.2 : 0.15;
          e1!.scale.y += (eyeY - e1!.scale.y) * Math.min(1, dt * 10);
          e2!.scale.y = e1!.scale.y;
          mouth!.scale.y += ((awake ? 1.2 : 0.1) - mouth!.scale.y) * Math.min(1, dt * 10);
          a.obj.position.y = a.base.y + (awake ? Math.abs(Math.sin(t * 10)) * 0.12 : 0);
          const zp = (t * 0.5) % 1;
          zzz!.visible = !awake;
          zzz!.position.set(0.5 + zp * 0.4, 0.9 + zp * 0.9, 0);
          zzz!.scale.setScalar(0.6 + zp);
          ((zzz as Mesh).material as MeshBasicMaterial).opacity = Math.sin(zp * Math.PI);
          break;
        }
        case "hatch": {
          const target = this.hatchOpen;
          a.extra!.forEach((d, k) => {
            const side = k === 0 ? -1 : 1;
            d.rotation.z += (side * target * 1.9 - d.rotation.z) * Math.min(1, dt * 5);
          });
          a.obj.position.y = a.base.y + Math.sin(t * 1.5) * 0.04;
          break;
        }
      }
    }
  }
}
