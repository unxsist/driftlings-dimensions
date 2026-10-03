import { CylinderGeometry, Group, Mesh, MeshBasicNodeMaterial, MeshStandardNodeMaterial, SphereGeometry, Vector3, type Object3D } from "three/webgpu";
import { LocalLight } from "../gfx/localLights";
import { color, sin, time, uniform } from "three/tsl";
import { BASE_Y, CAMPAIGN3, generate, parseSpec, type Generated } from "@driftlings/levels3";
import { joinShares, serializeField, type BakedChunk } from "@driftlings/field";
import type { WorldDef } from "../world/worldDefs";
import { makeStream } from "../world/water";
import { Mist } from "../world/particles";
import { themeOf } from "../world/theme";
import { Signposts } from "./signposts";
import { disposeObject } from "../world/dispose";
import { underWater } from "./tides";
import { landmarksOf } from "../world/village";
import { levelHint, levelName } from "../i18n";

/** Every written level, by file name (the dev server reloads when one changes). */
const FILES = import.meta.glob("../../../../../packages/levels3/levels/*.level.json5", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

export function levelText(name: string): string {
  const k = Object.keys(FILES).find((f) => f.endsWith(`/${name}.level.json5`));
  if (!k) throw new Error(`no level "${name}"`);
  return FILES[k]!;
}

export const levelNames = (): string[] => [...CAMPAIGN3];
/** A campaign level's name, in the player's language (its file's own name is the English). */
export const levelTitle = (name: string): string => levelName(name, parseSpec(levelText(name)).name);
/** A level's hint in the player's language (a community level keeps its author's words). */
export const levelHintOf = (name: string, own: string | undefined): string | undefined => levelHint(name, own);
/** Every level file there is (campaign or not). */
export const allLevelFiles = (): string[] => Object.keys(FILES).map((f) => f.split("/").pop()!.replace(".level.json5", "")).sort();

/**
 * A level, ready to play: generated here (its paths, scenery and heights), while a worker bakes
 * its island's terrain (`field`, the slow part) — or it comes from the cache of an earlier visit.
 */
export function loadLevel(name: string): { gen: Generated; field: Promise<Uint8Array>; def: WorldDef } {
  return loadLevelFromText(name, levelText(name));
}

/**
 * A level from its text (a community level, the editor's draft), the same way: `key` names it
 * (the baked-terrain cache keeps one island per key).
 */
export function loadLevelFromText(key: string, text: string): { gen: Generated; field: Promise<Uint8Array>; def: WorldDef } {
  const field = bakedField(key, text);
  const gen = generate(parseSpec(text));
  return { gen, field, def: worldDefOf(gen, field) };
}

/** Baked terrain for a level text: from IndexedDB if this build baked it before, else a worker. */
async function bakedField(name: string, text: string): Promise<Uint8Array> {
  // Keyed by the level's text and the build (a new build may generate differently); dev never caches.
  const key = `${name}:${hashText(text)}:${__BUILD_ID__}`;
  const cached = import.meta.env.DEV ? null : await idb("get", key);
  if (cached) return cached;
  // Baked in shares, one worker each, in parallel (the deep roots made a whole bake take up to
  // four seconds); the shares put together are the whole bake to the byte.
  const count = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 4) - 2));
  const shares = await Promise.all(Array.from({ length: count }, (_, index) => new Promise<{ dims: { nx: number; ny: number; nz: number; oy: number }; chunks: BakedChunk[] }>((resolve, reject) => {
    const w = new Worker(new URL("../terrain/bakeWorker.ts", import.meta.url), { type: "module" });
    w.onmessage = (ev) => {
      resolve(ev.data);
      w.terminate();
    };
    w.onerror = (e) => reject(new Error(e.message));
    w.postMessage({ text, share: { index, count } });
  })));
  const bytes = serializeField(joinShares(shares[0]!.dims, shares.flatMap((s) => s.chunks)), false);
  if (!import.meta.env.DEV) void idb("put", key, bytes.slice());
  return bytes;
}

function hashText(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** A tiny IndexedDB key/value store for baked terrain (quietly does nothing if unavailable). */
function idb(op: "get", key: string): Promise<Uint8Array | null>;
function idb(op: "put", key: string, value: Uint8Array): Promise<Uint8Array | null>;
function idb(op: "get" | "put", key: string, value?: Uint8Array): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    try {
      const open = indexedDB.open("driftlings-terrain", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("fields");
      open.onerror = () => resolve(null);
      open.onsuccess = () => {
        const tx = open.result.transaction("fields", op === "get" ? "readonly" : "readwrite");
        const store = tx.objectStore("fields");
        if (op === "get") {
          const r = store.get(key);
          r.onsuccess = () => resolve((r.result as Uint8Array | undefined) ?? null);
          r.onerror = () => resolve(null);
        } else {
          // One cached island per level: drop older bakes of the same level.
          const name = key.split(":")[0]!;
          const keys = store.getAllKeys(IDBKeyRange.bound(`${name}:`, `${name}:\uffff`));
          keys.onsuccess = () => {
            for (const k of keys.result) if (k !== key) store.delete(k);
            store.put(value, key);
          };
          tx.oncomplete = () => resolve(null);
          tx.onerror = () => resolve(null);
        }
      };
    } catch {
      resolve(null);
    }
  });
}

