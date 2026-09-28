import { randomInt } from "node:crypto";

const ADJECTIVES = [
  "Brave", "Bouncy", "Clumsy", "Cheery", "Curious", "Daring", "Dizzy", "Eager", "Fearless", "Fluffy",
  "Gentle", "Giddy", "Grumpy", "Happy", "Hasty", "Jolly", "Jumpy", "Lucky", "Merry", "Mighty",
  "Nimble", "Peppy", "Plucky", "Quirky", "Rosy", "Sleepy", "Snappy", "Speedy", "Spunky", "Sunny",
  "Tiny", "Wobbly", "Zippy", "Bold", "Cosmic", "Dapper", "Frosty", "Humble", "Mellow", "Sneaky",
];

const NOUNS = [
  "Tumbler", "Digger", "Floater", "Climber", "Builder", "Basher", "Blocker", "Bomber", "Walker", "Leaper",
  "Hopper", "Wanderer", "Stumbler", "Scamper", "Burrower", "Diver", "Glider", "Nibbler", "Trekker",
  "Lemming", "Lemmy", "Greenhair", "Bridger", "Tunneler", "Faller", "Waddler", "Scout", "Rambler", "Seeker",
];

/** "Brave Tumbler #4821" */
export function generateName(): string {
  return `${ADJECTIVES[randomInt(ADJECTIVES.length)]} ${NOUNS[randomInt(NOUNS.length)]} #${randomInt(1000, 10000)}`;
}

// Deliberately short: blocks the obvious stuff, not a moderation system.
const BLOCKED = [
  "fuck", "shit", "cunt", "bitch", "nigg", "fag", "slut", "whore", "rapist", "nazi", "hitler",
  "dick", "cock", "pussy", "penis", "vagina", "asshole", "bastard", "retard", "porn", "kike", "twat", "wank",
];

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };

export function isProfane(s: string): boolean {
  const norm = s
    .toLowerCase()
    .replace(/[013457@$!]/g, (ch) => LEET[ch] ?? ch)
    .replace(/[^a-z]/g, "");
  return BLOCKED.some((w) => norm.includes(w));
}

const NAME_RE = /^[\p{L}\p{N} _.'#!?,&()-]+$/u;

/** Returns the cleaned name, or an error message. */
export function validateName(raw: unknown, min = 3, max = 24): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof raw !== "string") return { ok: false, error: "Name must be a string" };
  const name = raw.normalize("NFC").replace(/\s+/g, " ").trim();
  const len = [...name].length;
  if (len < min || len > max) return { ok: false, error: `Name must be ${min}-${max} characters` };
  if (!NAME_RE.test(name)) return { ok: false, error: "Name may only contain letters, numbers, spaces and _ . ' # ! ? , & ( ) -" };
  if (isProfane(name)) return { ok: false, error: "Please pick a friendlier name" };
  return { ok: true, name };
}
