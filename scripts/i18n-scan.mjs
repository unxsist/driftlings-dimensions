#!/usr/bin/env node
/**
 * Finds words a player would see that don't go through the i18n tables (apps/game/src/v2/i18n):
 * string literals in the game's UI code that look like English (a few words with spaces, or a
 * capitalised word where a label, title or text goes; in markup, its text and its title,
 * aria-label, placeholder and alt), and text in the pages' HTML without a `data-i18n` key.
 *
 *   node scripts/i18n-scan.mjs          lists what it finds (exit 1 if anything)
 *   node scripts/i18n-scan.mjs --all    also lists what the allowlist lets through, and why
 *
 * Files and strings that are fine as they are go in SKIP_FILES and ALLOW, each with its reason
 * (developer tools, debug output, brand names, file formats).
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SRC = join(ROOT, "apps/game/src/v2");
const showAll = process.argv.includes("--all");

/** Whole files that aren't player-facing (or are knowingly English), by path prefix under src/v2. */
const SKIP_FILES = {
  "i18n/": "the tables themselves",
  "graph/": "the old 2D dev editor (graph.html), a developer tool",
  "hub/mod.ts": "the moderators' page (mod.html): admin-only, stays English",
  "gfx/stats.ts": "the F3 performance panel: frame times and GPU numbers for developers",
  "ui/hang.ts": "the rigging's self-check messages are for developers (console)",
  "net/": "the API client: its messages are the server's, shown to players through failText()",
};
/** Single strings that look like English but aren't words for the player. */
const ALLOW = [
  { file: "create/ui/islands.ts", text: "Save to the game", reason: "a dev-only button (import.meta.env.DEV)" },
  { file: "create/ui/islands.ts", text: "Dev: write it into packages/levels3/levels", reason: "a dev-only button's title" },
  { file: "create/ui/islands.ts", text: "made in Driftlings: Dimensions.", reason: "a comment line written into exported level files" },
  { file: "create/ui/islands.ts", text: "made in Create.", reason: "a comment line written into dev-saved level files" },
  { file: "create/ui/islands.ts", text: "Saved packages/levels3/levels/", reason: "a dev-only alert" },
  { file: "create/ui/islands.ts", text: "Couldn't save (", reason: "a dev-only alert" },
  { file: "hub/dom.ts", text: "just now", reason: "ago() is only used by the moderators' page" },
  { file: "hub/dom.ts", text: "ago", reason: "ago() is only used by the moderators' page" },
  { file: "hub/sheet.ts", text: "· Driftlings", reason: "the game's name in a share title" },
];

const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.ts$/.test(f) && !/\.(test|d)\.ts$/.test(f)) files.push(p);
  }
})(SRC);

/**
 * The string literals in a file, outside comments, with the line each starts on. A template
 * literal comes whole, its `${…}` parts as "§" (and the strings inside them on their own).
 */
