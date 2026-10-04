import { Vector3 } from "three/webgpu";
import type { CameraRig } from "../gfx/cameraRig";
import { look } from "../gfx/pipeline";
import { cutaway } from "../gfx/cutaway";
import { loadFonts } from "../ui/kit";
import { cinemaCards, type CardSpec } from "./cards";

/**
 * Cinematic mode (`?cinema`), for the trailer (scripts/trailer/): the page's UI hidden, the camera
 * flown along scripted keyframes, title cards over the picture, the time of day moved, and the
 * world's moments (the sky whale, a rabbit) cued when the camera is there. `?cinema=ui` keeps the
 * page's own UI (the island editor's tools, the community boards). Nothing here runs unless the
 * URL asks for it: normal play never sees it.
 *
 * Everything moves on `performance.now()`, so the trailer's virtual clock (scripts/trailer/clock.js)
 * drives it frame by frame. The capture scripts reach it as `window.__cinema`.
 */
const q = new URLSearchParams(location.search);
export const CINEMA = q.has("cinema");
/** Keep the page's own UI on screen. */
const KEEP_UI = q.get("cinema") === "ui";

/** One keyframe of a camera move: where it looks, from where, through what lens. */
export interface CamKey {
  /** Seconds from the start of the move. */
  at: number;
  /** What the camera looks at (world units). */
  target: [number, number, number];
  /** Round the target (radians, the rig's sense), up from level (radians), and how far back. */
  yaw: number;
  pitch: number;
  dist: number;
  /** Vertical field of view (degrees; 34 unless given). */
  fov?: number;
  /** Look this far above the target (world units). */
  lift?: number;
  /** The rig's zoom (0 overview … 1 close): eases the bloom close up and sizes the Driftlings. */
  zoom?: number;
  /** The tilt-shift's sharp band: its middle (0 top … 1 bottom of the screen), half-height, and strength. */
  focusY?: number;
  band?: number;
  tilt?: number;
}

/** The camera as one moment of a move gives it. */
export interface Shot {
  target: Vector3;
  yaw: number;
  pitch: number;
  dist: number;
  fov: number;
  lift: number;
  zoom: number;
  focusY: number;
  band: number;
  tilt: number | null;
}

type Ease = "linear" | "in" | "out" | "inOut";
const EASE: Record<Ease, (u: number) => number> = {
  linear: (u) => u,
  in: (u) => u * u * u,
  out: (u) => 1 - (1 - u) ** 3,
  inOut: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
};

const CHANNELS = ["tx", "ty", "tz", "yaw", "pitch", "dist", "fov", "lift", "zoom", "focusY", "band", "tilt"] as const;
type Row = Record<(typeof CHANNELS)[number], number> & { at: number };

/**
 * A camera move through keyframes: a smooth curve (Catmull-Rom) through every key, so the camera
 * never jerks at one, with the whole move eased in and out as asked (a gentle dolly).
 */
export class CameraTrack {
  private rows: Row[];
  private hasTilt: boolean;

  constructor(keys: CamKey[], private ease: Ease = "inOut") {
    if (!keys.length) throw new Error("a camera track needs a key");
    const sorted = [...keys].sort((a, b) => a.at - b.at);
    let prev: Row | null = null;
    this.hasTilt = sorted.some((k) => k.tilt !== undefined);
    this.rows = sorted.map((k) => {
      const r: Row = {
        at: k.at, tx: k.target[0], ty: k.target[1], tz: k.target[2], yaw: k.yaw, pitch: k.pitch, dist: k.dist,
        fov: k.fov ?? prev?.fov ?? 34, lift: k.lift ?? prev?.lift ?? 0, zoom: k.zoom ?? prev?.zoom ?? 0.5,
        focusY: k.focusY ?? prev?.focusY ?? 0.5, band: k.band ?? prev?.band ?? 0.2, tilt: k.tilt ?? prev?.tilt ?? 1,
      };
      prev = r;
      return r;
    });
  }

  get length(): number {
    return this.rows[this.rows.length - 1]!.at;
  }

  /** The camera `t` seconds into the move. */
  sample(t: number, out: Shot): Shot {
    const R = this.rows, n = R.length;
    const first = R[0]!, last = R[n - 1]!;
    const span = last.at - first.at;
    // The move as a whole is eased; the keys keep their timing within it.
    const time = span > 0 ? first.at + EASE[this.ease](Math.min(1, Math.max(0, (t - first.at) / span))) * span : first.at;
    let i = 0;
    while (i < n - 2 && time > R[i + 1]!.at) i++;
    const a = R[Math.max(0, i - 1)]!, b = R[i]!, c = R[Math.min(n - 1, i + 1)]!, d = R[Math.min(n - 1, i + 2)]!;
    const u = c.at > b.at ? Math.min(1, Math.max(0, (time - b.at) / (c.at - b.at))) : 0;
    const v = {} as Record<(typeof CHANNELS)[number], number>;
    for (const ch of CHANNELS) v[ch] = catmull(a[ch], b[ch], c[ch], d[ch], u);
    out.target.set(v.tx, v.ty, v.tz);
    out.yaw = v.yaw;
    out.pitch = v.pitch;
    out.dist = v.dist;
    out.fov = v.fov;
    out.lift = v.lift;
    out.zoom = v.zoom;
    out.focusY = v.focusY;
    out.band = v.band;
    out.tilt = this.hasTilt ? v.tilt : null;
    return out;
  }
}

/** Uniform Catmull-Rom between b and c (a and d shape the tangents). */
function catmull(a: number, b: number, c: number, d: number, u: number): number {
  const u2 = u * u, u3 = u2 * u;
  return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u2 + (3 * b - a - 3 * c + d) * u3);
}

