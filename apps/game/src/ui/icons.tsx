import type { JSX } from "solid-js";

/** Hand-drawn-feeling line icons (round caps, slightly uneven curves). */
const S = (props: { children: JSX.Element; fill?: string }) => (
  <svg viewBox="0 0 32 32" fill={props.fill ?? "none"} stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
    {props.children}
  </svg>
);

export const SKILL_ICONS: Record<string, () => JSX.Element> = {
  climber: () => <S><path d="M22 4v24" /><path d="M11 25l4-5 3 2 2-6" /><circle cx="14" cy="11" r="3" /><path d="M14 14l-2 5 5 1" /></S>,
  floater: () => <S><path d="M4 14c0-6 5.5-9 12-9s12 3 12 9c-2-2-4-2-6 0-2-2-4-2-6 0-2-2-4-2-6 0-2-2-4-2-6 0z" /><path d="M16 14v11c0 2-3 2-3 0" /></S>,
  bomber: () => <S><circle cx="15" cy="19" r="8" /><path d="M20 12l3-3" /><path d="M24 5l1 2 2 1-2 1-1 2-1-2-2-1 2-1z" /></S>,
  blocker: () => <S><path d="M11 4h10l7 7v10l-7 7H11l-7-7V11z" /><path d="M10 16h12" /></S>,
  builder: () => <S><path d="M4 27h8v-5h6v-5h6v-5h5" /><path d="M4 27h25" /></S>,
  basher: () => <S><path d="M5 16h13" /><path d="M14 11l5 5-5 5" /><path d="M24 7v18" /><path d="M28 10v12" /></S>,
  digger: () => <S><path d="M16 4v15" /><path d="M10 15l6 6 6-6" /><path d="M5 26c4-2 7 1 11-1s7 1 11-1" /></S>,
  turner: () => <S><path d="M16 29V13" /><path d="M8 7h13l4 4-4 4H8z" /></S>,
  shifter: () => <S><circle cx="12" cy="16" r="7" /><circle cx="20" cy="16" r="7" stroke-dasharray="2 3" /></S>,
  gravitator: () => <S><path d="M6 26V6h20" /><path d="M11 21l7-7" /><path d="M13 14h5v5" /><circle cx="26" cy="26" r="2.5" /></S>,
};

export const SKILL_NAMES: Record<string, string> = {
  climber: "Climber", floater: "Floater", bomber: "Bomber", blocker: "Blocker", builder: "Builder",
  basher: "Basher", digger: "Digger", turner: "Signpost", shifter: "Shifter", gravitator: "Gravitator",
};

export const SKILL_DESC: Record<string, string> = {
  climber: "Scales walls instead of turning around.",
  floater: "Opens a tiny umbrella on long falls.",
  bomber: "Goes boom after 5 seconds, carving a crater.",
  blocker: "Stands firm and turns everyone around.",
  builder: "Lays a staircase of bricks upward.",
  basher: "Tunnels straight ahead through soft ground.",
  digger: "Digs straight down.",
  turner: "Plants a sign pointing walkers 90° (right-click: left).",
  shifter: "Steps into the other world.",
  gravitator: "Makes the wall ahead the new floor.",
};

