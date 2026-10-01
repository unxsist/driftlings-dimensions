/**
 * Tokens, hashes and codes, on WebCrypto only (`crypto.subtle`, `crypto.getRandomValues`), so the
 * same code runs on Node, Workers, Deno and Bun.
 */
export type Random = (n: number) => Uint8Array;

/** Cryptographically strong random bytes. */
export const secureRandom: Random = (n) => crypto.getRandomValues(new Uint8Array(n));

const enc = new TextEncoder();

export function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function hex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

export async function sha256(data: string | Uint8Array): Promise<Uint8Array> {
  const bytes = typeof data === "string" ? enc.encode(data) : data;
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes as BufferSource));
}

/** The hex SHA-256 of a string: what we store instead of tokens, links and codes. */
export async function sha256hex(data: string | Uint8Array): Promise<string> {
  return hex(await sha256(data));
}

/** A bearer token or one-time secret: `bytes` random bytes as base64url. */
export function token(random: Random, bytes = 32): string {
  return base64url(random(bytes));
}

/** Crockford base32 (no I, L, O or U), for level codes and ids people may read out. */
export const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** `chars` Crockford characters; 8 characters carry 40 random bits. */
export function base32Code(random: Random, chars: number): string {
  const bytes = random(chars);
  let s = "";
  for (let k = 0; k < chars; k++) s += CROCKFORD[bytes[k]! & 31];
  return s;
}

/** Read a level code the way people type it: any case, O for 0, I or L for 1, dashes ignored. */
export function normaliseCode(raw: string): string | null {
  const s = raw.toUpperCase().replace(/[-\s]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  return /^[0-9A-HJKMNP-TV-Z]{8}$/.test(s) ? s : null;
}

/** PKCE: a verifier and its S256 challenge. */
export async function pkce(random: Random): Promise<{ verifier: string; challenge: string }> {
  const verifier = token(random, 32);
  return { verifier, challenge: base64url(await sha256(verifier)) };
}

/** Compare two strings in time that doesn't depend on where they differ. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let k = 0; k < a.length; k++) d |= a.charCodeAt(k) ^ b.charCodeAt(k);
  return d === 0;
}
