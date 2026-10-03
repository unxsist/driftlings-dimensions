/// <reference lib="webworker" />
import { bake, sharedChunks, type BakeShare } from "@driftlings/field";
import { generate, parseSpec } from "@driftlings/levels3";

/**
 * Bakes a share of a level's island off the main thread (several of these bake one island in
 * parallel: path/levelWorld.ts): generates it from the level text and bakes its share of the
 * density field (the heavy part), then hands that share's chunks back with the field's size.
 */
self.onmessage = (ev: MessageEvent<{ text: string; share: BakeShare }>) => {
  const f = bake(generate(parseSpec(ev.data.text)).scene, ev.data.share);
  const chunks = sharedChunks(f, ev.data.share);
  const transfer: Transferable[] = [];
  for (const c of chunks) if (c.d && c.m) transfer.push(c.d.buffer, c.m.buffer);
  (self as unknown as Worker).postMessage({ dims: { nx: f.nx, ny: f.ny, nz: f.nz, oy: f.oy }, chunks }, transfer);
};