export const Icon = {
  pause: () => <S><path d="M11 8v16M21 8v16" /></S>,
  play: () => <S fill="currentColor"><path d="M10 7l15 9-15 9z" stroke-linejoin="round" /></S>,
  ff: () => <S><path d="M5 8l10 8-10 8zM16 8l10 8-10 8z" /></S>,
  rewind: () => <S><path d="M7 16a9 9 0 1 0 3-6.7" /><path d="M6 5v5h5" /></S>,
  nuke: () => <S><circle cx="16" cy="18" r="9" /><path d="M16 9V4M12 5l4-1 4 1" /><path d="M12 18h8M16 14v8" /></S>,
  phase: () => <S><path d="M16 4a12 12 0 0 1 0 24" /><path d="M16 4a12 12 0 0 0 0 24" stroke-dasharray="2 3" /><path d="M16 4v24" /></S>,
  camL: () => <S><path d="M26 16a10 10 0 1 1-4-8" /><path d="M23 3v6h-6" /></S>,
  camR: () => <S><path d="M6 16a10 10 0 1 0 4-8" /><path d="M9 3v6h6" /></S>,
  photo: () => <S><rect x="4" y="9" width="24" height="17" rx="4" /><circle cx="16" cy="17.5" r="5" /><path d="M11 9l2-4h6l2 4" /></S>,
  menu: () => <S><path d="M6 9h20M6 16h20M6 23h20" /></S>,
  star: (filled = true) => (
    <svg viewBox="0 0 32 32"><path d="M16 3.5l3.8 8 8.7 1.1-6.4 6 1.7 8.6L16 23l-7.8 4.2 1.7-8.6-6.4-6 8.7-1.1z" fill={filled ? "#f2c35b" : "rgba(59,51,80,0.12)"} stroke={filled ? "#c9902a" : "rgba(59,51,80,0.25)"} stroke-width="1.6" stroke-linejoin="round" /></svg>
  ),
  gem: () => <svg viewBox="0 0 32 32"><path d="M9 6h14l5 7-12 14L4 13z" fill="#8ff0ff" stroke="#3ab8d0" stroke-width="1.8" stroke-linejoin="round" /><path d="M4 13h24M12 6l4 21 4-21" stroke="#3ab8d0" stroke-width="1.2" fill="none" /></svg>,
  lemming: () => <svg viewBox="0 0 32 32"><rect x="10" y="10" width="12" height="18" rx="6" fill="#5f86e0" /><path d="M13 11l1.5-6 2 5 2-5 1 6" fill="#72cf5a" /><circle cx="14" cy="16" r="1.5" fill="#23232f" /><circle cx="18" cy="16" r="1.5" fill="#23232f" /></svg>,
  door: () => <S><path d="M7 28V13l9-8 9 8v15z" /><path d="M13 28v-8h6v8" /></S>,
  clock: () => <S><circle cx="16" cy="16" r="11" /><path d="M16 9v7l5 3" /></S>,
  trophy: () => <S><path d="M10 5h12v6a6 6 0 0 1-12 0z" /><path d="M10 7H5c0 4 2 6 5 6M22 7h5c0 4-2 6-5 6" /><path d="M16 17v5M11 27h10l-1-5h-8z" /></S>,
  back: () => <S><path d="M20 6L10 16l10 10" /></S>,
  close: () => <S><path d="M8 8l16 16M24 8L8 24" /></S>,
  gear: () => <S><circle cx="16" cy="16" r="4" /><path d="M16 3v4M16 25v4M3 16h4M25 16h4M6.8 6.8l2.8 2.8M22.4 22.4l2.8 2.8M6.8 25.2l2.8-2.8M22.4 9.6l2.8-2.8" /></S>,
  tree: () => <S><circle cx="16" cy="6" r="3" /><circle cx="8" cy="20" r="3" /><circle cx="24" cy="20" r="3" /><path d="M16 9v4M16 13l-8 4M16 13l8 4" /><circle cx="16" cy="27" r="2" /></S>,
  calendar: () => <S><rect x="5" y="7" width="22" height="20" rx="3" /><path d="M5 13h22M11 4v5M21 4v5" /></S>,
  brush: () => <S><path d="M25 4L13 16" /><path d="M13 16c-4 0-6 3-6 6 0 2-1 4-3 5 6 1 12-1 12-7z" /></S>,
  users: () => <S><circle cx="12" cy="12" r="4" /><path d="M4 26c0-5 4-8 8-8s8 3 8 8" /><circle cx="22" cy="10" r="3" /><path d="M22 17c3 0 6 2 6 6" /></S>,
  eye: () => <S><path d="M3 16s5-8 13-8 13 8 13 8-5 8-13 8S3 16 3 16z" /><circle cx="16" cy="16" r="4" /></S>,
  ghost: () => <S><path d="M8 28V14a8 8 0 0 1 16 0v14l-3-3-2.5 3-2.5-3-2.5 3-2.5-3z" /><circle cx="13" cy="14" r="1" fill="currentColor" /><circle cx="19" cy="14" r="1" fill="currentColor" /></S>,
  up: () => <S><path d="M16 26V6M8 14l8-8 8 8" /></S>,
};
