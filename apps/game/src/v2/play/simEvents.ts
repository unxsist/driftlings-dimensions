import { Vector3 } from "three/webgpu";
import { Cause, blastPoint, departDirOf, edgeLen, edgePoint, type PathLevel, type PathSim, type SimEvent } from "@driftlings/pathsim";
import { headingOf, type PathView } from "../path/pathView";
import { audio } from "../audio";
import { settings } from "../ui/settings";
import { t } from "../i18n";
import type { World } from "../world/world";
import type { Planks } from "../world/levelProps";
import type { SimDriftlings } from "../actors/simDriftlings";
import type { LanternHud } from "../hud/lanternHud";
import type { LinkProps } from "../path/linkProps";
import type { stageLevel } from "../path/stage";
import type { Carve, GroundProbe } from "../terrain/groundProbe";

const Q = 1024;
const wv = (p: [number, number, number]) => new Vector3(p[0] / Q, p[1] / Q, p[2] / Q);
const at = (v: Vector3): [number, number, number] => [v.x, v.y, v.z];
/** A sphere carved into the terrain (brush units: 64 per world unit). */
const sphere = (p: Vector3, r: number) => ({ op: "sphere", x: Math.round(p.x * 64), y: Math.round(p.y * 64), z: Math.round(p.z * 64), r: Math.round(r * 64), rough: 0 });

/** What the simulation's events play on. */
export interface EventStage {
  world: World;
  level: PathLevel;
  planks: Planks;
  homes: Awaited<ReturnType<typeof stageLevel>>["homes"];
  entrance: Awaited<ReturnType<typeof stageLevel>>["entrance"];
  driftlings: SimDriftlings;
  hud: LanternHud;
  links: LinkProps;
  readonly sim: PathSim;
  readonly view: PathView;
  /** Where the drawn island is solid (the carves join it once drawn). */
  readonly ground: GroundProbe | null;
}

/** The simulation's events, played out: terrain carved, planks laid, bursts, sounds, banners. */
export class SimEvents {
  /** Driftlings home in quick succession (for "three in a row!"). */
  private chain = 0;
  private lastExit = -999;
  /** The hint about high water has been given (once a run). */
  private toldTide = false;

  constructor(private s: EventStage) {}

  /** A fresh run: no chain going. */
  reset() {
    this.chain = 0;
    this.lastExit = -999;
    this.toldTide = false;
  }

  /** A rewind: the chain starts again. */
  breakChain() {
    this.chain = 0;
  }

  /** The tide's rule, the first time the water stops someone (after any hint still showing). */
  private tellTide() {
    this.toldTide = true;
    this.s.hud.hint(t("play.tideIn"), 3600, { after: true });
  }

  private lemWorld(i: number) {
    return new Vector3(...this.s.view.pos(i));
  }

  /** Terrain and planks for link work (also used to rebuild after a rewind). */
  terrainFor(e: SimEvent, brushes: unknown[], quiet: boolean) {
    const { world, level, planks } = this.s;
    if (e.t === "work") {
      const p = wv(e.pos);
      if (e.kind === "bridge") {
        const E = level.edges[e.edge]!;
        const [dx, , dz] = departDirOf(E);
        planks.add(e.pos, headingOf(dx, dz), quiet);
      } else if (e.kind === "tunnel") {
        // Floored at the path (a bore any lower leaves walkers floating over its floor).
        const b = sphere(p.clone().add(new Vector3(0, 1.08, 0)), 1.12);
        brushes.push(b);
        world.grass.addHole(p, 1.2);
      } else if (e.kind === "dig") {
        // A shaft just wide enough for a Driftling (a wider one opened under the paths beside it),
        // floored where the digger stands (no pit below where it comes out).
        brushes.push({ ...sphere(p.clone().add(new Vector3(0, 0.74, 0)), 0.78), hole: 1 });
        world.grass.addHole(p, 1);
      }
    } else if (e.t === "explode") {
      const p = wv(e.pos);
      // A shallow crater where it went off, and a breach through each wall it opened: the walls are
      // cracked sandstone, which only a smashing blast breaks (a plain carve leaves it standing, and
      // the Driftlings walked through a wall that was still drawn).
      brushes.push(sphere(p.clone().add(new Vector3(0, 1.0, 0)), 1.6));
      for (const k of e.opened) {
        const m = wv(blastPoint(level.edges[k]!));
        brushes.push({ ...sphere(m.clone().add(new Vector3(0, 1.6, 0)), 2.2), smash: 1 });
      }
      world.grass.addHole(p, 1.8);
    }
  }

