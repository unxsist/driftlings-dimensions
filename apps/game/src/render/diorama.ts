import {
  Color, DirectionalLight, Fog, Group, HemisphereLight, Matrix4, Quaternion, Scene, Vector2, Vector3,
} from "three";
import { COMBO_WINDOW, DIR_VEC, DeathCause, Dir, LState, Mat, type Level, type SimEvent } from "@lr/sim";
import { audio, type Vec3 } from "../audio";
import type { Session } from "../game/session";
import { Ambient } from "./ambient";
import { CameraRig } from "./camera";
import { Entities } from "./entities";
import { Foliage } from "./foliage";
import { LEMMING_COLORS } from "./lemmingParts";
import { LemmingView } from "./lemmings";
import { TIMES, palette, type Lighting, type Palette } from "./palette";
import { Particles } from "./particles";
import { Sky } from "./sky";
import type { PostLook, View } from "./stage";
import { Terrain } from "./terrain";

const CONFETTI = ["#ff9fb3", "#ffd36b", "#9fe0ff", "#b9f59a", "#c9b6ff", "#ffffff"];

export interface DioramaOptions {
  hat?: string | null;
  reducedMotion?: boolean;
  calm?: boolean;
  tod?: Level["tod"];
  accessiblePhases?: boolean;
}

/** A playable level rendered as a tilt-shift diorama. Implements the stage's View. */
export class Diorama implements View {
  readonly scene = new Scene();
  readonly rig: CameraRig;
  readonly root = new Group();
  readonly session: Session;
  readonly pal: Palette;
  light: Lighting;
  look: PostLook;
  private sun: DirectionalLight;
  private hemi: HemisphereLight;
  private sky: Sky;
  private terrain: Terrain;
  readonly lemmings: LemmingView;
  private entities: Entities;
  private foliage: Foliage;
  private ambient: Ambient;
  readonly particles: Particles;
  private rootGoal = new Quaternion();
  private followGravity = false;
  viewPhase = 0;
  mouse = new Vector2(-10, -10);
  private hoverScreen = new Vector2();
  t = 0;
  private opts: DioramaOptions;
  onWorldEvent: (label: string) => void = () => {};
  onCombo: (n: number) => void = () => {};
  private lastExitTick = -999;
  private chain = 0;

  constructor(session: Session, opts: DioramaOptions = {}) {
    this.session = session;
    this.opts = opts;
    const level = session.level;
    this.pal = palette(level.world);
    this.light = TIMES[opts.tod ?? level.tod ?? "golden"];
    this.look = { saturation: this.pal.saturation, contrast: this.pal.contrast, vignette: this.pal.vignette, bloom: this.pal.bloom + (this.light.night ? 0.4 : 0), grain: 0.08 };
    this.rig = new CameraRig(window.innerWidth / window.innerHeight);
    this.rig.frame(level.size);
    this.rig.onSnap = (s) => {
      session.snap(s);
      audio.sfx("uiClick", { pitch: 0.8 });
    };

    const s = this.scene;
    s.fog = new Fog(new Color(this.pal.fog).multiply(new Color(this.light.skyTint)), 60, 260);
    this.hemi = new HemisphereLight(this.pal.hemiSky, this.pal.hemiGround, this.light.hemiIntensity);
    this.sun = new DirectionalLight(this.light.sunColor, this.light.sunIntensity);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 4;
    const ext = Math.max(...level.size) * 0.85;
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -ext;
    sc.right = sc.top = ext;
    sc.near = 1;
    sc.far = ext * 5;
    const center = new Vector3(level.size[0] / 2, level.size[1] / 3, level.size[2] / 2);
    const sd = new Vector3(...this.light.sunDir).normalize();
    this.sun.position.copy(center).addScaledVector(sd, ext * 2.2);
    this.sun.target.position.copy(center);
    s.add(this.hemi, this.sun, this.sun.target);

    this.sky = new Sky(this.pal, this.light);
    s.add(this.sky.mesh);

    // The root is the island itself: world "rotate" events spin it so the new down points down.
    this.root.position.copy(center);
    const inner = new Group();
    inner.position.copy(center).multiplyScalar(-1);
    this.root.add(inner);
    s.add(this.root);

    this.terrain = new Terrain(this.pal);
    this.terrain.setAccessible(!!opts.accessiblePhases);
    this.lemmings = new LemmingView(opts.hat ?? null);
    this.entities = new Entities(level, this.pal, this.light, this.lemmings.geo);
    this.foliage = new Foliage(level, this.pal);
    this.particles = new Particles();
    this.particles.reducedMotion = !!opts.reducedMotion;
    if (session.ghost2) {
      this.ghostView = new LemmingView(null, true);
      inner.add(this.ghostView.group);
    }
    inner.add(this.terrain.group, this.lemmings.group, this.entities.group, this.foliage.group, this.particles.group);
    this.inner = inner;
    this.ambient = new Ambient(level, this.pal, this.light, !!opts.reducedMotion);
    s.add(this.ambient.group);

    this.terrain.rebuild(session.sim.grid);
    this.foliage.rebuild(session.sim.grid);
    session.sim.grid.takeDirty();

    session.onEvents = (ev) => this.handle(ev);
    session.onReset = () => {
      this.terrain.rebuild(session.sim.grid);
      this.foliage.rebuild(session.sim.grid);
      session.sim.grid.takeDirty();
      audio.sfx("rewind");
    };
  }

