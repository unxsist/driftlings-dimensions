import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, MeshStandardNodeMaterial, Vector3 } from "three/webgpu";

/** A little flock circling the island. Loud things (carving, bombs) scatter them; they drift back. */
export class Birds {
  readonly group = new Group();
  private birds: { body: Mesh; wingL: Mesh; wingR: Mesh; phase: number; r: number; h: number; speed: number; scare: number; off: Vector3 }[] = [];
  private center: Vector3;

  constructor(center: Vector3, count = 9) {
    this.center = center;
    const mat = new MeshStandardNodeMaterial({ color: "#3b3246", roughness: 0.8, side: DoubleSide });
    const wing = new BufferGeometry();
    wing.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, -0.08, 0, 0, 0.1, 0.42, 0.02, -0.02]), 3));
    wing.computeVertexNormals();
    const bodyG = new BufferGeometry();
    bodyG.setAttribute("position", new BufferAttribute(new Float32Array([0, 0, 0.22, -0.05, 0, -0.1, 0.05, 0, -0.1, 0, 0.05, 0.05]), 3));
    bodyG.setIndex([0, 1, 2, 0, 3, 1, 0, 2, 3]);
    bodyG.computeVertexNormals();
    for (let i = 0; i < count; i++) {
      const g = new Group();
      const body = new Mesh(bodyG, mat);
      const wingL = new Mesh(wing, mat);
      const wingR = new Mesh(wing, mat);
      wingR.scale.x = -1;
      g.add(body, wingL, wingR);
      g.scale.setScalar(1.3);
      this.group.add(g);
      this.birds.push({ body, wingL, wingR, phase: (i / count) * Math.PI * 2 + Math.random() * 0.4, r: 16 + Math.random() * 8, h: 10 + Math.random() * 5, speed: 0.18 + Math.random() * 0.06, scare: 0, off: new Vector3() });
    }
  }

  scatter(at: Vector3) {
    for (const b of this.birds) {
      const p = b.body.parent!.position;
      if (p.distanceTo(at) < 22) b.scare = 1;
    }
  }

  update(t: number, dt: number) {
    for (const b of this.birds) {
      b.phase += dt * b.speed * (1 + b.scare * 2.5);
      b.scare = Math.max(0, b.scare - dt * 0.12);
      const g = b.body.parent!;
      const r = b.r + b.scare * 25;
      const x = this.center.x + Math.cos(b.phase) * r;
      const z = this.center.z + Math.sin(b.phase) * r * 0.75;
      const y = this.center.y + b.h + Math.sin(b.phase * 3) * 0.8 + b.scare * 18;
      const prev = g.position.clone();
      g.position.set(x, y, z);
      if (prev.lengthSq() > 0) g.lookAt(g.position.clone().add(g.position.clone().sub(prev)));
      const flap = Math.sin(t * (b.scare > 0.1 ? 22 : 9) + b.phase * 10) * 0.7;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
    }
  }
}
