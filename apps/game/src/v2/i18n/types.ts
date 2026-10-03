import type { CAMPAIGN3, DemoKey, ProblemKey } from "@driftlings/levels3";
import type { en } from "./en.ts";

/**
 * The shape every language's tables take. English (`en.ts`) is the source: its keys are the keys,
 * and each other language must give every one of them (a missing key is a type error), a plain
 * string where English has one and plural forms where English has them.
 */

/** Plural forms, picked by `Intl.PluralRules` from the `n` placeholder. `other` is always there. */
export interface Plural {
  zero?: string;
  one?: string;
  two?: string;
  few?: string;
  many?: string;
  other: string;
}
export type Msg = string | Plural;

type En = typeof en;
/** Every key the game says something by. */
export type Key = keyof En;
/** A language's words for the whole interface. */
export type Messages = { [K in Key]: En[K] extends string ? string : Plural };

/** The campaign's levels, by file name. */
export type CampaignLevel = (typeof CAMPAIGN3)[number];
/**
 * The campaign levels' names and hints in another language (English comes from the level files
 * themselves). Every campaign level must be here.
 */
export type LevelTexts = Record<CampaignLevel, { name: string; hint: string }>;
/** The teaching demos' names and captions in another language (English is in the demo files). */
export type DemoTexts = Record<DemoKey, { name: string; caption: string }>;

/**
 * A level's problems in another language (English is levels3's `PROBLEM_TEXT`): each message with
 * the same `{placeholders}`, and the subjects and kinds of path they're made from.
 */
export type ProblemTexts = Record<ProblemKey, string>;

/** Everything one language brings (loaded when it's picked). */
export interface Pack {
  ui: Messages;
  levels: LevelTexts;
  demos: DemoTexts;
  problems: ProblemTexts;
}
