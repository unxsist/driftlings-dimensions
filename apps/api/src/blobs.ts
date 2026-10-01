/**
 * Where thumbnails live: a key-value store of small files. On Node it's a folder
 * (`adapters/fsBlobs.ts`); hosted it can be R2, S3 or a KV namespace.
 */
export interface StoredBlob {
  body: Uint8Array;
  contentType: string;
}

export interface Blobs {
  get(key: string): Promise<StoredBlob | null>;
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
}

/** Keys are flat, lower-case names such as `7k3m9qxa-1f2e3d4c5b6a7980.webp`. */
export const BLOB_KEY = /^[a-z0-9][a-z0-9._-]{0,95}$/;

/** Blobs kept in memory (tests, and a fallback while trying things out). */
export function memoryBlobs(): Blobs & { size(): number } {
  const map = new Map<string, StoredBlob>();
  return {
    async get(key) {
      return map.get(key) ?? null;
    },
    async put(key, body, contentType) {
      map.set(key, { body: body.slice(), contentType });
    },
    async delete(key) {
      map.delete(key);
    },
    size() {
      return map.size;
    },
  };
}
