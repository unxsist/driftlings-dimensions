import type { EdgeKind } from "@driftlings/pathsim";

/**
 * The kinds of path a maker can paint, as the editor shows them: a name, a colour for the ribbon,
 * a little picture, and one line on what it does in play.
 */
export interface KindInfo {
  id: EdgeKind;
  name: string;
  color: string;
  what: string;
  /** An icon (inner SVG, 24×24 box). */
  icon: string;
  /** Closed until someone opens it (drawn dashed). */
  closed?: boolean;
}

export const KINDS: KindInfo[] = [
  { id: "walk", name: "Path", color: "#8cc860", what: "An ordinary path: everyone walks it.", icon: '<path d="M4 19c4-8 8 2 16-12"/>' },
  { id: "bridge", name: "Bridge gap", color: "#ffa56c", what: "A gap: closed until a builder lays planks over it.", icon: '<path d="M3 15c4-4 14-4 18 0"/><path d="M6 12.5v5M10 11v7M14 11v7M18 12.5v5"/>', closed: true },
  { id: "tunnel", name: "Rock wall", color: "#a57cf2", what: "A rocky hill in the way: a basher tunnels through it.", icon: '<path d="M3 19c2-9 5-13 9-13s7 4 9 13"/><path d="M9 19v-4a3 3 0 0 1 6 0v4"/>', closed: true },
  { id: "dig", name: "Dig floor", color: "#58b2f2", what: "Soft ground: a digger digs down through it (one way, down).", icon: '<path d="M4 8h16"/><path d="M12 8v10M8.5 14.5 12 18l3.5-3.5"/>', closed: true },
  { id: "blast", name: "Crumbly wall", color: "#ff6e58", what: "A cracked wall: a bomber going off beside it blasts it open.", icon: '<path d="M8 4v16M16 4v16"/><path d="M8 9l3 2-3 3M16 8l-3 3 3 2"/>', closed: true },
  { id: "drop", name: "Cliff drop", color: "#ff8cc0", what: "Off a ledge (one way, down): a high drop needs an umbrella.", icon: '<path d="M4 6h8v14"/><path d="M16 9v9M13 15l3 3 3-3"/>' },
  { id: "climb", name: "Climbing wall", color: "#4e9a2c", what: "Up a cliff (one way, up): only climbers take it.", icon: '<path d="M7 21V3M17 21V3"/><path d="M7 7h10M7 12h10M7 17h10"/>' },
  { id: "lift", name: "Float lift", color: "#3ecfc6", what: "A column of light (one way, up): wisps float up it, or anyone with a float stone or light.", icon: '<path d="M12 20V5M8 9l4-4 4 4"/><circle cx="12" cy="20" r="1.6"/>' },
  { id: "spirit", name: "Spirit glass", color: "#8c9ed8", what: "A ghostly bridge: solid once a lantern-bearer walks onto it.", icon: '<path d="M3 15c4-4 14-4 18 0"/><path d="M12 5v3M8 6l1 2M16 6l-1 2"/>', closed: true },
  { id: "bounce", name: "Bounce cap", color: "#3ecfc6", what: "A springy mushroom (one way, up): it throws everyone up to the high end.", icon: '<path d="M4 13c0-5 16-5 16 0z"/><path d="M12 13v6M9 4l3-2 3 2"/>' },
  { id: "cart", name: "Mine cart", color: "#dcc8b0", what: "A cart ride along rails (one way): quick.", icon: '<rect x="5" y="9" width="14" height="7" rx="1.5"/><circle cx="8.5" cy="18" r="1.6"/><circle cx="15.5" cy="18" r="1.6"/>' },
  { id: "gust", name: "Gust", color: "#c9d9ec", what: "Wind across a gap (one way): only Driftlings with an umbrella glide over.", icon: '<path d="M3 9h11a3 3 0 1 0-3-3"/><path d="M3 14h15a3 3 0 1 1-3 3"/>' },
  { id: "crumble", name: "Crumbling path", color: "#d08a5e", what: "Old planks over a gap: they hold a few crossings, then fall away.", icon: '<path d="M3 13h18"/><path d="M6 13l-1 4M11 13l1 5M16 13l-1 3"/>' },
  { id: "gate", name: "Garden gate", color: "#ffc93c", what: "A gate: open only while a guide stands on its switch stone.", icon: '<path d="M5 20V6M19 20V6M5 9h14M5 15h14M9 9v6M13 9v6"/>' },
  { id: "door", name: "Crystal door", color: "#b48cf2", what: "A crystal door: open only while the light point powering it is lit.", icon: '<path d="M7 21V8l5-5 5 5v13z"/><path d="M12 9v6"/>' },
  { id: "rune", name: "Teleport runes", color: "#8c7cf0", what: "Two rune stones: step on one, warp to the other (powered ones only while lit).", icon: '<circle cx="6" cy="16" r="3"/><circle cx="18" cy="8" r="3"/><path d="M9 14.5l6-5"/>' },
  { id: "updraft", name: "Updraft", color: "#a9d8f0", what: "Rising wind (one way, up): only Driftlings with a kite ride it.", icon: '<path d="M8 20V8M12 20V4M16 20V8"/><path d="M6 10l2-2 2 2M10 6l2-2 2 2M14 10l2-2 2 2"/>' },
  // Coral Cove.
  { id: "tide", name: "Tide crossing", color: "#5fd8cc", what: "A sandbar the sea floods and drains: walk it at low tide (or paddle a raft over at high tide).", icon: '<path d="M3 15c3-2 6 2 9 0s6-2 9 0"/><path d="M3 19c3-2 6 2 9 0s6-2 9 0"/><path d="M6 11c2-2 10-2 12 0"/>' },
  { id: "lagoon", name: "Lagoon", color: "#2aa8c8", what: "Deep water all the time: only Driftlings with a raft paddle across.", icon: '<path d="M3 13c3-2 6 2 9 0s6-2 9 0"/><path d="M3 18c3-2 6 2 9 0s6-2 9 0"/><path d="M8 9h8l-1.5 2.5h-5z"/>' },
];

export const KIND: Record<EdgeKind, KindInfo> = Object.fromEntries(KINDS.map((k) => [k.id, k])) as Record<EdgeKind, KindInfo>;

/** Kinds that run up from their low end. */
export const UP_KINDS: EdgeKind[] = ["climb", "lift", "bounce", "updraft"];
/** Kinds a light point can power. */
export const POWERED: EdgeKind[] = ["door", "lift", "rune"];
