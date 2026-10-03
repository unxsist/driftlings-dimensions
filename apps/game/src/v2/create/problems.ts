import { PROBLEM_TEXT, problemWords } from "@driftlings/levels3";
import { problemTexts, t } from "../i18n";

/** A level problem as the checklist and the share card get it: from `validate()` here, or from the server. */
export interface ProblemLike {
  code: string;
  msg?: string;
  params?: Record<string, string | number>;
  text: string;
}

/**
 * A problem with a level in the player's language: `validate()`'s message (`msg`) filled from its
 * params with the language's words (English: levels3's `PROBLEM_TEXT`). The server's own word
 * check has words of its own; anything else unknown keeps the English it came with.
 */
export function problemText(p: ProblemLike): string {
  if (p.code === "words") return t("create.kinder");
  if (!p.msg || !Object.prototype.hasOwnProperty.call(PROBLEM_TEXT, p.msg)) return p.text;
  const words = problemTexts();
  return problemWords(words ? { ...PROBLEM_TEXT, ...words } : PROBLEM_TEXT, p.msg, p.params);
}