function literals(src) {
  const out = [];
  let i = 0, line = 1;
  const n = src.length;
  function readTemplate() {
    let buf = "";
    const at = line;
    while (i < n) {
      const c = src[i];
      if (c === "\\") { buf += src[i + 1] ?? ""; i += 2; continue; }
      if (c === "\n") line++;
      if (c === "`") { i++; break; }
      if (c === "$" && src[i + 1] === "{") {
        buf += "§";
        i += 2;
        readCode(true);
        continue;
      }
      buf += c;
      i++;
    }
    out.push({ text: buf, line: at });
  }
  function readString(q) {
    let buf = "";
    const at = line;
    while (i < n) {
      const c = src[i];
      if (c === "\\") { buf += src[i + 1] ?? ""; i += 2; continue; }
      if (c === q || c === "\n") { i++; break; }
      buf += c;
      i++;
    }
    out.push({ text: buf, line: at });
  }
  function readCode(inner) {
    let depth = 0;
    while (i < n) {
      const c = src[i], d = src[i + 1];
      if (c === "\n") { line++; i++; continue; }
      if (c === "/" && d === "/") { while (i < n && src[i] !== "\n") i++; continue; }
      if (c === "/" && d === "*") { i += 2; while (i < n && !(src[i] === "*" && src[i + 1] === "/")) { if (src[i] === "\n") line++; i++; } i += 2; continue; }
      if (c === "'" || c === '"') { i++; readString(c); continue; }
      if (c === "`") { i++; readTemplate(); continue; }
      // A regex literal (after an operator or a bracket) is skipped whole.
      if (c === "/" && /[=(,:!&|?{};[]\s*$/.test(src.slice(Math.max(0, i - 3), i))) {
        i++;
        while (i < n && src[i] !== "/" && src[i] !== "\n") {
          if (src[i] === "\\") i++;
          else if (src[i] === "[") while (i < n && src[i] !== "]") { if (src[i] === "\\") i++; i++; }
          i++;
        }
        i++;
        continue;
      }
      if (inner && c === "{") depth++;
      if (inner && c === "}") { if (depth === 0) { i++; return; } depth--; }
      i++;
    }
  }
  readCode(false);
  return out;
}

/** The felt colours and state classes a class list is made of ("peach on", "moss glow"). */
const FELTS = "cream|sage|moss|rose|pink|sky|lilac|butter|peach|coral|teal|stone|slate|gold|cobalt|on|off|glow|sel|ok|no|warn|bad|here|dim|wide";

/** Looks like code, not words: selectors, CSS, media queries, paths, keys, numbers. */
function codeLike(t) {
  if (!t || !/[A-Za-z]{2}/.test(t)) return true;
  if (/^[.#[:(]/.test(t) || /^[a-z-]+(\.[a-z0-9-]+)+$/i.test(t)) return true;
  if (/[{};]/.test(t) && /:/.test(t)) return true;
  if (/^(https?:|\/|\.\.?\/)/.test(t) || /\.(webp|png|glb|json5?|html|css|svg|js)\b/.test(t)) return true;
  if (/^[a-z][a-zA-Z0-9]*(:[a-zA-Z0-9-]+)?$/.test(t)) return true;
  if (/^[a-z0-9_ -]+$/.test(t) && !/\b(the|a|an|to|of|and|or|is|it|you|your|in|on|for|no|not|all|left|out|home|here|more|less|now)\b/.test(t)) return true;
  if (/^(rgba?|hsla?|url|var|calc|clamp|translate|matrix)\(/.test(t)) return true;
  return false;
}

/** Is this one piece of text (a text node, an attribute) English for a player? */
function englishLike(t, labelSpot) {
  // A key made up in code ("skill.§.name"), markup attributes, a selector list, or class names.
  if (/^[a-z]+(\.[a-zA-Z0-9§_-]+)+$/.test(t.trim())) return false;
  if (/\w[\w-]*="/.test(t) || /\[[a-z-]+[\]=]/.test(t)) return false;
  if (new RegExp(`^(?:(?:[a-z]+-[a-z-]+|${FELTS})(?: |$))+$`).test(t.trim())) return false;
  t = t.replace(/§/g, " ").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim();
  if (codeLike(t)) return false;
  const words = t.match(/[A-Za-z][a-z'’]+/g) ?? [];
  if (/ /.test(t) && words.length >= 2) return true;
  // One capitalised word where words for the player go.
  return labelSpot && /^[A-Z][a-z]{2,}[!?.…]?$/.test(t);
}

/** The words in a literal: text between tags, and the attributes a player reads or hears. */
function pieces(s) {
  if (!/[<>]/.test(s)) return [{ text: s, attr: false }];
  const out = [];
  for (const m of s.matchAll(/\b(title|aria-label|placeholder|alt|label)="([^"]*)"/g)) out.push({ text: m[2], attr: true });
  // Tags (and a tag cut off at either end of the literal) out; what's left is text.
  const text = s.replace(/<[^>]*>/g, "\n").replace(/^[^<]*>/, "\n").replace(/<[^>]*$/, "\n");
  for (const part of text.split("\n")) out.push({ text: part, attr: false });
  return out;
}

const found = [], allowed = [];
for (const f of files) {
  const rel = relative(SRC, f);
  const skip = Object.entries(SKIP_FILES).find(([k]) => rel.startsWith(k));
  if (skip) {
    if (showAll) allowed.push(`${rel}: (whole file) ${skip[1]}`);
    continue;
  }
  const src = readFileSync(f, "utf8");
  const lines = src.split("\n");
  for (const lit of literals(src)) {
    const lineText = lines[lit.line - 1] ?? "";
    // Imports, console output and errors for developers.
    if (/^\s*(import|export \* from|export \{)/.test(lineText)) continue;
    if (/console\.(log|warn|error|info|debug)|new Error\(|throw /.test(lineText)) continue;
    const at = lineText.indexOf(lit.text.slice(0, 16));
    const before = at > 0 ? lineText.slice(Math.max(0, at - 40), at - 1) : "";
    const labelSpot = /(label|title|name|text|textContent|placeholder|banner|hint|toast|status)\s*[:=(,]\s*$|[(,]\s*$/i.test(before);
    for (const p of pieces(lit.text)) {
      if (!englishLike(p.text, p.attr || labelSpot)) continue;
      const text = p.text.replace(/§/g, "…").replace(/\s+/g, " ").trim();
      const allow = ALLOW.find((a) => rel.includes(a.file) && text.includes(a.text));
      const entry = `${rel}:${lit.line}  ${JSON.stringify(text.length > 110 ? text.slice(0, 107) + "…" : text)}`;
      if (allow) allowed.push(`${entry}  — ${allow.reason}`);
      else found.push(entry);
    }
  }
}

// The pages: their visible text must carry a data-i18n key (the moderators' page stays English).
const PAGES = ["index.html", "play.html", "galaxy.html", "community.html", "create.html"];
for (const p of PAGES) {
  const html = readFileSync(join(ROOT, "apps/game", p), "utf8");
  for (const m of html.matchAll(/<(p|title|h1|h2|button|a)\b([^>]*)>([^<]+)</g)) {
    const [, tag, attrs, text] = m;
    if (!text.trim() || /data-i18n=/.test(attrs)) continue;
    found.push(`apps/game/${p}  <${tag}> ${JSON.stringify(text.trim())} has no data-i18n key`);
  }
}

if (showAll && allowed.length) console.log(`Allowed (${allowed.length}):\n  ${allowed.join("\n  ")}\n`);
if (found.length) {
  console.log(`Player-facing English not going through t() (${found.length}):\n  ${found.join("\n  ")}`);
  process.exit(1);
}
console.log(`i18n scan: nothing left to translate (${files.length} files, ${PAGES.length} pages).`);