/** What a page hands cinematic mode: its camera rig (if it has one) and its world's levers. */
export interface CinemaHost {
  rig?: CameraRig;
  /** Set the time of day (0 dusk … 1 noon). */
  setTimeOfDay?(t: number): void;
  /** Bring a world moment on now (critters.cue), at (x, z) if given. */
  cue?(kind: string, at?: [number, number]): boolean;
  /** Anything else the page lets the trailer reach (the play session, the friends round the fire…). */
  extra?: Record<string, unknown>;
}

let track: CameraTrack | null = null;
let trackStart = 0;
const shot: Shot = { target: new Vector3(), yaw: 0, pitch: 0.3, dist: 20, fov: 34, lift: 0, zoom: 0.5, focusY: 0.5, band: 0.2, tilt: null };
let todMove: { from: number; to: number; start: number; secs: number; ease: Ease } | null = null;

/** The scripted camera now, or null when none is flying (the galaxy reads it for its own orbit). */
export function cinemaShot(): Shot | null {
  if (!track) return null;
  return track.sample((performance.now() - trackStart) / 1000, shot);
}

/** The shot's tilt-shift band (its middle, half-height and strength) into the post's look. */
export function shotLook(s: Shot): void {
  look.focusY.value = s.focusY;
  look.tiltBand.value = s.band;
  if (s.tilt !== null) look.tilt.value = s.tilt;
}

/**
 * Turn cinematic mode on for this page, if the URL asks for it (else nothing happens): hide the UI,
 * take the camera, and put `window.__cinema` up for the capture scripts.
 */
export function installCinema(host: CinemaHost): void {
  if (!CINEMA) return;
  loadFonts();
  document.documentElement.classList.add("cinema");
  if (!KEEP_UI) {
    const style = document.createElement("style");
    // Everything but the picture and the title cards goes (the HUD, the menu, cards, hints…).
    // (A shot may bring one piece back, the results card say: `__cinema.show(selector)`.)
    style.textContent = `html.cinema body > :not(canvas):not(.cine) { visibility: hidden !important; }
      html.cinema body .cine-show.cine-show.cine-show { visibility: visible !important; }
      html.cinema canvas { cursor: none !important; }`;
    document.head.appendChild(style);
  }
  // The see-through window round the focus is for play: a trailer's camera picks clear angles.
  cutaway.on.value = 0;
  const cards = cinemaCards();
  const rig = host.rig;
  if (rig) {
    rig.director = (r) => {
      const s = cinemaShot();
      if (!s) {
        r.shot = null;
        return;
      }
      r.goal.copy(s.target);
      r.target.copy(s.target);
      r.yaw = s.yaw;
      r.zoom = r.zoomGoal = s.zoom;
      r.pitchBiasGoal = null;
      r.shot = { dist: s.dist, pitch: s.pitch, fov: s.fov, lift: s.lift };
      shotLook(s);
    };
  }
  // The time of day moves with the clock (a sunrise over the opening shot).
  const tick = () => {
    if (todMove && host.setTimeOfDay) {
      const u = Math.min(1, (performance.now() - todMove.start) / 1000 / todMove.secs);
      host.setTimeOfDay(todMove.from + (todMove.to - todMove.from) * EASE[todMove.ease](u));
      if (u >= 1) todMove = null;
    }
    cards.frame(performance.now());
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  (window as unknown as Record<string, unknown>).__cinema = {
    /** Fly the camera along these keys, starting now. */
    track(keys: CamKey[], ease: Ease = "inOut") {
      track = new CameraTrack(keys, ease);
      trackStart = performance.now();
      return track.length;
    },
    /** Hold the camera still here. */
    cam(key: Omit<CamKey, "at">) {
      track = new CameraTrack([{ ...key, at: 0 }]);
      trackStart = performance.now();
    },
    /** Give the camera back to the page. */
    release() {
      track = null;
      if (rig) rig.shot = null;
    },
    /** Where the scripted camera is now (and where the rig really put it). */
    state() {
      const s = cinemaShot();
      const c = rig?.camera;
      return { shot: s && { ...s, target: s.target.toArray() }, camera: c ? c.position.toArray() : null };
    },
    /** Move the time of day from `from` to `to` over `secs` (0 dusk … 1 noon). */
    tod(from: number, to: number, secs: number, ease: Ease = "inOut") {
      host.setTimeOfDay?.(from);
      todMove = secs > 0 ? { from, to, start: performance.now(), secs, ease } : null;
    },
    /** Bring a world moment on now: "whale", "rabbit", "swift"… (a rabbit at (x, z) if given; true if there was one to cue). */
    cue: (kind: string, at?: [number, number]) => host.cue?.(kind, at) ?? false,
    /** A title card over the picture (cinema/cards.ts). Returns its id. */
    card: (spec: CardSpec) => cards.show(spec),
    /** A pointer on screen at (x, y), pressing if `tap` (shots of the game's UI in use). */
    pointer: (x: number, y: number, tap = false) => cards.pointer(x, y, tap),
    /** Take a card (or all of them) away, fading over `secs`. */
    uncard: (id?: number, secs = 0.6) => cards.hide(id, secs),
    /** Set any of the post's look values (bloomStrength, vignette, godrays…). */
    look(values: Record<string, number>) {
      for (const [k, v] of Object.entries(values)) {
        const u = (look as Record<string, { value: number }>)[k];
        if (u) u.value = v;
      }
    },
    cutaway: (on: boolean) => (cutaway.on.value = on ? 1 : 0),
    /** Bring the page's own UI matching `selector` back on screen (the results card); how many matched. */
    show(selector: string) {
      const els = document.querySelectorAll(selector);
      els.forEach((e) => e.classList.add("cine-show"));
      return els.length;
    },
    ...host.extra,
  };
  console.log("[cinema] on");
}