/** How a generated level looks: its heights, scenery, brooks and lanterns. */
export function worldDefOf(gen: Generated, field: Promise<Uint8Array>): WorldDef {
  const t = gen.terrain, d = gen.decor;
  // Coral Cove: nothing grows where the tide can reach.
  const wet = underWater(gen.level, (x, z) => t.heightAt(x, z));
  const heightAt = (x: number, z: number) => {
    const h = t.heightAt(x, z);
    return Number.isNaN(h) ? BASE_Y - 3 : h;
  };
  return {
    field,
    props: gen.spec.props,
    weather: gen.spec.weather,
    size: t.size,
    heightAt,
    sun: { az: 0.3, el: 0.42, tod: gen.spec.decor?.tod ?? themeOf(gen.spec.world).tod },
    theme: gen.spec.world,
    onLand: (x, z) => !Number.isNaN(t.heightAt(x, z)) && t.edgeAt(x, z) < -1.2,
    edgeAt: (x, z) => t.edgeAt(x, z),
    landmarks: landmarksOf(gen.level),
    // The title island's glade, where the main menu lights its campfire (menu.ts).
    clearings: gen.spec.id === "v3-title-island" ? [[29.3, 21.5, 3.4]] : undefined,
    trees: d.trees,
    rocks: () => d.rocks,
    mushrooms: d.mushrooms,
    // No grass in the brooks or on the cliff faces' very lips.
    grassExclude: (x, y, z) => d.brooks.some((b) => b.some((p) => Math.hypot(p[0] - x, p[2] - z) < 1.5)) || wet(x, y, z),
    steepGrass: () => false,
    island: d.island,
    brooks: d.brooks,
    root: { rim: t.root.rim, bottom: t.root.bottom, band: t.root.band },
    pathMap: { dist: t.pathD, nx: t.nx, nz: t.nz, cell: t.size[0] / t.nx },
    extras(scene) {
      const parts: { update(dt: number, t: number): void }[] = [];
      for (const b of d.brooks) {
        if (b.length < 2) continue;
        const pts = b.map((p) => new Vector3(p[0], p[1], p[2]));
        // Spill over the edge: a falling ribbon off the island's rim.
        const last = pts[pts.length - 1]!, prev = pts[pts.length - 2]!;
        const dir = last.clone().sub(prev).setY(0).normalize();
        for (let k = 1; k <= 8; k++) pts.push(last.clone().addScaledVector(dir, 0.6 + Math.sqrt(k) * 0.9).setY(last.y - Math.pow(k, 1.8) * 0.45));
        const edgeT = b.length / pts.length;
        scene.add(makeStream(pts, (tt) => (tt < edgeT ? 0.95 : 0.95 + (tt - edgeT) * 5), edgeT).mesh);
        const mist = new Mist(90, () => {
          const k = Math.random();
          return last.clone().addScaledVector(dir, 1.5 + k * 2).setY(last.y - k * 12);
        });
        scene.add(mist.fx.mesh);
        parts.push({ update: (dt) => mist.update(dt) });
      }
      // Signposts at the junctions from the Blender kit; plain lantern posts until it loads (or
      // if it isn't there).
      const posts = new LanternPosts(d.lanterns);
      scene.add(posts.group);
      parts.push(posts);
      const signs = new Signposts(gen, themeOf(gen.spec.world));
      let gone = false;
      void signs.load().then((ok) => {
        // The island was taken down while the kit loaded: the signposts go too.
        if (gone) return disposeObject(signs.group);
        if (!ok) return;
        scene.add(signs.group);
        posts.group.visible = false;
        parts.push(signs);
      });
      return {
        update: (dt: number) => parts.forEach((p) => p.update(dt, performance.now() / 1000)),
        dispose: () => (gone = true),
      };
    },
  };
}

/** Wooden lantern posts at the junctions: a warm paper lantern swaying on a hook. */
class LanternPosts {
  readonly group = new Group();
  private lanterns: Object3D[] = [];
  constructor(spots: [number, number, number][]) {
    const wood = new MeshStandardNodeMaterial({ roughness: 0.9 });
    wood.colorNode = color("#6b4a32");
    const paper = new MeshBasicNodeMaterial();
    const glow = uniform(1);
    paper.colorNode = color("#ffc978").mul(glow.add(sin(time.mul(2.3)).mul(0.05)));
    spots.forEach(([x, y, z], k) => {
      const post = new Mesh(new CylinderGeometry(0.07, 0.09, 1.9, 7), wood);
      post.position.set(x, y + 0.95, z);
      const arm = new Mesh(new CylinderGeometry(0.04, 0.04, 0.55, 5), wood);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(x + 0.25, y + 1.82, z);
      const lantern = new Group();
      lantern.position.set(x + 0.48, y + 1.62, z);
      const body = new Mesh(new SphereGeometry(0.16, 12, 10), paper);
      body.scale.set(1, 1.3, 1);
      lantern.add(body);
      if (k < 6) {
        const l = new LocalLight("#ffbf72", 2.2, 5, 1.6);
        lantern.add(l);
      }
      this.lanterns.push(lantern);
      this.group.add(post, arm, lantern);
    });
  }
  update(_dt: number, t: number) {
    this.lanterns.forEach((l, k) => (l.rotation.z = Math.sin(t * 1.1 + k) * 0.08));
  }
}
