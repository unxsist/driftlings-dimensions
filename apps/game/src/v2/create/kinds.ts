import type { EdgeKind } from "@driftlings/pathsim";
import { t } from "../i18n";

/**
 * The kinds of path a maker can paint, as the editor shows them: a colour for the ribbon and a
 * little picture (and in the i18n tables a name and one line on what it does in play: `kindName`,
 * `kindWhat`).
 */
export interface KindInfo {
  id: EdgeKind;
  color: string;
  /** An icon (inner SVG, 24×24 box). */
  icon: string;
  /** Closed until someone opens it (drawn dashed). */
  closed?: boolean;
}

export const KINDS: KindInfo[] = [
  { id: "walk", color: "#8cc860", icon: '<path d="M4 19c4-8 8 2 16-12"/>' },
  { id: "bridge", color: "#ffa56c", icon: '<path d="M3 15c4-4 14-4 18 0"/><path d="M6 12.5v5M10 11v7M14 11v7M18 12.5v5"/>', closed: true },
  { id: "tunnel", color: "#a57cf2", icon: '<path d="M3 19c2-9 5-13 9-13s7 4 9 13"/><path d="M9 19v-4a3 3 0 0 1 6 0v4"/>', closed: true },
  { id: "dig", color: "#58b2f2", icon: '<path d="M4 8h16"/><path d="M12 8v10M8.5 14.5 12 18l3.5-3.5"/>', closed: true },
  { id: "blast", color: "#ff6e58", icon: '<path d="M8 4v16M16 4v16"/><path d="M8 9l3 2-3 3M16 8l-3 3 3 2"/>', closed: true },
  { id: "drop", color: "#ff8cc0", icon: '<path d="M4 6h8v14"/><path d="M16 9v9M13 15l3 3 3-3"/>' },
  { id: "climb", color: "#4e9a2c", icon: '<path d="M7 21V3M17 21V3"/><path d="M7 7h10M7 12h10M7 17h10"/>' },
  { id: "lift", color: "#3ecfc6", icon: '<path d="M12 20V5M8 9l4-4 4 4"/><circle cx="12" cy="20" r="1.6"/>' },
  { id: "spirit", color: "#8c9ed8", icon: '<path d="M3 15c4-4 14-4 18 0"/><path d="M12 5v3M8 6l1 2M16 6l-1 2"/>', closed: true },
  { id: "bounce", color: "#3ecfc6", icon: '<path d="M4 13c0-5 16-5 16 0z"/><path d="M12 13v6M9 4l3-2 3 2"/>' },
  { id: "cart", color: "#dcc8b0", icon: '<rect x="5" y="9" width="14" height="7" rx="1.5"/><circle cx="8.5" cy="18" r="1.6"/><circle cx="15.5" cy="18" r="1.6"/>' },
  { id: "gust", color: "#c9d9ec", icon: '<path d="M3 9h11a3 3 0 1 0-3-3"/><path d="M3 14h15a3 3 0 1 1-3 3"/>' },
  { id: "crumble", color: "#d08a5e", icon: '<path d="M3 13h18"/><path d="M6 13l-1 4M11 13l1 5M16 13l-1 3"/>' },
  { id: "gate", color: "#ffc93c", icon: '<path d="M5 20V6M19 20V6M5 9h14M5 15h14M9 9v6M13 9v6"/>' },
  { id: "door", color: "#b48cf2", icon: '<path d="M7 21V8l5-5 5 5v13z"/><path d="M12 9v6"/>' },
  { id: "rune", color: "#8c7cf0", icon: '<circle cx="6" cy="16" r="3"/><circle cx="18" cy="8" r="3"/><path d="M9 14.5l6-5"/>' },
  { id: "updraft", color: "#a9d8f0", icon: '<path d="M8 20V8M12 20V4M16 20V8"/><path d="M6 10l2-2 2 2M10 6l2-2 2 2M14 10l2-2 2 2"/>' },
  // Coral Cove.
  { id: "tide", color: "#5fd8cc", icon: '<path d="M3 15c3-2 6 2 9 0s6-2 9 0"/><path d="M3 19c3-2 6 2 9 0s6-2 9 0"/><path d="M6 11c2-2 10-2 12 0"/>' },
  { id: "lagoon", color: "#2aa8c8", icon: '<path d="M3 13c3-2 6 2 9 0s6-2 9 0"/><path d="M3 18c3-2 6 2 9 0s6-2 9 0"/><path d="M8 9h8l-1.5 2.5h-5z"/>' },
];

export const KIND: Record<EdgeKind, KindInfo> = Object.fromEntries(KINDS.map((k) => [k.id, k])) as Record<EdgeKind, KindInfo>;

/** A kind's name ("Bridge gap"), in the player's language. */
export const kindName = (k: EdgeKind): string => t(`kind.${k}.name`);
/** What a kind does in play, in a line. */
export const kindWhat = (k: EdgeKind): string => t(`kind.${k}.what`);

/** Kinds that run up from their low end. */
export const UP_KINDS: EdgeKind[] = ["climb", "lift", "bounce", "updraft"];
/** Kinds a light point can power. */
export const POWERED: EdgeKind[] = ["door", "lift", "rune"];
