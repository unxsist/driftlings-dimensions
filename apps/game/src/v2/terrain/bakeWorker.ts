/// <reference lib="webworker" />
import { bake, serializeField } from "@driftlings/field";
import { generate, parseSpec } from "@driftlings/levels3";

/**
 * Bakes a level's island off the main thread: generates it from the level text and bakes its
 * density field (the heavy part, up to a couple of seconds), then hands the raw bytes back.
 */
self.onmessage = (ev: MessageEvent<{ text: string }>) => {
  const bytes = serializeField(bake(generate(parseSpec(ev.data.text)).scene), false);
  (self as unknown as Worker).postMessage(bytes, [bytes.buffer]);
};
