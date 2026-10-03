// Loaded by vite.config.ts as well as the app, so its imports name their files whole.
import { LOCALES, type Locale } from "./locales.ts";
import type { Key, Pack } from "./types.ts";
import nl from "./nl.ts";
import fr from "./fr.ts";
import de from "./de.ts";

/**
 * The pages' first words (the title and the loading screen's line, marked `data-i18n` in each
 * page's HTML) in the player's language before any of the game's code has loaded. vite.config.ts
 * puts this small script inline at the foot of every page; it picks the language the same way
 * i18n/index.ts does (`?lang=`, the saved setting, the browser's languages), sets `<html lang>`,
 * and swaps the words in. Built from the real tables, so it can never say something different.
 */
export const BOOT_KEYS: Key[] = ["page.menu", "page.galaxy", "page.community", "page.create", "load.portal", "load.growing", "load.galaxy", "load.rowing", "load.workshop"];

const PACKS: Record<Exclude<Locale, "en">, Pack> = { nl, fr, de };

/** The inline script, as source. */
export function bootScript(): string {
  const words: Record<string, Record<string, string>> = {};
  for (const [l, p] of Object.entries(PACKS)) words[l] = Object.fromEntries(BOOT_KEYS.map((k) => [k, p.ui[k] as string]).filter(([, v]) => typeof v === "string"));
  return `(function(){var W=${JSON.stringify(words).replace(/</g, "\\u003c")},L=${JSON.stringify(LOCALES)},l=null;
try{var q=new URLSearchParams(location.search).get("lang");if(L.indexOf(q)>=0)l=q}catch(e){}
if(!l)try{var s=JSON.parse(localStorage.getItem("driftlings.settings")||"null"),g=s&&s.gameplay&&s.gameplay.language;if(L.indexOf(g)>=0)l=g}catch(e){}
if(!l){var n=navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||""];for(var i=0;i<n.length&&!l;i++){var c=String(n[i]).slice(0,2).toLowerCase();if(L.indexOf(c)>=0)l=c}}
l=l||"en";document.documentElement.lang=l;var d=W[l];if(!d)return;
var e=document.querySelectorAll("[data-i18n]");for(var j=0;j<e.length;j++){var k=e[j].getAttribute("data-i18n");if(d[k])e[j].textContent=d[k]}})();`;
}
