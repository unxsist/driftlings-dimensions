import { Color, Group, Vector3 } from "three/webgpu";
import { settings } from "../ui/settings";
import { loadCritters } from "./critters/kit";
import { Herd } from "./critters/herd";

/**
 * A few swifts circling high over the island (one instanced draw, the critter kit's swift): the
 * open-sky day worlds have three (theme.swifts), the cave, the night forest and the cove none.
 * Loud things (carving, bombs) scatter them; they drift back. Still under reduced motion.
 */
export class Birds {
  readonly group = new Group();
  private herd: Herd | null = null;
  private birds: { phase: number; r: number; h: number; speed: number; scare: number; px: number; pz: number; py: number }[] = [];
  private center: Vector3;

  constructor(center: Vector3, count = 3) {
    this.center = center;
    this.group.name = "birds";
    for (let i = 0; i < count; i++) {
      this.birds.push({ phase: (i / count) * Math.PI * 2 + Math.random() * 0.4, r: 16 + Math.random() * 8, h: 10 + Math.random() * 5, speed: 0.18 + Math.random() * 0.06, scare: 0, px: 0, pz: 0, py: 0 });
    }
    if (!count) return;
    void loadCritters().then((kit) => {
      const swift = kit.get("swift");
      if (!swift) return;
      this.herd = new Herd(swift, count, false);
      const tints = [new Color("#4e3266"), new Color("#3a3a7a"), new Color("#5a3a6a")];
      for (let i = 0; i < count; i++) this.herd.tint(i, tints[i % 3]!);
      this.group.add(this.herd.mesh);
      this.update(0, 0);
    });
  }

  scatter(at: Vector3) {
    for (const b of this.birds) if (Math.hypot(b.px - at.x, b.py - at.y, b.pz - at.z) < 22) b.scare = 1;
  }

  update(t: number, dt: number) {
    const h = this.herd;
    if (!h) return;
    if (settings().access.reduceMotion && t > 0) return;
    this.birds.forEach((b, i) => {
      b.phase += dt * b.speed * (1 + b.scare * 2.5);
      b.scare = Math.max(0, b.scare - dt * 0.12);
      const r = b.r + b.scare * 25;
      const x = this.center.x + Math.cos(b.phase) * r;
      const z = this.center.z + Math.sin(b.phase) * r * 0.75;
      const y = this.center.y + b.h + Math.sin(b.phase * 3) * 0.8 + b.scare * 18;
      const yaw = dt > 0 ? Math.atan2(x - b.px, z - b.pz) : 0;
      b.px = x;
      b.py = y;
      b.pz = z;
      h.place(i, x, y, z, 3.2, yaw, 0, -0.25);
      const glide = Math.sin(t * 0.5 + i * 1.7) > 0.4 && b.scare < 0.1;
      h.pose(i, 0, 0, glide ? 0.1 : Math.sin(t * (b.scare > 0.1 ? 22 : 9) + b.phase * 10) * 0.8, 0);
    });
    h.commit();
  }
}
