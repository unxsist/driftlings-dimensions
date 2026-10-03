import type { Object3D } from "three/webgpu";
import { settings } from "../ui/settings";

/**
 * The moving pieces of kit parts: a turbine's rotor, a bell in its tower, a weather vane, chimes
 * on a post, an airship's propeller, a balloon on its tether. A piece says how it moves in
 * `userData.motion` (set by `assemblePart()`, world/kitCatalog.ts); `kitMovers()` finds them under
 * a root and returns the frame update that moves them all. They're whole objects turning on a
 * pivot, so they stay out of the static batches (`userData.dynamic`); what only sways or flutters
 * is done in the vertex shader instead (world/kitLife.ts). Everything holds still under reduced
 * motion.
 */
export interface PieceMotion {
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
  motion: PieceMotion;
  /** Where it rests (the swing's and bob's centre). */
  rest: number;
  phase: number;
}

/** Find every moving piece under `root`; the returned update moves them. */
export function kitMovers(root: Object3D): (dt: number) => void {
  const movers: Mover[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const motion = o.userData.motion as PieceMotion | undefined;
    if (!motion) return;
    const axis = motion.axis ?? "y";
    const rest = motion.kind === "bob" ? o.position.y : o.rotation[axis];
    // Each piece keeps its own rhythm (from where it stands, so it's the same every load).
    const phase = (Math.abs(o.matrixWorld.elements[12]! * 1.7 + o.matrixWorld.elements[14]! * 2.3) % 6.283) || movers.length * 1.3;
    movers.push({ o, motion, rest, phase });
  });
  let t = 0;
  return (dt) => {
    if (!movers.length || settings().access.reduceMotion) return;
    t += dt;
    for (const m of movers) {
      const { kind, axis = "y", speed, amp = 0.1 } = m.motion;
      const s = t * speed + m.phase;
      if (kind === "spin") m.o.rotation[axis] += dt * speed * Math.PI * 2;
      else if (kind === "swing") m.o.rotation[axis] = m.rest + Math.sin(s) * amp + Math.sin(s * 2.7) * amp * 0.25;
      else if (kind === "vane") m.o.rotation[axis] = m.rest + Math.sin(s) * amp + Math.sin(s * 0.37) * amp * 1.6;
      else m.o.position.y = m.rest + Math.sin(s) * amp;
    }
  };
}