  private inner: Group;
  private ghostView: LemmingView | null = null;

  get camera() {
    return this.rig.camera;
  }

  get hasPhases(): boolean {
    return this.terrain.hasPhases();
  }

  setViewPhase(p: number) {
    this.viewPhase = p;
    this.terrain.setViewPhase(p);
    this.lemmings.viewPhase = p;
    audio.sfx("shift", { pitch: p ? 1.2 : 0.9 });
  }

  setAccessible(on: boolean) {
    this.terrain.setAccessible(on);
  }

  toggleFollowGravity() {
    this.followGravity = !this.followGravity;
    return this.followGravity;
  }

  /** Convert a lemming's local feet position to world space (the root may be rotated). */
  toWorld(v: Vector3): Vector3 {
    return this.inner.localToWorld(v.clone());
  }

  private cellWorld(p: readonly number[]): Vector3 {
    return this.toWorld(new Vector3(p[0]! + 0.5, p[1]! + 0.5, p[2]! + 0.5));
  }

  private at(p: readonly number[]): Vec3 {
    return [p[0]! + 0.5, p[1]! + 0.5, p[2]! + 0.5];
  }

  private handle(events: SimEvent[]) {
    const sim = this.session.sim;
    const L = sim.lem;
    const lp = (i: number): [number, number, number] => [L.x[i]!, L.y[i]!, L.z[i]!];
    let dirty = false;
    for (const e of events) {
      switch (e.t) {
        case "spawn":
          this.entities.hatchOpen = 1;
          if (e.id === 0) audio.sfx("spawnDoor");
          audio.voice(e.id % 3 === 0 ? "letsgo" : "hup", { pos: this.at(lp(e.id)), seed: e.id });
          break;
        case "saved": {
          const p = new Vector3(...this.at(lp(e.id)));
          this.chain = e.tick - this.lastExitTick <= COMBO_WINDOW ? this.chain + 1 : 1;
          this.lastExitTick = e.tick;
          this.particles.sparkle(p, e.secret ? "#c9b6ff" : "#ffe08a", 10, 2);
          audio.sfx("exitSaved", { pos: this.at(lp(e.id)), pitch: 1 + Math.min(12, this.chain - 1) * 0.06 });
          if (e.id % 4 === 0) audio.voice("yay", { pos: this.at(lp(e.id)), seed: e.id });
          this.lemmings.react(p, 5, 2, this.t);
          if (this.chain > 1) this.onCombo(this.chain);
          if (e.secret) audio.stinger("secret");
          break;
        }
        case "death": {
          const pos = lp(e.id);
          const v = new Vector3(...this.at(pos));
          const g = DIR_VEC[L.gravity[e.id]!]!;
          if (e.cause === DeathCause.FELL_OUT) {
            audio.voice("ohno", { pos: this.at(pos), seed: e.id });
            break;
          }
          if (e.cause !== DeathCause.EXPLODED) {
            v.x += g[0] * 0.3;
            v.y += g[1] * 0.3;
            v.z += g[2] * 0.3;
            this.particles.poof(v, [LEMMING_COLORS.body, LEMMING_COLORS.hair, "#ffffff", "#ffd1dc"]);
            audio.sfx(e.cause === DeathCause.WATER ? "water" : "splatPoof", { pos: this.at(pos) });
            audio.voice("ohno", { pos: this.at(pos), seed: e.id });
          }
          this.lemmings.react(v, 6, 1, this.t);
          break;
        }
        case "assign":
          audio.sfx("assign", { pos: this.at(lp(e.id)) });
          if (e.skill === "blocker") audio.sfx("blockerPlant", { pos: this.at(lp(e.id)) });
          if (e.skill === "bomber") audio.voice("hmm", { seed: e.id });
          this.particles.sparkle(new Vector3(...this.at(lp(e.id))), "#fff4c2", 8, 1.2);
          break;
        case "explode": {
          const v = new Vector3(...this.at(e.pos));
          this.particles.explosion(v, CONFETTI);
          audio.sfx("explode", { pos: this.at(e.pos) });
          if (!this.opts.calm) this.rig.kick(0.35);
          this.ambient.scare(v);
          this.lemmings.react(v, 7, 1, this.t);
          break;
        }
        case "brick":
          audio.sfx("brick", { pos: this.at(e.pos) });
          this.particles.dust(new Vector3(...this.at(e.pos)), this.pal.brick, 3, 0.3);
          dirty = true;
          break;
        case "carve": {
          const m = sim.grid.get(e.pos[0], e.pos[1], e.pos[2]);
          void m;
          this.particles.dust(new Vector3(...this.at(e.pos)), this.pal.earth, 6, 0.7);
          audio.sfx(L.state[e.id] === LState.BASH ? "bash" : "dig", { pos: this.at(e.pos) });
          dirty = true;
          break;
        }
        case "land":
          this.lemmings.onLand(e.id, e.height);
          if (e.height > 1) {
            audio.sfx("land", { pos: this.at(lp(e.id)) });
            this.particles.dust(this.lemmings.worldPos(e.id)?.clone() ?? new Vector3(...this.at(lp(e.id))), "#ffffff", 4, 0.4);
          }
          if (e.height > 3 && L.flags[e.id]! & 2) audio.voice("wheee", { seed: e.id });
          break;
        case "turn":
          if (L.state[e.id] === LState.BLOCK) audio.sfx("signpost", { pos: this.at(lp(e.id)) });
          break;
        case "shift":
          audio.sfx("shift", { pos: this.at(lp(e.id)) });
          this.particles.sparkle(new Vector3(...this.at(lp(e.id))), "#c9b6ff", 12, 1.5);
          break;
        case "gravity":
          audio.sfx("gravityFlip", { pos: this.at(lp(e.id)) });
          break;
        case "link":
          audio.sfx("perspectiveAlign", { pos: this.at(lp(e.id)) });
          this.particles.sparkle(new Vector3(...this.at(lp(e.id))), "#ffe6a8", 10, 1.5);
          break;
        case "teleport":
          audio.sfx("teleport", { pos: this.at(lp(e.id)) });
          this.particles.sparkle(new Vector3(...this.at(lp(e.id))), "#ffb8e8", 14, 2);
          break;
        case "collect": {
          const h = this.session.level.hazards![e.hazard]!;
          const v = new Vector3(...this.at(h.pos));
          this.particles.sparkle(v, e.golden ? "#ffcf5a" : "#8ff0ff", 24, 3);
          audio.sfx(e.golden ? "collectGolden" : "collectGem", { pos: this.at(h.pos) });
          break;
        }
        case "crumble":
          this.particles.dust(new Vector3(...this.at(e.pos)), "#e2cfae", 10, 0.8);
          audio.sfx("dig", { pos: this.at(e.pos), pitch: 1.4 });
          dirty = true;
          break;
        case "creature": {
          const h = this.session.level.hazards![e.hazard]!;
          audio.sfx(e.awake ? "nuke" : "pause", { pos: this.at(h.pos), pitch: e.awake ? 0.6 : 0.8 });
          if (e.awake) this.onWorldEvent("The Snorlump wakes up!");
          break;
        }
        case "eaten":
          audio.sfx("bash", { pos: this.at(lp(e.id)), pitch: 0.7 });
          break;
        case "world": {
          const ev = this.session.level.events![e.index]!;
          this.onWorldEvent(ev.label ?? "The world shifts!");
          if (ev.kind === "rotate") {
            audio.sfx("worldRotate");
            if (!this.opts.calm) this.rig.kick(0.25);
          } else {
            audio.stinger("worldEvent");
          }
          if (ev.kind !== "rotate") dirty = true;
          break;
        }
      }
    }
    if (dirty || sim.grid.takeDirty().length) {
      sim.grid.takeDirty();
      this.terrain.rebuild(sim.grid);
      this.foliage.rebuild(sim.grid);
    }
  }

