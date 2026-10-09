// The game's words for the Godot port: the web build's language tables (apps/game/src/v2/i18n)
// written as JSON into godot/i18n/<lang>.json, which godot/src/Ui/Words.cs reads. English is the
// source: its `ui` table, the campaign levels' own names and hints, and levels3's problem texts;
// the other languages bring their packs. Run after changing a table:
//   apps/api/node_modules/.bin/tsx scripts/port/i18n.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { CAMPAIGN3, parseSpec, PROBLEM_TEXT } from "../../packages/levels3/src/index.ts";
import { en } from "../../apps/game/src/v2/i18n/en.ts";
import nl from "../../apps/game/src/v2/i18n/nl.ts";
import fr from "../../apps/game/src/v2/i18n/fr.ts";
import de from "../../apps/game/src/v2/i18n/de.ts";

const OUT = "godot/i18n";
mkdirSync(OUT, { recursive: true });
const levels: Record<string, { name: string; hint: string }> = {};
for (const name of [...CAMPAIGN3, "prologue"]) {
  const spec = parseSpec(readFileSync(`packages/levels3/levels/${name}.level.json5`, "utf8"));
  levels[name] = { name: spec.name, hint: spec.hint ?? "" };
}
const packs = { en: { ui: en, levels, demos: {}, problems: PROBLEM_TEXT }, nl, fr, de };
for (const [lang, pack] of Object.entries(packs)) {
  writeFileSync(`${OUT}/${lang}.json`, JSON.stringify(pack, null, 1) + "\n");
  console.log(`${OUT}/${lang}.json: ${Object.keys(pack.ui).length} words`);
}
