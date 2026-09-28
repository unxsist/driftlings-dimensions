import {
  CanvasTexture, Color, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial,
  PlaneGeometry, Quaternion, Sprite, SpriteMaterial, Vector3,
} from "three";

interface P {
  pos: Vector3;
  vel: Vector3;
  rot: number;
  spin: number;
  life: number;
  max: number;
  size: number;
  color: Color;
  kind: 0 | 1 | 2;
  gravity: number;
  drag: number;
}

const MAX = 900;

function ghostTexture(): CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 80;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(255,255,255,0.95)";
  g.beginPath();
  g.moveTo(10, 40);
  g.arc(32, 32, 22, Math.PI, 0);
  g.lineTo(54, 66);
  for (let k = 0; k < 4; k++) g.quadraticCurveTo(54 - k * 11 - 5.5, 58, 54 - (k + 1) * 11, 66);
  g.closePath();
  g.fill();
  g.fillStyle = "#3a3a4a";
  g.beginPath();
  g.ellipse(25, 34, 3, 4.5, 0, 0, Math.PI * 2);
  g.ellipse(39, 34, 3, 4.5, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "rgba(255,150,170,0.6)";
  g.beginPath();
  g.ellipse(20, 42, 4, 2.5, 0, 0, Math.PI * 2);
  g.ellipse(44, 42, 4, 2.5, 0, 0, Math.PI * 2);
  g.fill();
  return new CanvasTexture(c);
}

/**
 * Pooled particles: confetti (flat spinning quads), puffs (soft blobs), and sparkles (glowing bits).
 * Plus a handful of floating "ghost" sprites that wave goodbye when a lemming is lost.
 */
export class Particles {
  readonly group = new Group();
  private pool: P[] = [];
  private confetti: InstancedMesh;
  private puffs: InstancedMesh;
  private sparks: InstancedMesh;
  private ghosts: { s: Sprite; t: number; x: number }[] = [];
  private ghostMat: SpriteMaterial;
  private m = new Matrix4();
  private q = new Quaternion();
  private s = new Vector3();
  private axis = new Vector3(0.3, 1, 0.5).normalize();
  reducedMotion = false;

  constructor() {
    const mk = (geo: THREE_GEO, mat: MeshBasicMaterial | MeshStandardMaterial) => {
      const im = new InstancedMesh(geo, mat, MAX);
      im.instanceMatrix.setUsage(DynamicDrawUsage);
      im.frustumCulled = false;
      im.count = 0;
      this.group.add(im);
      return im;
    };
    this.confetti = mk(new PlaneGeometry(0.09, 0.05), new MeshStandardMaterial({ side: 2, roughness: 0.6 }));
    this.puffs = mk(new IcosahedronGeometry(0.12, 1), new MeshStandardMaterial({ roughness: 1, transparent: true, opacity: 0.9 }));
    this.sparks = mk(new IcosahedronGeometry(0.035, 0), new MeshBasicMaterial({ toneMapped: false }));
    this.ghostMat = new SpriteMaterial({ map: ghostTexture(), transparent: true, depthWrite: false });
  }

  private spawn(kind: 0 | 1 | 2, pos: Vector3, vel: Vector3, color: Color | string, life: number, size = 1, gravity = -6, drag = 1.5) {
    if (this.pool.length >= MAX) this.pool.shift();
    this.pool.push({ pos: pos.clone(), vel, rot: Math.random() * 6, spin: (Math.random() - 0.5) * 16, life, max: life, size, color: new Color(color), kind, gravity, drag });
  }

  /** Cute death: a confetti poof and a little ghost that floats up and waves. */
  poof(at: Vector3, colors: string[]) {
    const n = this.reducedMotion ? 12 : 30;
    for (let k = 0; k < n; k++) {
      const v = new Vector3((Math.random() - 0.5) * 3, Math.random() * 3 + 1.5, (Math.random() - 0.5) * 3);
      this.spawn(0, at, v, colors[k % colors.length]!, 1.2 + Math.random() * 0.8, 1, -5, 1.8);
    }
    for (let k = 0; k < 8; k++) {
      const v = new Vector3((Math.random() - 0.5) * 1.2, Math.random() * 0.8, (Math.random() - 0.5) * 1.2);
      this.spawn(1, at, v, "#ffffff", 0.7 + Math.random() * 0.3, 1 + Math.random(), 0.5, 3);
    }
    const s = new Sprite(this.ghostMat.clone());
    s.scale.set(0.42, 0.52, 1);
    s.position.copy(at);
    s.renderOrder = 15;
    this.group.add(s);
    this.ghosts.push({ s, t: 0, x: at.x });
  }