  /** Nearest lemming to the mouse on screen, preferring ones the skill can be applied to. */
  pick(skillOk: (i: number) => boolean): number {
    const sim = this.session.sim;
    const w = window.innerWidth, h = window.innerHeight;
    const mx = (this.mouse.x * 0.5 + 0.5) * w, my = (-this.mouse.y * 0.5 + 0.5) * h;
    let best = -1, bestD = 44 * 44, bestOk = false;
    const v = new Vector3();
    for (let i = 0; i < sim.stats.spawned; i++) {
      const p = this.lemmings.worldPos(i);
      if (!p) continue;
      const s = sim.lem.state[i]!;
      if (s === LState.DEAD || s === LState.SAVED || s === LState.EXITING) continue;
      v.copy(this.toWorld(p)).project(this.camera);
      if (v.z > 1) continue;
      const sx = (v.x * 0.5 + 0.5) * w, sy = (-v.y * 0.5 + 0.5) * h;
      const d = (sx - mx) ** 2 + (sy - my) ** 2;
      const ok = skillOk(i);
      if (d < bestD * (ok ? 1 : 0.4) || (ok && !bestOk && d < 44 * 44)) {
        if (ok || !bestOk) {
          best = i;
          bestD = d;
          bestOk = ok;
        }
      }
    }
    if (best >= 0) {
      const p = this.toWorld(this.lemmings.worldPos(best)!).project(this.camera);
      this.hoverScreen.set(p.x, p.y);
    }
    return best;
  }