  handle(events: SimEvent[]) {
    const { world, level, entrance, homes, driftlings, hud, links, sim } = this.s;
    const rig = world.rig;
    const brushes: unknown[] = [];
    for (const e of events) {
      this.terrainFor(e, brushes, false);
      switch (e.t) {
        case "spawn":
          entrance.spawn();
          if (e.id === 0) audio.sfx("spawnDoor");
          audio.voice(e.id % 3 === 0 ? "letsgo" : "hup", { pos: at(this.lemWorld(e.id)), seed: e.id });
          break;
        case "land": {
          const p = this.lemWorld(e.id).add(new Vector3(0, 0.5, 0));
          if (sim.tick < 400 || sim.lem.vel[e.id] === 0) {
            world.dirt.burst(p, 12, 0.5, [0.8, 0.92, 1.0]);
            audio.sfx("collectGem", { pos: at(p), pitch: 1.6 });
          }
          driftlings.onLand(e.id, 800, performance.now() / 1000);
          break;
        }
        case "saved": {
          this.chain = e.tick - this.lastExit <= 40 ? this.chain + 1 : 1;
          this.lastExit = e.tick;
          const chain = this.chain;
          const home = homes[0]!;
          home.tree.cheer();
          audio.sfx("exitSaved", { pos: at(home.tree.hub), pitch: 1 + Math.min(10, chain - 1) * 0.06 });
          if (e.id % 3 === 0) audio.voice("yay", { pos: at(home.tree.hub), seed: e.id });
          if (chain >= 3) hud.banner(t(`play.chain${Math.min(10, chain)}` as "play.chain3"));
          world.dirt.burst(home.tree.hub.clone(), 16, 0.6, [1.0, 0.85, 0.5]);
          break;
        }
        case "death": {
          const p = this.lemWorld(e.id);
          if (e.cause !== Cause.EXPLODED) {
            world.dirt.burst(p, 30, 0.8, [0.37, 0.52, 0.86]);
            audio.sfx("splatPoof", { pos: at(p) });
          }
          audio.voice("ohno", { pos: at(p), seed: e.id });
          break;
        }
        case "assign": {
          audio.sfx("assign", { pos: at(this.lemWorld(e.id)) });
          if (e.skill === "raft") audio.sfx("raft", { pos: at(this.lemWorld(e.id)) });
          const hp = driftlings.positionOf(e.id);
          if (hp) {
            const v = hp.clone().setY(hp.y + 0.6).project(rig.camera);
            hud.pop((v.x * 0.5 + 0.5) * innerWidth + 44, (-v.y * 0.5 + 0.5) * innerHeight, e.skill as never);
          }
          break;
        }
        case "guide":
          audio.sfx("signpost", { pos: at(this.lemWorld(e.id)) });
          break;
        case "post":
          world.dirt.burst(new Vector3(...(level.nodes[e.node]!.pos.map((v) => v / Q) as [number, number, number])).add(new Vector3(0.5, 1.2, 0.3)), 14, 0.5, [1.0, 0.85, 0.5]);
          break;
        case "release":
          audio.sfx("blockerPlant", { pos: at(this.lemWorld(e.id)), pitch: 1.3 });
          break;
        case "work": {
          const p = wv(e.pos);
          if (e.kind === "bridge") audio.sfx("brick", { pos: at(p) });
          else {
            world.dirt.burst(p.clone().add(new Vector3(0, 0.6, 0)), 10, 0.5);
            audio.sfx(e.kind === "tunnel" ? "bash" : "dig", { pos: at(p) });
          }
          break;
        }
        case "open": {
          const E = level.edges[e.edge]!;
          const m = wv(edgePoint(E, Math.trunc(edgeLen(E) / 2)));
          world.dirt.burst(m.add(new Vector3(0, 0.8, 0)), 30, 0.8, [1.0, 0.9, 0.6]);
          audio.sfx("collectGolden", { pos: at(m), pitch: 1.1 });
          break;
        }
        case "explode": {
          const p = wv(e.pos);
          world.dirt.burst(p, 90, 1.6);
          world.birds.scatter(p);
          if (settings().access.screenShake) rig.shake(0.3);
          audio.sfx("explode", { pos: at(p) });
          if (e.opened.length) hud.banner(t("play.heroBlast"), "#e0685a");
          break;
        }
        case "collect": {
          const p = this.lemWorld(e.id).add(new Vector3(0, 1, 0));
          world.dirt.burst(p, 40, 1, [1.0, 0.85, 0.4]);
          audio.stinger("secret", 0.7);
          hud.banner(t("play.treasure"), "#e9b24a");
          break;
        }
        case "bounce":
          links.bounced(sim.lem.edge[e.id]!);
          audio.sfx("land", { pos: at(this.lemWorld(e.id)), pitch: 1.7 });
          world.dirt.burst(this.lemWorld(e.id), 18, 0.6, [0.6, 1.0, 0.95]);
          break;
        case "lit": {
          const E = level.edges[e.edge]!;
          const m = wv(edgePoint(E, Math.trunc(edgeLen(E) / 2)));
          world.dirt.burst(m.add(new Vector3(0, 0.6, 0)), 60, 1.2, [0.6, 0.9, 1.0]);
          audio.sfx("collectGolden", { pos: at(m), pitch: 1.4 });
          hud.banner(t("play.spiritWakes"));
          break;
        }
        case "crack": {
          // An old plank creaks underfoot; the last crossing gets a warning.
          audio.sfx("brick", { pos: at(this.lemWorld(e.by)), pitch: 0.45 + e.left * 0.08, volume: 0.6 });
          if (e.left === 0) hud.hint(t("play.lastCrossing"), 2600);
          break;
        }
        case "crumble": {
          const E = level.edges[e.edge]!;
          const m = wv(edgePoint(E, Math.trunc(edgeLen(E) / 2)));
          world.dirt.burst(m, 70, 1.4, [0.55, 0.42, 0.3]);
          audio.sfx("bash", { pos: at(m), pitch: 0.6 });
          break;
        }
        case "gate": {
          const E = level.edges[e.edge]!;
          audio.sfx(e.open ? "signpost" : "uiBack", { pos: at(wv(E.pts[0]!)), pitch: e.open ? 1.2 : 0.8 });
          break;
        }
        case "ride":
          audio.sfx("brick", { pos: at(this.lemWorld(e.id)), pitch: 0.6 });
          break;
        case "glide":
          audio.sfx("gravityFlip", { pos: at(this.lemWorld(e.id)), pitch: 0.8 });
          break;
        case "lift":
          audio.sfx("gravityFlip", { pos: at(this.lemWorld(e.id)), pitch: 1.3 });
          world.dirt.burst(this.lemWorld(e.id), 20, 0.7, [0.75, 0.9, 1.0]);
          break;
        case "prism": {
          // A prism set down: it pops in with a sparkle, and the light shifts (the "light" event).
          const p = links.light.prismPlaced(e.node);
          audio.sfx("collectGem", { pos: p ? at(p) : at(this.lemWorld(e.by)), pitch: 1.2 });
          break;
        }
        case "light":
          // The light runs on to somewhere new (not the lamps already shining at the start).
          if (sim.tick > 1 && e.beams.length) audio.sfx("perspectiveAlign", { volume: 0.8 });
          break;
        case "door": {
          const p = links.light.doorChanged(e.edge, e.open);
          audio.sfx("shift", { pos: p ? at(p) : undefined, pitch: e.open ? 1 : 0.7 });
          break;
        }
        case "warp": {
          const p = this.lemWorld(e.id);
          links.runes.warped(e.edge, p);
          audio.sfx("teleport", { pos: at(p), pitch: 0.8 });
          break;
        }
        case "soar":
          audio.sfx("gravityFlip", { pos: at(this.lemWorld(e.id)), pitch: 1.15 });
          audio.voice("wheee", { pos: at(this.lemWorld(e.id)), seed: e.id });
          world.dirt.burst(this.lemWorld(e.id), 14, 0.5, [0.85, 0.95, 1.0]);
          break;
        // Coral Cove.
        case "tide": {
          const m = links.tides.middleOf(e.edge);
          audio.sfx(e.high ? "tideIn" : "tideOut", { pos: at(m) });
          world.dirt.burst(m.add(new Vector3(0, 0.3, 0)), e.high ? 36 : 18, e.high ? 1.1 : 0.6, [0.75, 1.0, 0.98]);
          break;
        }
        case "wait":
          if (e.id % 4 === 0) audio.voice("hmm", { pos: at(this.lemWorld(e.id)), seed: e.id });
          // The first Driftling to stop at high water (not just queueing at low): say why, once
          // the level's own hint has had its say.
          if (!this.toldTide && this.s.sim.flooded(e.edge)) this.tellTide();
          break;
        case "wash": {
          if (!this.toldTide) this.tellTide();
          const p = this.lemWorld(e.id);
          audio.sfx("splash", { pos: at(p) });
          audio.voice("wheee", { pos: at(p), seed: e.id });
          world.dirt.burst(p.add(new Vector3(0, 0.3, 0)), 26, 0.9, [0.7, 1.0, 0.98]);
          break;
        }
        case "paddle": {
          const p = this.lemWorld(e.id);
          audio.sfx("paddle", { pos: at(p) });
          world.dirt.burst(p.add(new Vector3(0, 0.15, 0)), 12, 0.5, [0.7, 1.0, 0.98]);
          break;
        }
        case "ashore": {
          const p = this.lemWorld(e.id);
          audio.sfx("land", { pos: at(p), pitch: 0.9, volume: 0.7 });
          world.dirt.burst(p.add(new Vector3(0, 0.2, 0)), 10, 0.5, [1.0, 0.92, 0.75]);
          break;
        }
        default:
          break;
      }
    }
    if (brushes.length) {
      world.terrain.applyBrushes(brushes);
      // The Driftlings step into what's carved once the terrain has drawn it.
      this.s.ground?.add(brushes as Carve[], world.terrain.edits);
    }
  }
}
