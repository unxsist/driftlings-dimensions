/**
 * The editor's tool pictures, sewn like the game's skill badges (ui/icons.ts SKILL_ART): little
 * felt pieces with a dark outline and a running stitch, on the felt discs of the tool rail.
 */
const INK = "#4a2818";
const st = (d: string, col = "rgba(255,248,230,0.9)", w = 1.2) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-dasharray="2.4 1.8" stroke-linecap="round"/>`;
const piece = (d: string, fill: string, extra = "") => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" ${extra}/>`;
const wrap = (inner: string) => `<svg class="ce-art" viewBox="0 0 64 64" aria-hidden="true"><g filter="url(#lf-felt)">${inner}</g></svg>`;

export const TOOL_ART: Record<string, string> = {
  paths: wrap(`
    ${piece("M10 52c6-14 18-6 22-16s12-14 22-22l4 5c-8 7-12 10-16 20s-18 6-26 17z", "#e8c48a")}
    ${st("M14 50c7-11 17-5 21-14s11-13 20-20")}
    <circle cx="12" cy="52" r="5.5" fill="#a57cf2" stroke="${INK}" stroke-width="1.8"/>
    <circle cx="54" cy="15" r="5.5" fill="#ffbf2a" stroke="${INK}" stroke-width="1.8"/>`),
  shape: wrap(`
    ${piece("M6 54h52v-8H44V34H28v-10H14v30z", "#8cc860")}
    ${piece("M6 54h52v4H6z", "#a86e44")}
    ${st("M10 50h44M17 28h8M31 38h10")}
    ${piece("M47 26V10M41 16l6-7 6 7", "none", 'stroke-width="3.2"')}`),
  links: wrap(`
    ${piece("M6 40c8-11 44-11 52 0l-3 4c-9-8-37-8-46 0z", "#d49a5c")}
    ${[11, 19, 27, 35, 43, 51].map((x, i) => piece(`M${x - 3} ${33 - Math.sin(((i + 0.5) / 6) * Math.PI) * 5}h6v7h-6z`, i % 2 ? "#e8c48a" : "#cf9f63")).join("")}
    ${piece("M8 44h5v12H8zM51 44h5v12h-5z", "#8a5a33")}`),
  ways: wrap(`
    ${piece("M29 12h6v44h-6z", "#9c6b3f")}
    ${piece("M12 16h28l7 6-7 6H12z", "#e8c48a")}${st("M15 19h24l4 3-4 3H15")}
    ${piece("M52 32H24l-7 6 7 6h28z", "#d49a5c")}${st("M49 35H25l-4 3 4 3h24")}
    ${piece("M23 56h18l-2 3H25z", "#6e8a40")}`),
  land: wrap(`
    ${piece("M4 42c6-14 20-20 30-16s22 2 26 14v6H4z", "#8cc860")}
    ${st("M9 41c7-10 18-14 26-11s17 3 21 11")}
    ${piece("M4 48c6-4 12-4 18 0s12 4 18 0 12-4 20 0v8H4z", "#58b2f2")}
    <path d="M10 52c4-2 8-2 12 0M34 52c4-2 8-2 12 0" stroke="#d8f0ff" stroke-width="1.6" fill="none" stroke-linecap="round"/>
    <circle cx="20" cy="30" r="2.4" fill="#ff8cc0" stroke="${INK}" stroke-width="1"/><circle cx="44" cy="30" r="2.4" fill="#ffc93c" stroke="${INK}" stroke-width="1"/>`),
  light: wrap(`
    <path d="M34 28L58 12M34 28l24 8" stroke="#ffd27a" stroke-width="4" stroke-linecap="round" opacity="0.95"/>
    ${piece("M20 8l10 14-10 34-10-34z", "#c9b6ff")}
    ${piece("M20 8l4 14-4 34z", "#efe6ff")}
    <path d="M4 28h8" stroke="#ffd27a" stroke-width="4" stroke-linecap="round"/>`),
  dress: wrap(`
    ${piece("M26 56V40", "none", 'stroke-width="5"')}
    ${piece("M26 42c-13 0-17-12-9-19-2-10 10-15 15-9 8-5 18 3 13 11 8 6 2 17-8 17z", "#6fb84a")}
    ${st("M20 34c2-6 8-9 14-7")}
    ${piece("M42 56c0-8 3-11 8-11s8 3 8 11z", "#ff8cc0")}
    ${piece("M47 45h6v-4c0-2-6-2-6 0z", "#f9e6c8")}
    <circle cx="48" cy="50" r="1.6" fill="#fff"/><circle cx="54" cy="52" r="1.3" fill="#fff"/>`),
  sky: wrap(`
    <circle cx="24" cy="24" r="12" fill="#ffc93c" stroke="${INK}" stroke-width="1.8"/>
    ${st("M17 24a7 7 0 0 1 7-7")}
    <path d="M24 4v5M24 39v5M4 24h5M8 10l4 4M40 10l-4 4" stroke="#e8902a" stroke-width="2.4" stroke-linecap="round"/>
    ${piece("M22 50c-6 0-8-8-2-10 0-7 9-9 13-4 4-5 13-3 13 4 7 0 9 10 1 10z", "#fff6e6")}
    ${st("M25 47c-3-1-3-5 1-5")}`),
  rules: wrap(`
    ${piece("M14 8h30l8 8v40H14z", "#f9e6c8")}
    ${piece("M44 8v8h8", "#e8d2a8")}
    <path d="M20 22h20M20 30h24M20 38h18M20 46h12" stroke="#a86e44" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="3 2"/>
    ${piece("M40 44l4 4 8-10", "none", 'stroke="#4e9a2c" stroke-width="3.4"')}`),
  checklist: wrap(`
    ${piece("M14 10h36v46H14z", "#d49a5c")}
    ${piece("M18 14h28v38H18z", "#fff6e6")}
    ${piece("M24 6h16v8H24z", "#8a5a33")}
    ${piece("M22 24l3 3 5-6", "none", 'stroke="#4e9a2c" stroke-width="2.6"')}
    ${piece("M22 34l3 3 5-6", "none", 'stroke="#4e9a2c" stroke-width="2.6"')}
    <circle cx="25" cy="45" r="3" fill="#f27c8c" stroke="${INK}" stroke-width="1.2"/>
    <path d="M34 25h8M34 35h8M34 45h8" stroke="#a86e44" stroke-width="2" stroke-linecap="round"/>`),
  publish: wrap(`
    ${piece("M6 30L56 8 44 54 32 40 22 50l2-14z", "#f9e6c8")}
    ${piece("M24 36L56 8 32 40", "#e8d2a8")}
    ${st("M12 30l38-18")}`),
  islands: wrap(`
    ${piece("M8 30c4-10 44-10 48 0-4 6-12 6-14 14-4 10-16 10-20 0-2-8-10-8-14-14z", "#a86e44")}
    ${piece("M8 30c4-10 44-10 48 0-10 6-38 6-48 0z", "#8cc860")}
    ${st("M14 29c8-5 28-5 36 0")}
    ${piece("M30 26V12", "none", 'stroke-width="3"')}${piece("M30 12c6 0 10 3 10 7H30z", "#ff8cc0")}`),
  undo: wrap(`${piece("M26 12L10 26l16 14v-9c12 0 20 3 26 13 0-16-10-24-26-24z", "#f9e6c8")}`),
  redo: wrap(`${piece("M38 12l16 14-16 14v-9c-12 0-20 3-26 13 0-16 10-24 26-24z", "#f9e6c8")}`),
  frame: wrap(`
    ${piece("M10 22V10h12M42 10h12v12M54 42v12H42M22 54H10V42", "none", 'stroke-width="4"')}
    ${piece("M16 38c3-8 29-8 32 0-6 4-26 4-32 0z", "#8cc860")}${piece("M20 40c2 6 6 9 12 9s10-3 12-9", "#a86e44")}`),
  treasure: wrap(`
    ${piece("M32 24c11 0 16 8 16 16 0 9-7 16-16 16s-16-7-16-16c0-8 5-16 16-16z", "#e0a040")}
    ${piece("M16 30c2-9 30-9 32 0-6 3-26 3-32 0z", "#8a5a33")}
    ${piece("M32 22v-8", "none", 'stroke-width="3"')}
    ${st("M22 42c2 5 6 7 10 7")}`),
  lantern: wrap(`
    <path d="M24 8c0-4 16-4 16 0" stroke="${INK}" stroke-width="2" fill="none"/>
    ${piece("M25 11h14v4H25z", "#6b4b2e")}
    <ellipse cx="32" cy="32" rx="13" ry="16" fill="#ffd27a" stroke="${INK}" stroke-width="1.8"/>
    <ellipse cx="32" cy="32" rx="7" ry="11" fill="#fff4cf"/>
    ${piece("M26 47h12v4H26z", "#6b4b2e")}`),
};
