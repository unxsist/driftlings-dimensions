/**
 * The languages the game speaks, and how it picks one on a first launch. Kept free of anything
 * else (no settings, no tables), so the settings, the boot script and the tests can all use it.
 */
export const LOCALES = ["en", "nl", "fr", "de"] as const;
export type Locale = (typeof LOCALES)[number];

/** Each language by its own name (the settings list them so, with no flags). */
export const LOCALE_NAMES: Record<Locale, string> = { en: "English", nl: "Nederlands", fr: "Français", de: "Deutsch" };

export const isLocale = (v: unknown): v is Locale => typeof v === "string" && (LOCALES as readonly string[]).includes(v);

/**
 * The player's language from the browser's list (`navigator.languages`): the first one the game
 * speaks (nl*, fr*, de* or en*), else English.
 */
export function detectLocale(langs: readonly string[] = browserLanguages()): Locale {
  for (const l of langs) {
    const code = String(l).slice(0, 2).toLowerCase();
    if (isLocale(code)) return code;
  }
  return "en";
}

function browserLanguages(): readonly string[] {
  try {
    if (typeof navigator === "undefined") return [];
    return navigator.languages?.length ? navigator.languages : navigator.language ? [navigator.language] : [];
  } catch {
    return [];
  }
}

/** A language forced by the address (`?lang=de`, for testing and screenshots), if any. */
export function queryLocale(): Locale | null {
  try {
    if (typeof location === "undefined") return null;
    const v = new URLSearchParams(location.search).get("lang");
    return isLocale(v) ? v : null;
  } catch {
    return null;
  }
}
