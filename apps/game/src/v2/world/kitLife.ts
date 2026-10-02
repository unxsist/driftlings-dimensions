import type { Object3D } from "three/webgpu";
import { settings } from "../ui/settings";
import { tickLife } from "./livingMaterials";

/**
 * The moving pieces of kit parts: a turbine's rotor, a bell in its tower, a weather vane, chimes
 * on a post, an airship's propeller, a balloon on its tether. A piece says how it moves in
 * `userData.life` (set by `assemblePart()`, world/kitCatalog.ts); `kitLife()` finds them under a
 * root and returns the frame update that moves them all. Everything holds still under reduced
 * motion (and the wind clock of world/livingMaterials.ts stops with it).
 */
export interface Life {
  /** spin: turns steadily; swing: a pendulum; vane: wanders round with the wind; bob: floats up and down. */
  kind: "spin" | "swing" | "vane" | "bob";
  /** The axis it turns or swings about (three's axes; a bob moves along y). */
  axis?: "x" | "y" | "z";
  /** Turns per second (spin), or how quick the swing (radians of phase per second). */
  speed: number;
  /** How far it swings (radians) or bobs (units). */
  amp?: number;
}

interface Mover {
  o: Object3D;
  life: Life;
  /** Where it rests (the swing's and bob's centre). */
  rest: number;
  phase: number;
}

/** Find every moving piece under `root`; the returned update moves them (and ticks the wind). */
export function kitLife(root: Object3D): (dt: number) => void {
  const movers: Mover[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const life = o.userData.life as Life | undefined;
    if (!life) return;
    const axis = life.axis ?? "y";
    const rest = life.kind === "bob" ? o.position.y : o.rotation[axis];
    // Each piece keeps its own rhythm (from where it stands, so it's the same every load).
    const phase = (Math.abs(o.matrixWorld.elements[12]! * 1.7 + o.matrixWorld.elements[14]! * 2.3) % 6.283) || movers.length * 1.3;
    movers.push({ o, life, rest, phase });
  });
  let t = 0;
  return (dt) => {
    tickLife(dt);
    if (!movers.length || settings().access.reduceMotion) return;
    t += dt;
    for (const m of movers) {
      const { kind, axis = "y", speed, amp = 0.1 } = m.life;
      const s = t * speed + m.phase;
      if (kind === "spin") m.o.rotation[axis] += dt * speed * Math.PI * 2;
      else if (kind === "swing") m.o.rotation[axis] = m.rest + Math.sin(s) * amp + Math.sin(s * 2.7) * amp * 0.25;
      else if (kind === "vane") m.o.rotation[axis] = m.rest + Math.sin(s) * amp + Math.sin(s * 0.37) * amp * 1.6;
      else m.o.position.y = m.rest + Math.sin(s) * amp;
    }
  };
}
