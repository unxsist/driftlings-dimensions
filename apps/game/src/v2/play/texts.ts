import type { Skill } from "@driftlings/pathsim";
import type { NewThing } from "../hud/cards";
import type { FeltColor } from "../ui/kit";
import { has, t } from "../i18n";
import { CAMPAIGN3 } from "@driftlings/levels3";

/**
 * What the play screen says, in the player's language (i18n/en.ts and the other tables): the
 * worlds' names and stories, the mechanics met for the first time, what each skill does, and how
 * to use it. Functions, not constants, so a language picked mid-game is used from then on.
 */

/** How many of the campaign's first levels (the Meadow's first) speak of par as a star to aim for, not "par". */
const SOFT_PAR_LEVELS = 5;
/** Whether this level (a campaign key) shows par softly: "★ by 0:45" rather than "par 0:45". */
export const softPar = (key: string): boolean => {
  const at = (CAMPAIGN3 as readonly string[]).indexOf(key);
  return at >= 0 && at < SOFT_PAR_LEVELS;
};
/** Par as the HUD's sign and the intro card show it: a star to aim for in the first levels, else "par". */
export const parText = (key: string, time: string, intro = false): string =>
  softPar(key) ? `<i class="star" aria-hidden="true"></i>${t("hud.starBy", { time })}` : intro ? t("intro.par", { par: time }) : t("hud.par", { time });

/** A world's name ("The Meadow"). */
export const worldName = (world: string): string => (has(`world.${world}.name`) ? t(`world.${world}.name` as never) : world);
/** A world's name with no article, for lists and buttons ("Meadow"). */
export const worldPlain = (world: string): string => (has(`world.${world}.plain`) ? t(`world.${world}.plain` as never) : world);

/** A few lines on why the Driftlings drift, the first time a world is visited. */
export const worldStory = (world: string): string | undefined => (has(`world.${world}.story`) ? t(`world.${world}.story` as never) : undefined);

/** Each mechanic's felt dot colour, for the intro card the first time a level has one. */
const MECH_COLOR: Record<string, FeltColor> = {
  stone: "lilac", spirit: "teal", bounce: "rose", cart: "butter", gust: "sky", crumble: "lilac", gate: "butter", light: "gold", door: "lilac",
  rune: "teal", updraft: "sky", tide: "teal", lagoon: "sky", drop: "rose",
};

/** A path mechanic's name and line, for the intro card the first time a level has one. */
export function mech(kind: string): NewThing | undefined {
  const color = MECH_COLOR[kind];
  if (!color || !has(`mech.${kind}.name`)) return undefined;
  return { color, name: t(`mech.${kind}.name` as never), text: t(`mech.${kind}.text` as never) };
}

/** A skill's name as the shelf shows it ("guide"). */
export const skillName = (s: Skill): string => t(`skill.${s}.name`);
/** A skill's name as a heading ("Guide"). */
export const skillTitle = (s: Skill): string => t(`skill.${s}.title`);
/** What the armed skill will do. */
export const what = (s: Skill): string => t(`skill.${s}.what`);
/** How to use a skill, shown for a moment when it's picked. */
export const intro = (s: Skill): string => t(`skill.${s}.intro`);
