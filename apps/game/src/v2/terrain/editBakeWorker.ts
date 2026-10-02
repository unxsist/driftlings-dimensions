/// <reference lib="webworker" />
import { bake, serializeField } from "@driftlings/field";
import { sceneOf, TerrainGen, type LevelSpec } from "@driftlings/levels3";
import { looseCompile } from "../create/loose";

/**
 * Bakes the editor's island off the main thread: the island a level's paths and points grow
 * (compiled loosely, so a half-made level still has one), as raw field bytes. Each bake carries
 * its generation back, so the editor can tell a stale one from the latest (and it stops a stale
 * worker outright when a newer edit comes in).
 */
self.onmessage = (ev: MessageEvent<{ gen: number; spec: LevelSpec }>) => {
  const t0 = performance.now();
  const bytes = serializeField(bake(sceneOf(new TerrainGen(looseCompile(ev.data.spec)))), false);
  (self as unknown as Worker).postMessage({ gen: ev.data.gen, bytes, ms: performance.now() - t0 }, [bytes.buffer]);
};
