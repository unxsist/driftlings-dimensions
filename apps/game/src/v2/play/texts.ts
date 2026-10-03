import type { Skill } from "@driftlings/pathsim";
import type { NewThing } from "../hud/cards";
import { tapWord, touchScreen } from "../ui/kit";

/**
 * What the play screen says: the worlds' names and stories, the mechanics met for the first
 * time, what each skill does, and how to use it.
 */

export const WORLD_NAME: Record<string, string> = { meadow: "The Meadow", crystal: "Crystal Caverns", cloud: "Cloud Sea Ruins", mushroom: "Mushroom Forest",
  cove: "Coral Cove",
};

/** A few lines on why the Driftlings drift, the first time a world is visited. */
export const STORY: Record<string, string> = {
  meadow: "Every Driftling is born in a portal's swirl, and drifts until it finds a lantern-tree to call home. In the Meadow the lanterns are already lit. Show them the way.",
  crystal: "Under the islands the light comes from the stone itself. The Driftlings follow any glow, so mind which one they chase.",
  cloud: "The old cloud temples float on the wind. Up here a gust can carry you across, if you've an umbrella to catch it.",
  mushroom: "Night in the forest. The caps glow, the spirit glass only holds where a lantern shines, and the Driftlings keep close together.",
  cove: "Out where the islands ring a lagoon, the sea comes and goes on its own good time. The sandbars are there to walk at low water, the lighthouse keeps the lanterns lit, and there's always a raft for anyone in a hurry.",
};

/** The path's mechanics, for the intro card the first time a level has one. */
export const MECH: Partial<Record<string, NewThing>> = {
  stone: { color: "lilac", name: "Float stones", text: "carry anyone who steps on them up to the ledge above." },
  spirit: { color: "teal", name: "Spirit glass", text: "a ghostly bridge that only holds while a lantern is near." },
  bounce: { color: "rose", name: "Bounce caps", text: "a springy mushroom throws you up to a higher ledge." },
  cart: { color: "butter", name: "Mine carts", text: "hop in for a quick ride, one way only." },
  gust: { color: "sky", name: "Gusts", text: "wind across a gap. Only Driftlings with an umbrella glide over." },
  crumble: { color: "lilac", name: "Crumbling bridges", text: "hold only a few crossings: a knot on the post for each. Then they fall away." },
  gate: { color: "butter", name: "Garden gates", text: "open only while a guide stands on their switch stone." },
  light: { color: "gold", name: "Light beams", text: "run from the crystal lamps. A prism set on a pedestal splits the beam towards every lamp around it." },
  door: { color: "lilac", name: "Crystal doors", text: "sink into the ground while the lamp that powers them is lit." },
  rune: { color: "teal", name: "Rune stones", text: "warp anyone across to their twin. A dark pair needs its lamp lit first." },
  updraft: { color: "sky", name: "Updrafts", text: "wind rising from a vent. Only a Driftling with a kite rides it up." },
  tide: { color: "teal", name: "Tides", text: "the sea comes in over the sandbars and goes out again, over and over. At high water Driftlings wait on the shore; as it drains they file across, as many as have time to. Anyone caught out on the sand is floated back." },
  lagoon: { color: "sky", name: "Lagoons", text: "deep water all the time. Only a Driftling with a raft paddles across." },
};

/** What the armed skill will do. */
export const WHAT: Record<Skill, string> = {
  guide: "stands at a junction and sends everyone the way you point",
  builder: "takes planks: bridges the next gap it comes to",
  basher: "takes a pickaxe: tunnels through the next rock wall",
  digger: "takes a shovel: digs down through the next soft floor",
  floater: "takes an umbrella: drifts safely down any cliff",
  climber: "takes a rope: climbs the next wall",
  wisp: "takes a wisp: floats up the next column of light",
  bomber: "goes boom in 5 s: blasts crumbly walls open",
  lantern: "takes a lantern: lights spirit-glass bridges as it walks",
  prism: "takes a prism: sets it on the next empty pedestal, splitting the light",
  kite: "takes a kite: rides every updraft it meets up into the sky",
  raft: "takes a raft: paddles across lagoons, and over sandbars even at high tide",
};

/** How to use a skill, shown for a moment when it's picked. */
export const INTRO: Record<Skill, string> = {
  guide: touchScreen() ? "Guide: tap near a junction, then tap an arrow to plant a signpost" : "Guide: point near a junction and click an arrow to plant a signpost",
  builder: `Builder: ${tapWord()} a driftling to give it planks`,
  basher: `Basher: ${tapWord()} a driftling to give it a pickaxe`,
  digger: `Digger: ${tapWord()} a driftling to give it a shovel`,
  floater: `Floater: ${tapWord()} a driftling to give it an umbrella`,
  climber: `Climber: ${tapWord()} a driftling to give it a rope`,
  wisp: `Wisp: ${tapWord()} a driftling to give it a wisp`,
  bomber: `Bomber: ${tapWord()} a driftling to light its fuse`,
  lantern: `Lantern: ${tapWord()} a driftling to give it a lantern`,
  prism: `Prism: ${tapWord()} a driftling to carry a prism to the next pedestal`,
  kite: `Kite: ${tapWord()} a driftling to give it a kite for the updrafts`,
  raft: `Raft: ${tapWord()} a driftling to give it a raft for the water`,
};
