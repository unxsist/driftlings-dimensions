import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BLOB_KEY, type Blobs } from "../blobs";

const TYPES: Record<string, string> = { webp: "image/webp", png: "image/png" };

/** Blobs as files in a local folder (the content type comes from the key's extension). */
export function fsBlobs(dir: string): Blobs {
  const path = (key: string) => {
    if (!BLOB_KEY.test(key)) throw new Error(`bad blob key: ${key}`);
    return join(dir, key);
  };
  const typeOf = (key: string) => TYPES[key.slice(key.lastIndexOf(".") + 1)] ?? "application/octet-stream";
  return {
    async get(key) {
      try {
        return { body: new Uint8Array(await readFile(path(key))), contentType: typeOf(key) };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw e;
      }
    },
    async put(key, body) {
      await mkdir(dir, { recursive: true });
      await writeFile(path(key), body);
    },
    async delete(key) {
      await rm(path(key), { force: true });
    },
  };
}
