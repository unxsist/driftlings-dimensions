import { en } from "./en";
import { isLocale, queryLocale, type Locale } from "./locales";
import type { Key, Msg, Pack, Plural } from "./types";
import { onSettings, settings } from "../ui/settings";

export { LOCALES, LOCALE_NAMES, detectLocale, isLocale, type Locale } from "./locales";
export type { Key } from "./types";

/**
 * The game's words in the player's language: `t("menu.play")`, `t("hud.home", { n: 3 })`.
 *
 * English (`en.ts`) is the source and is always here; another language's tables (`nl.ts`,
 * `fr.ts`, `de.ts`) load when it's picked, before anything on the page says a word (this module
 * waits for them at the top level). A missing word falls back to English.
 *
 * In a message:
 *   - `{name}`: a value from `vars` (numbers are written the language's way: 1.250 / 1,250);
 *   - `{tap:Tap|Click}`: the first words on a touch screen, the second with a mouse;
 *     `{flag:yes|no}` likewise picks by a true or false value in `vars`;
 *   - plural forms (`{ one, other }`) are picked by `Intl.PluralRules` from `vars.n`.
 *
 * The language is a setting (Settings → Gameplay), first guessed from the browser; `?lang=de`
 * forces one for a visit. Switching it reloads the tables and tells `onLocale` listeners, so
 * screens that can say their words again do so at once.
 */
export type Vars = Record<string, string | number | boolean | undefined>;

const LOADERS: Record<Exclude<Locale, "en">, () => Promise<{ default: Pack }>> = {
  nl: () => import("./nl"),
  fr: () => import("./fr"),
  de: () => import("./de"),
};

/** Sent on `window` when the language changes (after its tables are in). */
export const LOCALE_EVENT = "driftlings:locale";

let current: Locale = "en";
let pack: Pack | null = null;
const listeners = new Set<(l: Locale) => void>();

async function packOf(l: Locale): Promise<Pack | null> {
  if (l === "en") return null;
  return (await LOADERS[l]()).default;
}

function savedLocale(): Locale {
  try {
    const l = settings().gameplay.language;
    return isLocale(l) ? l : "en";
  } catch {
    return "en";
  }
}

/** The language in use. */
export const locale = (): Locale => current;

/** Switch language: load its tables, then tell everyone listening. */
export async function setLocale(l: Locale): Promise<void> {
  if (l === current) return;
  let next: Pack | null;
  try {
    next = await packOf(l);
  } catch (e) {
    console.warn(`[i18n] couldn't load ${l}:`, e);
    return;
  }
  current = l;
  pack = next;
  cache.clear();
  markDocument();
  for (const f of listeners) f(l);
  if (typeof dispatchEvent === "function") dispatchEvent(new Event(LOCALE_EVENT));
}

/** Hear language changes. Returns how to stop. */
export function onLocale(f: (l: Locale) => void): () => void {
  listeners.add(f);
  return () => listeners.delete(f);
}

function markDocument() {
  if (typeof document !== "undefined") document.documentElement.lang = current;
}

// The language to start in: the address's, else the saved (or browser-guessed) setting.
{
  const want = queryLocale() ?? savedLocale();
  try {
    pack = await packOf(want);
    current = want;
  } catch (e) {
    console.warn(`[i18n] couldn't load ${want}, staying in English:`, e);
  }
  markDocument();
  // The setting changing (Settings → Gameplay) switches language live.
  let saved = savedLocale();
  try {
    onSettings(() => {
      const l = savedLocale();
      if (l === saved) return;
      saved = l;
      void setLocale(l);
    });
  } catch {
    /* no settings here (a test): the language stays as it is */
  }
}

// ─── Formatting ─────────────────────────────────────────────────────────────
const cache = new Map<string, Intl.NumberFormat | Intl.PluralRules | Intl.ListFormat>();
function intl<T extends Intl.NumberFormat | Intl.PluralRules | Intl.ListFormat>(key: string, make: () => T): T {
  let f = cache.get(key) as T | undefined;
  if (!f) cache.set(key, (f = make()));
  return f;
}

/** A number the language's way (1,250 · 1.250 · 1 250), with `digits` decimals if given. */
export function num(n: number, digits?: number): string {
  return intl(`n${digits ?? ""}`, () => new Intl.NumberFormat(current, digits === undefined ? {} : { minimumFractionDigits: digits, maximumFractionDigits: digits })).format(n) as string;
}
/** A share as a percentage (0.85 → 85% · 85 %). */
export function pct(v: number): string {
  return intl("pct", () => new Intl.NumberFormat(current, { style: "percent", maximumFractionDigits: 0 })).format(v) as string;
}
/** "a, b and c" in the language's words. */
export function list(items: string[]): string {
  return intl("list", () => new Intl.ListFormat(current, { type: "conjunction" })).format(items);
}
/** Minutes and seconds, "1:05". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** On a touch screen without a mouse, help says "tap" (`{tap:…|…}`). */
function touch(): boolean {
  try {
    return matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches;
  } catch {
    return false;
  }
}

const PLACE = /\{(\w+)(?::([^{}]*))?\}/g;

/** Fill a message's placeholders. */
export function fill(text: string, vars?: Vars): string {
  return text.replace(PLACE, (whole, name: string, choice: string | undefined) => {
    if (choice !== undefined) {
      const [yes, no = ""] = choice.split("|");
      const on = name === "tap" && vars?.tap === undefined ? touch() : !!vars?.[name];
      return on ? yes! : no;
    }
    const v = vars?.[name];
    if (v === undefined) return whole;
    return typeof v === "number" ? num(v) : String(v);
  });
}

function pickForm(m: Msg, vars?: Vars): string {
  if (typeof m === "string") return m;
  const n = Number(vars?.n ?? 0);
  const form = intl("plural", () => new Intl.PluralRules(current)).select(n) as keyof Plural;
  return m[form] ?? m.other;
}

/** The game's words for `key`, in the player's language. */
export function t(key: Key, vars?: Vars): string {
  const m = (pack?.ui[key] ?? en[key]) as Msg;
  return fill(pickForm(m, vars), vars);
}

/** Whether there are words for this key (for keys made from data: a prop, a problem). */
export const has = (key: string): key is Key => Object.prototype.hasOwnProperty.call(en, key);

/** The words for a key made from data, or `fallback` (with its placeholders filled) if there are none. */
export function tOr(key: string, fallback: string, vars?: Vars): string {
  return has(key) ? t(key, vars) : fill(fallback, vars);
}

// ─── Levels and demos ───────────────────────────────────────────────────────
/** A campaign level's name (`fallback`: its own, from the level file, which is the English). */
export function levelName(key: string, fallback: string): string {
  return (pack?.levels as Record<string, { name: string }> | undefined)?.[key]?.name ?? fallback;
}
/** A campaign level's hint, in the player's language. */
export function levelHint(key: string, fallback: string | undefined): string | undefined {
  if (fallback === undefined) return undefined;
  return (pack?.levels as Record<string, { hint: string }> | undefined)?.[key]?.hint ?? fallback;
}
/** A teaching demo's name and caption. */
export function demoName(key: string, fallback: string): string {
  return (pack?.demos as Record<string, { name: string }> | undefined)?.[key]?.name ?? fallback;
}
export function demoCaption(key: string, fallback: string): string {
  return (pack?.demos as Record<string, { caption: string }> | undefined)?.[key]?.caption ?? fallback;
}
/** The language's words for level problems (none for English: levels3's own are the English). */
export const problemTexts = (): Record<string, string> | null => pack?.problems ?? null;
