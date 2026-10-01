import { Vector2 } from "three/webgpu";
import { FreeCam } from "../gfx/freeCam";
import { TwoFinger } from "../gfx/twoFinger";
import type { World } from "../world/world";
import type { WorldDef } from "../world/worldDefs";

/** A pointer's screen position in normalised device coordinates (-1 … 1, y up). */
export const toNdc = (e: { clientX: number; clientY: number }) => new Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);

/**
 * The page's camera and gestures, shared by whatever runs on the island (a play session, the
 * editor): the free camera, the wheel, and two-finger pinch, pan and twist. A one-finger drag
 * and taps are the session's own (it calls the camera's pointer methods).
 */
export class PlayControls {
  readonly cam: FreeCam;
  readonly twoFinger: TwoFinger;
  /** A second finger landed: whoever handles single pointers drops what it was doing. */
  onGesture: (() => void) | null = null;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly world: World,
    def: WorldDef,
    /** The settings gate (ui/applySettings.ts): re-applies the audio mix once sound starts. */
    readonly gate: { audio(): void },
  ) {
    this.cam = new FreeCam(world.rig, { heightAt: def.heightAt, bounds: { x0: 2, x1: def.size[0] - 2, z0: 2, z1: def.size[2] - 2 } });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    this.twoFinger = new TwoFinger(canvas, {
      start: () => {
        this.cam.cancelDrag();
        this.onGesture?.();
      },
      pinch: (k) => this.cam.pinch(k),
      pan: (dx, dy) => this.cam.panScreen(dx, dy),
      turn: (da) => this.cam.twist(da),
    });
    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.cam.wheel(e, world.pickGround(toNdc(e)));
    }, { passive: false });
  }
}
