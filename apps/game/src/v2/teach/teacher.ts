import type { Texture, WebGPURenderer } from "three/webgpu";
import type { DemoKey } from "@driftlings/levels3";
import { inset } from "../gfx/pipeline";
import { DemoStage, type DemoIsland } from "./demoStage";
import { DemoPlayer } from "./demoPlayer";
import type { DemoWindow } from "./demoWindow";

/**
 * The teaching demos on a page: one stage and one player, and the demo windows open on it (the
 * intro card's, the library's on top of it). Only the top window plays; the one under it takes
 * over again when the top one closes. `frame()` runs before the game's frame is drawn.
 */
export class Teacher {
  readonly stage: DemoStage;
  readonly player: DemoPlayer;
  private windows: DemoWindow[] = [];
  /** Islands built ahead (the intro card's), still to be drawn once whole (the warm-up). */
  private toWarm: DemoIsland[] = [];

  constructor(renderer: WebGPURenderer, environment?: Texture | null) {
    this.stage = new DemoStage(renderer, environment);
    this.player = new DemoPlayer(this.stage);
  }

  /** The window on top, if any. */
  get top(): DemoWindow | null {
    return this.windows[this.windows.length - 1] ?? null;
  }

  /** Build these demos now (while the level loads), to be drawn once whole in the first frame. */
  async prepare(keys: DemoKey[]): Promise<void> {
    const islands = await Promise.all(keys.map((k) => this.stage.island(k)));
    await this.player.loaded;
    this.toWarm.push(...islands);
  }

  /** A window opens on top: it plays now. */
  open(w: DemoWindow) {
    this.top?.live(false);
    this.windows.push(w);
  }

  /** A window closes: the one under it (if any) plays again. */
  close(w: DemoWindow) {
    const was = this.top;
    this.windows = this.windows.filter((x) => x !== w);
    if (was === w) {
      this.player.stop();
      inset.on.value = 0;
      this.top?.resume();
    }
  }

  /** Run and draw the top window's demo (before the game's frame). */
  frame(now: number, dt: number) {
    // The warm-up: every island built ahead, drawn once whole (behind the loading screen).
    if (this.toWarm.length) {
      const want = this.player.isl;
      for (const isl of this.toWarm.splice(0, 1)) this.player.warm(isl, now);
      if (want) this.player.warm(want, now);
      this.top?.resume();
    }
    const w = this.top;
    const shown = w ? w.track() : 0;
    if (!w || !this.player.isl) {
      inset.on.value = 0;
      return;
    }
    this.player.update(now, dt);
    inset.on.value = this.player.drawn ? shown : 0;
    w.live(this.player.drawn && shown > 0);
  }

  dispose() {
    for (const w of [...this.windows]) w.dispose();
    this.windows = [];
    inset.on.value = 0;
    this.stage.dispose();
  }
}
