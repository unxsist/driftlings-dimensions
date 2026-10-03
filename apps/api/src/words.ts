import { LIMITS, type World } from "@driftlings/net";
import type { Random } from "./crypto";

/**
 * Words: the profanity filter, player-name rules and the cozy generated names.
 *
 * The filter is deliberately small and conservative. Text is folded (case, accents, look-alike
 * digits and symbols, repeated letters) and then checked two ways: strong words anywhere inside
 * a run of letters (so "xXsh1tXx" is caught), and short words that hide inside innocent ones
 * ("class", "Scunthorpe") only as whole words.
 */

/** Caught anywhere, even inside other letters. */
const ANYWHERE = [
  "fuck", "fuk", "fck", "shit", "bitch", "bastard", "asshole", "arsehole", "dickhead", "motherf",
  "wank", "bollock", "nigger", "nigga", "faggot", "fagot", "whore", "slut", "rapist", "paedo",
  "nazi", "hitler", "kkk", "porn", "hentai", "dildo", "blowjob", "handjob", "cumshot", "jizz",
  "pussy", "penis", "vagina", "boob", "kike", "gook", "wetback", "tranny", "twat", "piss",
  "skank", "molest", "cunt",
];

/** Caught only as whole words (they hide inside ordinary words: "torpedo", "spicy", "prickly"). */
const WHOLE = [
  "ass", "arse", "cock", "dick", "cum", "fag", "fags", "hoe", "hoes", "rape", "raped", "sex",
  "sexy", "nude", "nudes", "anal", "anus", "coon", "jap", "paki", "homo", "tit", "tits", "kys",
  "nsfw", "milf", "thot", "negro", "crap", "damn", "bugger", "turd", "pedo", "pedos", "spic",
  "spics", "chink", "chinks", "dyke", "dykes", "prick", "pricks", "retard", "retards", "retarded",
];

const LEET: Record<string, string> = { "0": "o", "1": "i", "!": "i", "|": "i", "3": "e", "4": "a", "@": "a", "5": "s", "$": "s", "7": "t", "+": "t", "8": "b", "9": "g", "6": "g" };

/** Fold text for matching: lower case, no accents, look-alikes mapped to letters. */
function fold(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[0-9!|@$+]/g, (c) => LEET[c] ?? c);
}

/** Squash letter runs ("fuuuck" → "fuck"). */
const squash = (s: string) => s.replace(/(.)\1+/g, "$1");

/** The offending word, if any. */
export function profane(text: string): string | null {
  const f = fold(text);
  // Each space-separated chunk with its punctuation dropped ("f.u.c.k" → "fuck"), and runs of
  // single letters joined up ("f u c k" → "fuck").
  const chunks: string[] = [];
  let spelled = "";
  for (const raw of f.split(/\s+/)) {
    const letters = raw.replace(/[^a-z]/g, "");
    if (letters.length === 1) {
      spelled += letters;
      continue;
    }
    if (spelled.length > 1) chunks.push(spelled);
    spelled = "";
    if (letters) chunks.push(letters);
  }
  if (spelled.length > 1) chunks.push(spelled);
  for (const c of chunks) {
    for (const s of [c, squash(c)]) for (const w of ANYWHERE) if (s.includes(w)) return w;
  }
  for (const word of f.split(/[^a-z]+/).filter(Boolean)) {
    for (const w of WHOLE) if (word === w || squash(word) === w) return w;
  }
  return null;
}

/** Tidy a name: trim, single spaces, canonical Unicode. */
export function tidyName(raw: string): string {
  return raw.normalize("NFKC").replace(/\s+/g, " ").trim();
}

/** Why a (tidied) player name isn't allowed, or null when it's fine. */
export function nameProblem(name: string): string | null {
  const n = [...name].length;
  if (n < LIMITS.nameMin || n > LIMITS.nameMax) return `Names are ${LIMITS.nameMin} to ${LIMITS.nameMax} characters long.`;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} -]*$/u.test(name)) return "Names use letters, digits, spaces and dashes, and start with a letter or digit.";
  if (/--|- | -/.test(name)) return "Dashes go between letters.";
  return null;
}

/** World words for generated names: an adjective from one world and a creature or thing. */
const ADJECTIVES: Record<World, string[]> = {
  meadow: ["Mossy", "Clover", "Honey", "Bramble", "Dewy", "Fern", "Buttercup", "Thistle", "Willow", "Sunny"],
  crystal: ["Glimmer", "Geode", "Quartz", "Amber", "Shimmer", "Opal", "Prism", "Sparkle", "Gem", "Lumen"],
  cloud: ["Breezy", "Misty", "Feather", "Cirrus", "Puffy", "Skyward", "Drifty", "Windy", "Nimbus", "Gusty"],
  mushroom: ["Glowcap", "Spore", "Moonlit", "Toadstool", "Velvet", "Dusky", "Firefly", "Morel", "Hollow", "Twilight"],
  cove: ["Coral", "Sandy", "Lagoon", "Seashell", "Driftwood", "Tidal", "Breakwater", "Sunset", "Starfish", "Pebbly"],
};
const NOUNS = [
  "Lantern", "Pebble", "Acorn", "Sprout", "Button", "Teacup", "Comet", "Puffin", "Bumble", "Kite",
  "Wisp", "Moth", "Snail", "Otter", "Wren", "Hedgehog", "Fox", "Badger", "Beetle", "Sparrow",
  "Mitten", "Biscuit", "Thimble", "Pinecone", "Robin", "Newt", "Dormouse", "Seedling", "Bramble", "Cricket",
];

/** A cozy generated name such as "Mossy Lantern 4821" (always within the name rules). */
export function cozyName(random: Random): string {
  for (;;) {
    const b = random(5);
    const worlds = Object.keys(ADJECTIVES) as World[];
    const adjs = ADJECTIVES[worlds[b[0]! % worlds.length]!];
    const adj = adjs[b[1]! % adjs.length]!;
    const noun = NOUNS[b[2]! % NOUNS.length]!;
    const num = 1000 + (((b[3]! << 8) | b[4]!) % 9000);
    const name = `${adj} ${noun} ${num}`;
    if (name.length <= LIMITS.nameMax && !profane(name)) return name;
  }
}