  dust(at: Vector3, color: string, n = 6, spread = 0.6) {
    for (let k = 0; k < n; k++) {
      const v = new Vector3((Math.random() - 0.5) * spread * 2, Math.random() * spread + 0.2, (Math.random() - 0.5) * spread * 2);
      this.spawn(1, at, v, color, 0.5 + Math.random() * 0.4, 0.6 + Math.random() * 0.6, -1.5, 2.5);
    }
  }

  sparkle(at: Vector3, color: string, n = 14, speed = 2) {
    for (let k = 0; k < n; k++) {
      const v = new Vector3((Math.random() - 0.5), Math.random() * 0.8 + 0.2, (Math.random() - 0.5)).normalize().multiplyScalar(speed * (0.4 + Math.random()));
      this.spawn(2, at, v, color, 0.6 + Math.random() * 0.6, 1, -2, 2);
    }
  }

  confettiBurst(at: Vector3, colors: string[], n = 60, speed = 5) {
    for (let k = 0; k < n; k++) {
      const v = new Vector3((Math.random() - 0.5) * speed, Math.random() * speed + 2, (Math.random() - 0.5) * speed);
      this.spawn(0, at, v, colors[k % colors.length]!, 2 + Math.random() * 1.5, 1.2, -4, 1.2);
    }
  }

  explosion(at: Vector3, colors: string[]) {
    this.confettiBurst(at, colors, 40, 6);
    for (let k = 0; k < 16; k++) {
      const v = new Vector3((Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3);
      this.spawn(1, at, v, "#fff4e8", 0.9 + Math.random() * 0.5, 1.5 + Math.random() * 1.5, 0.3, 2.2);
    }
    this.sparkle(at, "#ffd38a", 20, 4);
  }

  update(dt: number) {
    const lists = [this.confetti, this.puffs, this.sparks];
    const counts = [0, 0, 0];
    const alive: P[] = [];
    for (const p of this.pool) {
      p.life -= dt;
      if (p.life <= 0) continue;
      alive.push(p);
      p.vel.y += p.gravity * dt;
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      if (p.kind === 0) {
        p.vel.x += Math.sin(p.life * 7 + p.rot) * dt * 2;
      }
      p.pos.addScaledVector(p.vel, dt);
      p.rot += p.spin * dt;
      const f = p.life / p.max;
      const sz = p.kind === 1 ? p.size * (0.5 + (1 - f) * 1.2) * Math.min(1, f * 3) : p.kind === 2 ? p.size * Math.min(1, f * 2) : p.size;
      this.q.setFromAxisAngle(this.axis, p.rot);
      this.s.set(sz, sz, sz);
      this.m.compose(p.pos, this.q, this.s);
      const im = lists[p.kind]!;
      const k = counts[p.kind]!++;
      im.setMatrixAt(k, this.m);
      im.setColorAt(k, p.color);
    }
    this.pool = alive;
    lists.forEach((im, k) => {
      im.count = counts[k]!;
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    });
    this.ghosts = this.ghosts.filter((g) => {
      g.t += dt;
      const life = 2.4;
      if (g.t > life) {
        this.group.remove(g.s);
        g.s.material.dispose();
        return false;
      }
      g.s.position.y += dt * 0.7;
      g.s.position.x = g.x + Math.sin(g.t * 5) * 0.08;
      g.s.material.rotation = Math.sin(g.t * 9) * 0.25;
      g.s.material.opacity = Math.min(1, g.t * 4) * Math.min(1, (life - g.t) * 1.5);
      return true;
    });
  }
}

type THREE_GEO = PlaneGeometry | IcosahedronGeometry;
