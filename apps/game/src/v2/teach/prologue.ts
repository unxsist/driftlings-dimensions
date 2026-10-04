import { hasSeen, lastPlayed, markSeen } from "../ui/progress";

/**
 * The first lesson: a tiny islet before the campaign (`packages/levels3/levels/prologue.level.json5`,
 * not in CAMPAIGN3), where one Driftling walks a short path and the coach (teach/coach.ts) teaches
 * looking round, the portal and home, letting them out, and a signpost, by doing. Play leads there
 * the first time; it can be played again from Settings › Gameplay and How it works.
 */
export const PROLOGUE_FILE = "prologue";
export const PROLOGUE_URL = "/play.html?prologue";
const DONE = "lesson:first";

/** The first lesson has been played to its end, or skipped. */
export const prologueDone = (): boolean => hasSeen(DONE);
/** What the lesson teaches by doing (the guide, and that a long fall is the end): level 1's card needn't teach it again. */
const TAUGHT = ["skill:guide", "mech:drop"];
/** The first lesson is done: played to its end (`finished`, and what it taught is known), or skipped. */
export const markPrologueDone = (finished = false) => markSeen(finished ? [DONE, ...TAUGHT] : [DONE]);
/** Play takes someone new to the first lesson: never played it, never started a level. */
export const wantsPrologue = (): boolean => !prologueDone() && !lastPlayed();
