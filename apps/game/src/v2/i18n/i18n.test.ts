import { describe, expect, it } from "vitest";
import { CAMPAIGN3, DEMOS, PROBLEM_TEXT, parseSpec } from "@driftlings/levels3";
import { en } from "./en";
import nl from "./nl";
import fr from "./fr";
import de from "./de";
import { BOOT_KEYS, bootScript } from "./boot";
import { detectLocale } from "./locales";
import type { Msg, Pack } from "./types";
import catalogSource from "../world/kitCatalog.ts?raw";

/**
 * Every language says everything English does, with the same placeholders, choices and markup;
 * every campaign level, demo, problem and prop has its words in every language.
 */
const PACKS: Record<string, Pack> = { nl, fr, de };
/** The level and demo files, by name (as the game reads them). */
const byName = (files: Record<string, string>, ext: string) => new Map(Object.entries(files).map(([f, text]) => [f.split("/").pop()!.replace(ext, ""), text]));
const LEVELS = byName(import.meta.glob("../../../../../packages/levels3/levels/*.level.json5", { query: "?raw", import: "default", eager: true }) as Record<string, string>, ".level.json5");
const DEMO_FILES = byName(import.meta.glob("../../../../../packages/levels3/demos/*.demo.json5", { query: "?raw", import: "default", eager: true }) as Record<string, string>, ".demo.json5");
const levelFile = (key: string) => parseSpec(LEVELS.get(key) ?? "{}");

const forms = (m: Msg): string[] => (typeof m === "string" ? [m] : Object.values(m).filter((v): v is string => typeof v === "string"));
/** The `{name}` placeholders a message fills (a choice `{tap:…|…}` counts as `tap?`; `{lname}`, the same name in lower case, counts as `{name}`). */
const placeholders = (m: Msg) => new Set(forms(m).flatMap((f) => [...f.matchAll(/\{(\w+)(:[^{}]*)?\}/g)].map((x) => (x[2] ? `${x[1]}?` : x[1] === "lname" ? "name" : x[1]!))));
/** The markup tags, in order (attributes aside). */
const tags = (m: Msg) => forms(m).map((f) => [...f.matchAll(/<\/?([a-z]+)/g)].map((x) => x[0]).join(" "));
const sorted = (s: Set<string>) => [...s].sort();

describe("the language tables", () => {
  for (const [lang, pack] of Object.entries(PACKS)) {
    describe(lang, () => {
      it("has every key English has, and no others", () => {
        const ui = pack.ui as Record<string, Msg>;
        expect(Object.keys(ui).filter((k) => !(k in en))).toEqual([]);
        expect(Object.keys(en).filter((k) => !(k in ui))).toEqual([]);
      });

      it("fills the same placeholders and choices, with the same markup", () => {
        const ui = pack.ui as Record<string, Msg>;
        const bad: string[] = [];
        for (const [k, m] of Object.entries(en) as [string, Msg][]) {
          const t = ui[k];
          if (t === undefined) continue;
          if ((typeof m === "string") !== (typeof t === "string")) bad.push(`${k}: plural forms differ`);
          if (sorted(placeholders(m)).join() !== sorted(placeholders(t)).join()) bad.push(`${k}: {${sorted(placeholders(t))}} ≠ {${sorted(placeholders(m))}}`);
          const want = tags(m)[0] ?? "", got = tags(t);
          if (got.some((g) => g !== want)) bad.push(`${k}: markup ${got.join(" | ")} ≠ ${want}`);
          if (typeof t !== "string" && !t.other) bad.push(`${k}: no "other" form`);
        }
        expect(bad).toEqual([]);
      });

      it("names the editor's new points with plain letters (a level's names allow only those)", () => {
        for (const k of ["point", "fork", "beacon", "path", "start", "home"] as const) expect(pack.ui[`create.id.${k}`]).toMatch(/^[a-z]{1,16}$/);
      });

      it("says no word left empty, but where English leaves room", () => {
        const empty = Object.entries(pack.ui as Record<string, Msg>).filter(([k, m]) => forms(m).some((f) => !f.trim()) && k !== "settings.applyMore");
        expect(empty.map(([k]) => k)).toEqual([]);
      });

      it("never says lemmings, and keeps Driftlings as it is (capitalised, never re-pluralised)", () => {
        const words = [
          ...Object.values(pack.ui as Record<string, Msg>).flatMap(forms),
          ...Object.values(pack.levels).flatMap((l) => [l.name, l.hint]),
          ...Object.values(pack.demos).flatMap((d) => [d.name, d.caption]),
          ...Object.values(pack.problems),
        ].join("\n");
        expect(words).not.toMatch(/lemming/i);
        expect(words).not.toMatch(/\bdriftling/);
        expect(words).not.toMatch(/\bDriftlinge\b|\bDriftlingen\b|\bDriftlingi/);
      });

      it("has a name and a hint for every campaign level", () => {
        for (const key of CAMPAIGN3) {
          const own = levelFile(key);
          const words = pack.levels[key];
          expect(words?.name?.trim(), `${lang} ${key} name`).toBeTruthy();
          if (own.hint) expect(words?.hint?.trim(), `${lang} ${key} hint`).toBeTruthy();
        }
        expect(Object.keys(pack.levels).sort()).toEqual([...CAMPAIGN3].sort());
      });

      it("has a name and a caption for every teaching demo", () => {
        for (const key of DEMOS) {
          expect(pack.demos[key]?.name?.trim(), `${lang} ${key}`).toBeTruthy();
          expect(pack.demos[key]?.caption?.trim(), `${lang} ${key}`).toBeTruthy();
        }
      });

      it("says every level problem, with the same placeholders", () => {
        const bad: string[] = [];
        for (const [k, m] of Object.entries(PROBLEM_TEXT)) {
          const t = (pack.problems as Record<string, string>)[k];
          if (!t?.trim()) bad.push(`${k}: missing`);
          else if (sorted(placeholders(m)).join() !== sorted(placeholders(t)).join()) bad.push(`${k}: {${sorted(placeholders(t))}} ≠ {${sorted(placeholders(m))}}`);
        }
        expect(bad).toEqual([]);
      });
    });
  }
});

