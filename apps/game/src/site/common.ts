import "./site.css";
import { LOCALES, LOCALE_NAMES, detectLocale, isLocale, setLocale, type Locale } from "../v2/i18n";
import { setSiteLang, w, type SiteKey } from "./words";

/**
 * What every page of the website shares: its language (the visitor's pick, else their browser's),
 * the words set into the page's `data-w` elements, the language picker in the footer, the fonts,
 * and plain reads from the community server (no account, no token: a visitor is only looking).
 */

const LANG_KEY = "driftlings.site.lang";

/** The language to speak: the visitor's pick, else the first of their browser's the site speaks. */
function pickLang(): Locale {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (isLocale(saved)) return saved;
  } catch {
    // (Storage off: the browser's language.)
  }
  return detectLocale();
}

let lang: Locale = "en";
export const siteLang = () => lang;

/** Say everything marked `data-w` (text) and `data-w-aria` (labels) in the site's language. */
function sayAll() {
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll<HTMLElement>("[data-w]")) el.textContent = w(el.dataset.w as SiteKey);
  for (const el of document.querySelectorAll<HTMLElement>("[data-w-aria]")) el.setAttribute("aria-label", w(el.dataset.wAria as SiteKey));
}

/** Whether the visitor wants things still (no footage playing, nothing gliding in). */
export const stillness = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Numbers in the site's language. */
export const num = (n: number) => new Intl.NumberFormat(lang).format(n);

/**
 * Start a page: fonts, language, words. `render` draws what's made from data (again when the
 * language changes).
 */
export async function startPage(render: () => void): Promise<void> {
  const fonts = document.createElement("link");
  fonts.rel = "stylesheet";
  fonts.href = "https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Nunito:wght@500;600;700;800&display=swap";
  document.head.append(fonts);
  lang = pickLang();
  setSiteLang(lang);
  await setLocale(lang);
  sayAll();
  render();
  const picker = document.querySelector<HTMLSelectElement>("#lang");
  if (picker) {
    picker.replaceChildren(...LOCALES.map((l) => new Option(LOCALE_NAMES[l], l, l === lang, l === lang)));
    picker.onchange = async () => {
      if (!isLocale(picker.value)) return;
      lang = picker.value;
      try {
        localStorage.setItem(LANG_KEY, lang);
      } catch {
        // (Storage off: this visit only.)
      }
      setSiteLang(lang);
      await setLocale(lang);
      sayAll();
      render();
    };
  }
}

/** Where the community server is (the build's `VITE_API_URL`; the dev server proxies `/api`). */
export const apiBase = (): string => (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

/** GET a path on the community server, or null when it's out of reach or says no. */
export async function apiGet<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  try {
    const r = await fetch(`${apiBase()}${path}`, { signal: signal ?? AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

/** An element with a class and children (text or nodes). */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...kids);
  return e;
}
