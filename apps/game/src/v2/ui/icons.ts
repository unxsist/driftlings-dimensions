/**
 * Appliqué icons: little felt pieces sewn onto the badges (docs/art/ref/ui-hud-lantern-felt.png).
 * Each is a small multi-colour illustration with darker outlines and a running stitch, drawn in
 * a 64×64 box. `APPLIQUE_DEFS` (felt fibre texture + soft inner shading) is inserted once.
 */
const INK = "#4a3526";
const st = (d: string, col = "rgba(255,248,230,0.85)", w = 1.1) => `<path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-dasharray="2.4 1.8" stroke-linecap="round"/>`;
const piece = (d: string, fill: string, extra = "") => `<path d="${d}" fill="${fill}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" ${extra}/>`;

export const APPLIQUE_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
  <filter id="lf-felt" x="-5%" y="-5%" width="110%" height="110%">
    <feTurbulence type="fractalNoise" baseFrequency="1.6" numOctaves="2" seed="4" result="n"/>
    <feDisplacementMap in="SourceGraphic" in2="n" scale="1.1" result="d"/>
    <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.22 -0.05" result="fib"/>
    <feComposite in="fib" in2="d" operator="in" result="fibIn"/>
    <feMerge><feMergeNode in="d"/><feMergeNode in="fibIn"/></feMerge>
  </filter>
  <radialGradient id="lf-shade" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity="0.35"/><stop offset="0.6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.18"/></radialGradient>