describe("the English source", () => {
  it("gives every campaign level a name and a hint in its file", () => {
    for (const key of CAMPAIGN3) {
      const own = levelFile(key);
      expect(own.name?.trim(), key).toBeTruthy();
      expect(own.hint?.trim(), key).toBeTruthy();
    }
  });

  it("gives every demo a caption in its file", () => {
    expect(DEMO_FILES.size).toBeGreaterThan(0);
    for (const [f, text] of DEMO_FILES) {
      const spec = parseSpec(text);
      expect(spec.demo?.caption?.trim(), f).toBeTruthy();
    }
  });

  it("names every prop on Dress's shelves (world/kitCatalog.ts), and nothing else", () => {
    const src = catalogSource;
    const parts = new Set([
      ...[...src.matchAll(/\bP\("([a-z_]+)", "([a-z_0-9]+)"/g)].map((m) => `prop.${m[1]}.${m[2]}`),
      ...[...src.matchAll(/\bC\("([a-z_0-9]+)"/g)].map((m) => `prop.clutter.${m[1]}`),
    ]);
    const named = new Set(Object.keys(en).filter((k) => k.startsWith("prop.")));
    expect([...parts].filter((p) => !named.has(p))).toEqual([]);
    expect([...named].filter((p) => !parts.has(p))).toEqual([]);
  });
});

describe("the boot script", () => {
  it("carries each page's first words in every language", () => {
    const s = bootScript();
    for (const pack of Object.values(PACKS)) for (const k of BOOT_KEYS) expect(s).toContain(JSON.stringify(pack.ui[k]).slice(1, -1).replace(/</g, "\\u003c"));
  });
});

describe("picking a language", () => {
  it("takes the first one the game speaks from the browser's list, else English", () => {
    expect(detectLocale(["nl-NL", "en"])).toBe("nl");
    expect(detectLocale(["en-GB", "nl"])).toBe("en");
    expect(detectLocale(["es", "de-AT"])).toBe("de");
    expect(detectLocale(["fr-BE"])).toBe("fr");
    expect(detectLocale(["ja", "es"])).toBe("en");
    expect(detectLocale([])).toBe("en");
  });
});

describe("t()", async () => {
  const i18n = await import("./index");

  it("fills placeholders, picks the mouse's words away from a touch screen, and numbers the language's way", async () => {
    expect(i18n.t("hud.out", { n: 3, total: 10 })).toBe("3/10 out");
    expect(i18n.t("galaxy.toPlay")).toBe("click to play");
    expect(i18n.t("galaxy.toPlay", { tap: true })).toBe("tap to play");
    expect(i18n.t("galaxy.best", { score: i18n.num(12345), n: 4 })).toBe("best 12,345 · 4 home");
    await i18n.setLocale("nl");
    expect(i18n.locale()).toBe("nl");
    expect(i18n.t("galaxy.best", { score: i18n.num(12345), n: 4 })).toBe("record 12.345 · 4 thuis");
    expect(i18n.t("galaxy.toPlay", { tap: true })).toBe("tik om te spelen");
  });

  it("picks plural forms with Intl.PluralRules", async () => {
    await i18n.setLocale("nl");
    expect(i18n.t("hub.likes", { n: 1 })).toBe("1 hartje");
    expect(i18n.t("hub.likes", { n: 3 })).toBe("3 hartjes");
    await i18n.setLocale("fr");
    // French counts nought as one.
    expect(i18n.t("land.countBrooks", { n: 0 })).toBe("0 ruisseau");
    expect(i18n.t("land.countBrooks", { n: 2 })).toBe("2 ruisseaux");
    await i18n.setLocale("de");
    expect(i18n.t("sheet.days", { n: 1 })).toBe("1 Tag");
    expect(i18n.t("sheet.days", { n: 5 })).toBe("5 Tage");
    await i18n.setLocale("en");
  });

  it("says campaign levels in the language, and keeps a community level's own words", async () => {
    await i18n.setLocale("de");
    expect(i18n.levelName("first-steps", "First Steps")).toBe("Erste Schritte");
    expect(i18n.levelName("some-community-island", "Mossy Hill")).toBe("Mossy Hill");
    await i18n.setLocale("en");
    expect(i18n.levelName("first-steps", "First Steps")).toBe("First Steps");
  });
});