  focus() {
    const paused = this.session.paused;
    const zoomOut = Math.min(1, Math.max(0, (this.rig.distance - 20) / 40));
    let offset = 0;
    if (this.lemmings.hovered >= 0) offset = this.hoverScreen.y * 0.5;
    else offset = this.mouse.y > -2 ? this.mouse.y * 0.25 : 0;
    return { offset, area: paused ? 0 : 1 - zoomOut };
  }

  update(dt: number, t: number) {
    this.t = t;
    this.session.update(dt);
    const sim = this.session.sim;
    this.rig.update(dt);

    // Island rotation: follow the world's gravity (rotate events) or the selected lemming's.
    let g: Dir = sim.worldGravity >= 0 ? (sim.worldGravity as Dir) : Dir.NY;
    const sel = this.lemmings.selected;
    if (this.followGravity && sel >= 0 && sel < sim.stats.spawned) g = sim.lem.gravity[sel]! as Dir;
    const gv = DIR_VEC[g]!;
    this.rootGoal.setFromUnitVectors(new Vector3(gv[0], gv[1], gv[2]), new Vector3(0, -1, 0));
    this.root.quaternion.slerp(this.rootGoal, 1 - Math.exp(-dt * (this.opts.reducedMotion ? 20 : 1.6)));

    this.lemmings.update(sim, this.session.renderTick, t, dt, this.camera);
    if (this.ghostView && this.session.ghost2) this.ghostView.update(this.session.ghost2, this.session.ghost2.tick + this.session.alpha, t, dt, this.camera);
    const near: Vector3[] = [];
    for (let i = 0; i < sim.stats.spawned && near.length < 32; i++) {
      const p = this.lemmings.worldPos(i);
      if (p) near.push(p);
    }
    Foliage.setLemmings(near);
    this.entities.update(sim, t, dt, (snap) => this.rig.alignment(snap));
    this.terrain.update(t);
    this.particles.update(dt);
    this.ambient.update(t, dt);
    this.sky.update(t, this.ambient.flash);
    this.sun.intensity = this.light.sunIntensity + this.ambient.flash * 3;
    windTime(t);

    const c = this.camera;
    const fwd = new Vector3();
    c.getWorldDirection(fwd);
    audio.setListener([c.position.x, c.position.y, c.position.z], [fwd.x, fwd.y, fwd.z], [0, 1, 0]);
  }

  /** Danger heuristic for adaptive music: lemmings falling or near a drop. */
  danger(): number {
    const sim = this.session.sim;
    let falling = 0, alive = 0;
    for (let i = 0; i < sim.stats.spawned; i++) {
      const s = sim.lem.state[i]!;
      if (s === LState.DEAD || s === LState.SAVED) continue;
      alive++;
      if (s === LState.FALL && sim.lem.fall[i]! > 3) falling++;
      if (sim.lem.fuse[i]! >= 0) falling += 0.5;
    }
    return alive ? Math.min(1, falling / Math.max(2, alive * 0.4)) : 0;
  }

  dispose() {
    this.scene.traverse((o) => {
      const m = o as unknown as { geometry?: { dispose(): void } };
      m.geometry?.dispose();
    });
  }
}

import { windUniforms } from "./foliage";
function windTime(t: number) {
  windUniforms.uTime.value = t;
}

export { Mat, Matrix4 };