</defs></svg>`;

let defsIn = false;
export function ensureAppliqueDefs() {
  if (defsIn) return;
  defsIn = true;
  const d = document.createElement("div");
  d.innerHTML = APPLIQUE_DEFS;
  document.body.appendChild(d.firstElementChild!);
}

const wrap = (inner: string) => `<svg viewBox="0 0 64 64" aria-hidden="true"><g filter="url(#lf-felt)">${inner}</g></svg>`;

/** Skills, as sewn-on felt pictures. */
export const SKILL_ART: Record<string, string> = {
  guide: wrap(`
    ${piece("M29 14h6v42h-6z", "#9c6b3f")}
    ${piece("M14 17h26l7 6-7 6H14z", "#d7b27c")}${st("M17 20h22l4 3-4 3H17")}
    ${piece("M50 33H24l-7 6 7 6h26z", "#c99a62")}${st("M47 36H25l-4 3 4 3h22")}
    <path d="M22 23h9m-3-3 3 3-3 3M42 39h-9m3-3-3 3 3 3" stroke="#fff6e3" stroke-width="2" fill="none" stroke-linecap="round"/>
    ${piece("M24 56h16l-2 3H26z", "#7f8a5a")}`),
  builder: wrap(`
    ${piece("M6 40c7-13 45-13 52 0l-3 4c-9-9-37-9-46 0z", "#b9824c")}
    ${[10, 17, 24, 31, 38, 45, 52].map((x, i) => piece(`M${x - 2.6} ${35 - Math.sin((i / 6) * Math.PI) * 6.5}h5.2v6h-5.2z`, i % 2 ? "#dcb27b" : "#cf9f63")).join("")}
    ${piece("M8 44h5v10H8zM51 44h5v10h-5z", "#8a5a33")}
    ${st("M9 33c9-9 37-9 46 0", "#fff1d6", 1.2)}
    ${piece("M8 30c8-12 40-12 48 0", "none", 'stroke-width="2.2"')}`),
  basher: wrap(`
    ${piece("M30 22 44 50l-5 2L25 24z", "#a8703f")}
    ${piece("M9 22c12-11 32-13 46-4l-3 4c-12-6-27-5-39 4z", "#a9b0b8")}${st("M13 23c10-7 25-8 37-3", "#ffffff", 1)}
    ${piece("M30 34l6-3 2 4-6 3z", "#d9453c")}${piece("M33 36l-2 9 4-2 1 5 2-10z", "#c73b33")}`),
  digger: wrap(`
    ${piece("M40 8h9v6h-9z", "#8a5a33")}${piece("M43 14h4v24h-4z", "#b0773f")}
    ${piece("M34 38h22l-3 12c-2 7-14 7-16 0z", "#a4acb4")}${st("M37 41h16l-2 8c-2 4-10 4-12 0z", "#ffffff", 1)}
    <path d="M22 50c4 2 8 2 11 0" stroke="${INK}" stroke-width="1.4" fill="none" stroke-linecap="round"/>`),
  floater: wrap(`
    ${piece("M6 30C8 14 56 14 58 30c-5-4-10-4-13 0-4-4-9-4-13 0-4-4-9-4-13 0-3-4-8-4-13 0z", "#4f78a8")}
    ${piece("M19 21c5-5 9-6 13-6v15c-4-4-9-4-13 0z", "#e9dcc2")}${piece("M40 18l6 4-2 6-6-3z", "#d9453c")}
    ${st("M9 28C12 17 52 17 55 28", "#fff4e0", 1)}
    ${piece("M31 30h3v20c0 5-8 5-8 0v-2h3v2c0 1.5 2 1.5 2 0z", "#8a5a33")}`),
  climber: wrap(`
    <circle cx="26" cy="30" r="15" fill="none" stroke="#b58a56" stroke-width="7"/>
    <circle cx="26" cy="30" r="15" fill="none" stroke="${INK}" stroke-width="1.3" stroke-dasharray="3 3"/>
    <circle cx="26" cy="30" r="8" fill="none" stroke="#caa06b" stroke-width="5"/>
    ${piece("M38 40c6 4 9 8 9 12", "none", 'stroke="#b58a56" stroke-width="5" stroke-linecap="round"')}
    ${piece("M44 49h7v4c0 5-7 7-9 2l3-1c1 2 3 1 3-1z", "#9aa3ab")}${piece("M45 45h5v4h-5z", "#d9453c")}`),
  bomber: wrap(`
    <circle cx="30" cy="38" r="16" fill="#3d3440" stroke="${INK}" stroke-width="1.6"/>
    <circle cx="24" cy="32" r="5" fill="#fff" opacity="0.18"/>
    ${piece("M40 24l5-5 4 4-5 5z", "#6b6070")}
    <path d="M47 19c3-4 6-4 8-2" stroke="#b58a56" stroke-width="2.2" fill="none" stroke-linecap="round"/>
    <path d="M56 12l1.3 3 3 1.3-3 1.3L56 20.6l-1.3-3-3-1.3 3-1.3z" fill="#ffd45a" stroke="#e38a2a" stroke-width="0.8"/>
    ${piece("M20 24c-6-6-12-2-9 3 3 4 9 1 11-1z", "#d9453c")}${piece("M24 22c2-8 9-9 10-4 1 4-5 7-8 6z", "#d9453c")}
    <circle cx="23" cy="24" r="2.6" fill="#b8332c" stroke="${INK}" stroke-width="1"/>
    <path d="M26 40c1 2 3 2 4 0M34 40c1 2 3 2 4 0" stroke="#e9dfd2" stroke-width="1.4" fill="none" stroke-linecap="round"/>`),
  lantern: wrap(`
    <path d="M22 10c0-4 20-4 20 0" stroke="${INK}" stroke-width="2" fill="none"/>
    ${piece("M24 14h16v4H24z", "#6b4b2e")}
    <ellipse cx="32" cy="34" rx="14" ry="17" fill="#ffd27a" stroke="${INK}" stroke-width="1.6"/>
    <ellipse cx="32" cy="34" rx="8" ry="12" fill="#fff4cf"/>
    <path d="M22 26h20M20 34h24M22 42h20" stroke="#d98a3c" stroke-width="1.2" fill="none"/>
    ${piece("M25 50h14v4H25z", "#6b4b2e")}
    <path d="M30 54l-1 6M32 54v7M34 54l1 6" stroke="#c9443a" stroke-width="1.6" stroke-linecap="round"/>`),
  wisp: wrap(`
    <path d="M32 54c-12 0-17-9-13-17 3 5 8 5 9 1-3-8 3-16 12-22-3 8 3 11 6 17 3 9-3 21-14 21z" fill="#f4fbff" stroke="#8ec7dd" stroke-width="1.6"/>
    <path d="M32 50c-6 0-9-5-7-9 4 3 8 1 8-2 0-4 3-8 7-10-1 5 2 7 3 10 1 6-4 11-11 11z" fill="#bfe6f2"/>
    <circle cx="29" cy="42" r="1.6" fill="#3d5160"/><circle cx="35" cy="42" r="1.6" fill="#3d5160"/>
    <path d="M14 18l1 2 2 1-2 1-1 2-1-2-2-1 2-1zM50 44l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" fill="#ffffff"/>`),
  // Simple stand-ins until the felt art for the new skills is sewn.
  prism: wrap(`
    ${piece("M32 10L52 50H12z", "#c9b6ff")}
    ${piece("M32 10L40 50H24z", "#e9e0ff")}
    <path d="M4 34h14M46 30l14-6M46 38l14 6" stroke="#ffd27a" stroke-width="2.4" stroke-linecap="round"/>`),
  kite: wrap(`
    ${piece("M32 6L50 26 32 46 14 26z", "#ff9f6e")}
    ${piece("M32 6L32 46 14 26z", "#ffc89a")}
    <path d="M32 46c-4 5 4 8 0 12" stroke="${INK}" stroke-width="1.6" fill="none"/>
    <path d="M28 52l4 2-4 2M30 58l4 2-4 2" stroke="#58b2f2" stroke-width="1.6" fill="none"/>`),
  // Coral Cove: a raft of lashed logs on a ripple, a paddle across it and a coral pennant.
  raft: wrap(`
    <path d="M6 50c6-3 10 3 16 0s10-3 16 0 10 3 16 0 6-1 6-1" stroke="#3ecfc6" stroke-width="3" fill="none" stroke-linecap="round"/>
    ${piece("M10 34h44v6H10z", "#d9a066")}
    ${piece("M10 40h44v6H10z", "#c08448")}
    ${piece("M10 28h44v6H10z", "#e8bf7c")}
    <path d="M18 27v20M46 27v20" stroke="#b99c6e" stroke-width="2.2"/>
    ${piece("M40 8l3 1-9 30-3-1z", "#a8743f")}
    ${piece("M27 36c-2 6 1 11 4 11s5-4 4-8z", "#f7e4c2")}
    <path d="M44 10v-6l9 3z" fill="#ff6e58" stroke="${INK}" stroke-width="1.4" stroke-linejoin="round"/>
    ${st("M13 31h38M13 43h38")}`),
};

/** Embroidered tool icons for the round buttons (darker thread on felt). */
const em = (inner: string, fill = "#6b4b2e") => `<svg viewBox="0 0 64 64" aria-hidden="true"><g filter="url(#lf-felt)" fill="${fill}" stroke="${INK}" stroke-width="1.6" stroke-linejoin="round">${inner}</g></svg>`;
export const BUTTON_ART: Record<string, string> = {
  pause: em(`<rect x="20" y="16" width="9" height="32" rx="3"/><rect x="35" y="16" width="9" height="32" rx="3"/>`, "#5d6f86"),
  play: em(`<path d="M22 15l26 17-26 17z"/>`, "#5d6f86"),
  ff: em(`<path d="M12 18l19 14-19 14zM32 18l19 14-19 14z"/>`, "#b46b43"),
  rewind: em(`<path d="M52 18L33 32l19 14zM32 18L13 32l19 14z"/>`, "#5e8a5a"),
  restart: em(`<path d="M32 14a18 18 0 1 1-16 10l6 3a11 11 0 1 0 10-6v7L20 17l12-11z"/>`, "#7a62a0"),
  nuke: em(`<circle cx="30" cy="38" r="15"/><path d="M40 24l6-6 4 4-6 6z"/><path d="M50 14l1.5 3.5 3.5 1.5-3.5 1.5-1.5 3.5-1.5-3.5-3.5-1.5 3.5-1.5z" fill="#ffd45a"/>`, "#8f4a44"),
  map: em(`<path d="M10 18l14-5 16 5 14-5v33l-14 5-16-5-14 5z" fill="#efe3c8"/><path d="M24 13v33M40 18v33" fill="none"/><path d="M14 30c6-3 10 3 16 0s10-3 16 0" fill="none" stroke="#7c9a55" stroke-width="2.4" stroke-dasharray="3 2"/>`),
  gear: em(`<path d="M28 8h8l1.5 6.5 5 2.2 5.8-3.6 5.6 5.6-3.6 5.8 2.2 5 6.5 1.5v8l-6.5 1.5-2.2 5 3.6 5.8-5.6 5.6-5.8-3.6-5 2.2L36 56h-8l-1.5-6.5-5-2.2-5.8 3.6-5.6-5.6 3.6-5.8-2.2-5L8 36v-8l6.5-1.5 2.2-5-3.6-5.8 5.6-5.6 5.8 3.6 5-2.2z"/><circle cx="32" cy="32" r="8" fill="#efe3c8"/>`, "#8a7a4a"),
  home: em(`<path d="M10 32L32 12l22 20h-6v20H16V32z" fill="#fff6e6"/><path d="M27 52V40h10v12" fill="#c0634f"/>`),
  minus: em(`<rect x="14" y="28" width="36" height="8" rx="4"/>`, "#6b4b2e"),
  plus: em(`<path d="M28 14h8v14h14v8H36v14h-8V36H14v-8h14z"/>`, "#6b4b2e"),
  back: em(`<path d="M28 14L10 32l18 18v-11h24V25H28z"/>`, "#6b4b2e"),
  check: em(`<path d="M10 34l8-8 9 9 19-20 8 8-27 28z"/>`, "#fff"),
  sound: em(`<path d="M10 24h10l14-11v38L20 40H10z"/><path d="M42 22c5 5 5 15 0 20M48 16c9 9 9 23 0 32" fill="none" stroke-width="3.5" stroke="#6b4b2e"/>`, "#6b4b2e"),
};

/** Menu tag pictures (coloured, sewn-on). */
const mw = (inner: string) => `<svg viewBox="0 0 64 64" aria-hidden="true"><g filter="url(#lf-felt)" stroke="${INK}" stroke-width="1.8" stroke-linejoin="round">${inner}</g></svg>`;
export const MENU_ART: Record<string, string> = {
  play: mw(`<circle cx="32" cy="32" r="24" fill="#f3c451"/><circle cx="32" cy="32" r="18" fill="none" stroke="#fff3cf" stroke-width="1.4" stroke-dasharray="3 2.4"/><path d="M26 20l18 12-18 12z" fill="#fff8e6"/>`),
  galaxy: mw(`<circle cx="32" cy="32" r="15" fill="#9d7cc9"/><path d="M8 40c7 7 43-4 48-17-4-4-12-3-17-1" fill="none" stroke="#e8b64a" stroke-width="4"/><circle cx="27" cy="27" r="3" fill="#c3a7ea" stroke="none"/>`),
  settings: mw(`<path d="M28 8h8l1.5 6.5 5 2.2 5.8-3.6 5.6 5.6-3.6 5.8 2.2 5 6.5 1.5v8l-6.5 1.5-2.2 5 3.6 5.8-5.6 5.6-5.8-3.6-5 2.2L36 56h-8l-1.5-6.5-5-2.2-5.8 3.6-5.6-5.6 3.6-5.8-2.2-5L8 36v-8l6.5-1.5 2.2-5-3.6-5.8 5.6-5.6 5.8 3.6 5-2.2z" fill="#7da04e"/><circle cx="32" cy="32" r="8" fill="#efe3c8"/>`),
  credits: mw(`<path d="M8 14c8-4 16-4 24 2v38c-8-6-16-6-24-2z" fill="#6e93c0"/><path d="M56 14c-8-4-16-4-24 2v38c8-6 16-6 24-2z" fill="#88a9d2"/><path d="M13 22c5-2 10-2 14 1M13 29c5-2 10-2 14 1M37 23c4-3 9-3 14-1M37 30c4-3 9-3 14-1" fill="none" stroke="#e9f0f8" stroke-width="1.6"/>`),
};
