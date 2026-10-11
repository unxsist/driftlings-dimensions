import type { LevelListResponse, StandingsResponse, World } from "@driftlings/net";
import { t } from "../v2/i18n";
import { apiBase, apiGet, el, num, startPage, stillness } from "./common";
import { keepCard, lookForSaves } from "./keep";
import { w } from "./words";

/**
 * The website's front page (index.html): the title island live behind the logo, with fireflies
 * and the trailer a click away; meet the Driftlings; how it plays; a screen showing each skill at
 * work; the five worlds as chapters over a pinned stage whose footage and colour follow the story;
 * the galaxy; Create on an iPad; the community; and coming soon. The words are in index.html
 * (`data-w`); this draws what's made from data and brings the page to life. Footage only loads and
 * plays near the screen, and with reduced motion nothing moves at all (the stills show).
 */

/** The skills in the shelf's order: its felt, and whether there's footage of it at work. */
const SKILLS: { id: string; felt: string; tint: string; clip: boolean }[] = [
  { id: "guide", felt: "peach", tint: "#ffb38a", clip: true },
  { id: "builder", felt: "sage", tint: "#a6e07f", clip: true },
  { id: "basher", felt: "rose", tint: "#ff8aa0", clip: true },
  { id: "digger", felt: "sky", tint: "#8cc8ff", clip: true },
  { id: "floater", felt: "teal", tint: "#74e6d2", clip: true },
  { id: "bomber", felt: "pink", tint: "#ff8fd0", clip: false },
  { id: "climber", felt: "butter", tint: "#ffd27a", clip: true },
  { id: "wisp", felt: "slate", tint: "#b7c4ff", clip: true },
  { id: "lantern", felt: "coral", tint: "#ff9a7a", clip: false },
  { id: "prism", felt: "lilac", tint: "#c3a8ff", clip: false },
  { id: "kite", felt: "cobalt", tint: "#8fb4ff", clip: true },
  { id: "raft", felt: "moss", tint: "#8fd66a", clip: true },
];

/** The worlds in the campaign's order: how many islands, its footage, its colour. */
const WORLDS: { id: World; levels: number; clip: string; tint: string }[] = [
  { id: "meadow", levels: 10, clip: "meadow", tint: "#a6e07f" },
  { id: "crystal", levels: 4, clip: "caverns", tint: "#c3a8ff" },
  { id: "cloud", levels: 4, clip: "cloud", tint: "#a8d8ff" },
  { id: "mushroom", levels: 4, clip: "mushroom", tint: "#ff9bd6" },
  { id: "cove", levels: 4, clip: "cove", tint: "#74e6d2" },
];

// ─── Footage ─────────────────────────────────────────────────────────────

/** Give a video its sources (WebM, else MP4) the first time it's needed. */
function load(v: HTMLVideoElement, base: string) {
  if (v.dataset.src === base && v.querySelector("source")) return;
  v.dataset.src = base;
  v.replaceChildren();
  const webm = el("source", "");
  webm.src = `${base}.webm`;
  webm.type = "video/webm";
  const mp4 = el("source", "");
  mp4.src = `${base}.mp4`;
  mp4.type = "video/mp4";
  v.append(webm, mp4);
  v.poster = `${base}.jpg`;
  v.load();
}

/** Footage plays only while on screen (and never with reduced motion: the still shows). */
const playing = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const v = e.target as HTMLVideoElement;
      if (e.isIntersecting && !stillness()) {
        if (v.dataset.src && !v.querySelector("source")) load(v, v.dataset.src);
        void v.play().catch(() => {});
      } else v.pause();
    }
  },
  { rootMargin: "200px" },
);

// ─── The skills' screen ──────────────────────────────────────────────────

let skillAt = 1;
/** The screen moves on to the next skill by itself until the visitor picks one. */
let skillTimer = 0;
let picked = false;

function skillDisc(s: (typeof SKILLS)[number], into: HTMLElement) {
  into.style.setProperty("--disc", `url(/ui/kit/disc_${s.felt}.webp)`);
  const ic = el("img", "");
  ic.src = `/ui/kit/icon_${s.id}.webp`;
  ic.alt = "";
  into.replaceChildren(ic);
}

function showSkill(i: number) {
  skillAt = i;
  const s = SKILLS[i]!;
  const screen = document.querySelector<HTMLElement>("#skill-screen")!;
  screen.style.setProperty("--tint", s.tint);
  skillDisc(s, document.querySelector<HTMLElement>("#skill-disc")!);
  document.querySelector("#skill-name")!.textContent = t(`skill.${s.id}.title` as never);
  document.querySelector("#skill-what")!.textContent = t(`skill.${s.id}.what` as never);
  const v = screen.querySelector("video")!;
  screen.querySelector(".big-ic")?.remove();
  if (s.clip) {
    v.hidden = false;
    v.classList.add("fading");
    setTimeout(() => {
      load(v, `/site/skill-${s.id}`);
      if (!stillness()) void v.play().catch(() => {});
      v.classList.remove("fading");
    }, stillness() ? 0 : 250);
  } else {
    v.pause();
    v.hidden = true;
    const big = el("img", "big-ic");
    big.src = `/ui/kit/icon_${s.id}.webp`;
    big.alt = "";
    screen.append(big);
  }
  document.querySelectorAll<HTMLButtonElement>("#skill-list button").forEach((b, k) => b.setAttribute("aria-selected", String(k === i)));
}

function skills() {
  const ul = document.querySelector("#skill-list")!;
  ul.replaceChildren(
    ...SKILLS.map((s, i) => {
      const disc = el("span", "disc");
      skillDisc(s, disc);
      const b = el("button", "", disc, el("strong", "", t(`skill.${s.id}.title` as never)));
      b.type = "button";
      b.setAttribute("role", "tab");
      b.style.setProperty("--tint", s.tint);
      b.onclick = () => {
        picked = true;
        clearInterval(skillTimer);
        showSkill(i);
      };
      const li = el("li", "skill", b);
      if (s.clip) li.append(el("span", "clip-dot"));
      return li;
    }),
  );
  showSkill(skillAt);
}

/** While the skills' screen is in view (and nobody's picked), it goes round the skills with footage. */
function skillTour() {
  const screen = document.querySelector("#skill-screen")!;
  new IntersectionObserver(
    ([e]) => {
      clearInterval(skillTimer);
      const v = screen.querySelector("video")!;
      if (!e!.isIntersecting) return v.pause();
      if (stillness()) return;
      void v.play().catch(() => {});
      if (picked) return;
      skillTimer = window.setInterval(() => {
        let n = skillAt;
        do n = (n + 1) % SKILLS.length;
        while (!SKILLS[n]!.clip);
        showSkill(n);
      }, 5200);
    },
    { threshold: 0.4 },
  ).observe(screen);
}

// ─── The worlds' chapters ────────────────────────────────────────────────

let worldAt = -1;

function chapters() {
  const steps = document.querySelector("#chapter-steps")!;
  const stage = document.querySelector("#stage-videos")!;
  const progress = document.querySelector("#stage-progress")!;
  steps.querySelectorAll(".chapter:not(.chapter-intro)").forEach((c) => {
    following.unobserve(c);
    c.remove();
  });
  if (!stage.children.length)
    stage.append(
      ...WORLDS.map((wd) => {
        const v = el("video", "");
        v.muted = true;
        v.loop = true;
        v.playsInline = true;
        v.preload = "none";
        v.poster = `/site/world-${wd.clip}.jpg`;
        v.dataset.src = `/site/world-${wd.clip}`;
        return v;
      }),
    );
  progress.replaceChildren(...WORLDS.map((wd) => el("li", "", el("span", "", t(`world.${wd.id}.plain` as never)))));
  WORLDS.forEach((wd, i) => {
    const card = el(
      "div",
      "chapter-card",
      el("span", "world-n", `0${i + 1} / 0${WORLDS.length}`),
      el("h3", "", t(`world.${wd.id}.name` as never)),
      el("p", "line", t(`world.${wd.id}.line` as never)),
      el("p", "story", t(`world.${wd.id}.story` as never)),
      el("span", "world-tag", w("worlds.levels", { n: wd.levels })),
    );
    const step = el("div", "chapter reveal", card);
    step.dataset.i = String(i);
    step.style.setProperty("--tint", wd.tint);
    steps.append(step);
    following.observe(step);
    rising.observe(step);
  });
  showWorld(Math.max(0, worldAt), true);
}

function showWorld(i: number, again = false) {
  if (i === worldAt && !again) return;
  worldAt = i;
  const wd = WORLDS[i]!;
  document.querySelector<HTMLElement>(".chapters")!.style.setProperty("--tint", wd.tint);
  document.querySelectorAll<HTMLVideoElement>("#stage-videos video").forEach((v, k) => {
    v.classList.toggle("on", k === i);
    if (k === i && stageSeen) {
      if (!v.querySelector("source")) load(v, v.dataset.src!);
      if (!stillness()) void v.play().catch(() => {});
    } else v.pause();
  });
  document.querySelectorAll("#stage-progress li").forEach((li, k) => li.classList.toggle("on", k === i));
}

/** Whether the worlds' stage is near the screen (its footage waits till then). */
let stageSeen = false;

/** The chapter in the middle of the screen is the world on the stage. */
const following = new IntersectionObserver(
  (entries) => {
    for (const e of entries) if (e.isIntersecting) showWorld(Number((e.target as HTMLElement).dataset.i));
  },
  { rootMargin: "-45% 0px -45% 0px" },
);

function stageWatch() {
  new IntersectionObserver(
    ([e]) => {
      stageSeen = e!.isIntersecting;
      showWorld(Math.max(0, worldAt), true);
    },
    { rootMargin: "300px" },
  ).observe(document.querySelector(".chapters")!);
}

// ─── Fireflies ───────────────────────────────────────────────────────────

/** Warm motes drifting and glowing over a canvas while it's on screen. */
function fireflies(canvas: HTMLCanvasElement) {
  if (stillness()) return;
  const g = canvas.getContext("2d")!;
  const glow = document.createElement("canvas");
  glow.width = glow.height = 64;
  const gg = glow.getContext("2d")!;
  const grad = gg.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255, 240, 190, 1)");
  grad.addColorStop(0.25, "rgba(255, 200, 120, 0.55)");
  grad.addColorStop(1, "rgba(255, 160, 100, 0)");
  gg.fillStyle = grad;
  gg.fillRect(0, 0, 64, 64);
  let flies: { x: number; y: number; vx: number; vy: number; r: number; p: number }[] = [];
  let width = 0, height = 0, raf = 0, on = false, last = 0;
  const size = () => {
    const dpr = Math.min(2, devicePixelRatio || 1);
    width = canvas.clientWidth;
    height = canvas.clientHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round(Math.min(70, (width * height) / 26000));
    flies = Array.from({ length: n }, () => ({ x: Math.random() * width, y: Math.random() * height, vx: (Math.random() - 0.5) * 12, vy: -4 - Math.random() * 10, r: 6 + Math.random() * 14, p: Math.random() * 6.28 }));
  };
  const frame = (now: number) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    g.clearRect(0, 0, width, height);
    for (const f of flies) {
      f.p += dt * (0.8 + f.r * 0.05);
      f.x += (f.vx + Math.sin(f.p * 0.7) * 8) * dt;
      f.y += (f.vy + Math.cos(f.p * 0.5) * 5) * dt;
      if (f.y < -20) [f.y, f.x] = [height + 20, Math.random() * width];
      if (f.x < -20) f.x = width + 20;
      if (f.x > width + 20) f.x = -20;
      g.globalAlpha = 0.35 + 0.65 * Math.max(0, Math.sin(f.p * 1.7)) ** 2;
      g.drawImage(glow, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }
    if (on) raf = requestAnimationFrame(frame);
  };
  new ResizeObserver(size).observe(canvas);
  new IntersectionObserver(([e]) => {
    on = e!.isIntersecting;
    cancelAnimationFrame(raf);
    if (on)
      raf = requestAnimationFrame((now) => {
        last = now;
        frame(now);
      });
  }).observe(canvas);
}

// ─── Music and the trailer ───────────────────────────────────────────────

/** The title theme, when the visitor asks for it (softly in, softly out). */
function music() {
  const b = document.querySelector<HTMLButtonElement>("#sound")!;
  let a: HTMLAudioElement | null = null;
  let fade = 0;
  const set = (on: boolean) => {
    b.setAttribute("aria-pressed", String(on));
    b.setAttribute("aria-label", w(on ? "sound.on" : "sound.off"));
  };
  const ramp = (to: number, then?: () => void) => {
    clearInterval(fade);
    fade = window.setInterval(() => {
      if (!a) return;
      a.volume = Math.max(0, Math.min(1, a.volume + (to > a.volume ? 0.03 : -0.04)));
      if (Math.abs(a.volume - to) < 0.05) {
        a.volume = to;
        clearInterval(fade);
        then?.();
      }
    }, 50);
  };
  b.onclick = () => {
    const on = b.getAttribute("aria-pressed") !== "true";
    set(on);
    if (on) {
      if (!a) {
        a = new Audio();
        a.loop = true;
        a.src = a.canPlayType('audio/ogg; codecs="opus"') ? "/site/music.opus" : "/site/music.m4a";
      }
      a.volume = 0;
      void a.play().then(() => ramp(0.55)).catch(() => set(false));
    } else ramp(0, () => a?.pause());
  };
  set(false);
  return () => {
    if (b.getAttribute("aria-pressed") === "true") b.click();
  };
}

function trailer(hush: () => void) {
  const dialog = document.querySelector<HTMLDialogElement>("#cinema")!;
  const v = dialog.querySelector("video")!;
  const close = () => {
    v.pause();
    dialog.close();
  };
  for (const b of document.querySelectorAll<HTMLButtonElement>(".play-trailer"))
    b.onclick = () => {
      hush();
      load(v, "/site/trailer");
      dialog.showModal();
      v.muted = false;
      v.currentTime = 0;
      void v.play().catch(() => {});
    };
  dialog.querySelector<HTMLButtonElement>(".cinema-close")!.onclick = close;
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) close();
  });
  dialog.addEventListener("close", () => v.pause());
}

// ─── Scroll ──────────────────────────────────────────────────────────────

/** Things rise into view as you come to them. */
const rising = new IntersectionObserver(
  (entries) => {
    for (const e of entries)
      if (e.isIntersecting) {
        e.target.classList.add("in");
        rising.unobserve(e.target);
      }
  },
  { rootMargin: "0px 0px -10% 0px" },
);

/** As you scroll away, the hero parts: its words drift up and fade, the island sinks a little. */
function heroParts() {
  if (stillness()) return;
  const inner = document.querySelector<HTMLElement>(".hero-in")!;
  const video = document.querySelector<HTMLElement>(".hero-video")!;
  let raf = 0;
  addEventListener(
    "scroll",
    () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const k = Math.min(1, scrollY / innerHeight);
        inner.style.transform = `translateY(${-k * 120}px)`;
        inner.style.opacity = String(1 - k * 1.4);
        video.style.transform = `translateY(${k * 80}px) scale(${1 + k * 0.06})`;
      });
    },
    { passive: true },
  );
}

/** Cards catch a soft light where the pointer is. */
function spotlights() {
  addEventListener(
    "pointermove",
    (e: PointerEvent) => {
      const card = (e.target as HTMLElement).closest?.<HTMLElement>(".pillar, .chapter-card, .isle");
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty("--mx", `${e.clientX - r.left}px`);
      card.style.setProperty("--my", `${e.clientY - r.top}px`);
    },
    { passive: true },
  );
}

/** The bar along the top turns to glass once the hero's behind you. */
function navFollows() {
  const nav = document.querySelector("#nav")!;
  const set = () => nav.classList.toggle("solid", scrollY > innerHeight * 0.6);
  addEventListener("scroll", set, { passive: true });
  set();
}

// ─── The community ───────────────────────────────────────────────────────

let list: LevelListResponse | null | undefined;
let board: StandingsResponse | null | undefined;

function community() {
  const islands = document.querySelector("#islands")!;
  const top = document.querySelector("#board")!;
  // (No islands shared yet: the board has the row to itself.)
  document.querySelector(".community-grid")?.classList.toggle("solo", !!list && !list.levels.length);
  if (list === undefined) islands.replaceChildren(el("p", "wait", "…"));
  else if (!list) islands.replaceChildren(el("p", "note", w("community.offline")));
  else if (!list.levels.length) islands.replaceChildren(el("p", "note", w("community.empty")));
  else
    islands.replaceChildren(
      ...list.levels.slice(0, 6).map((lv) => {
        const a = el("a", "isle");
        a.href = `/island?code=${encodeURIComponent(lv.code)}`;
        const pic = el("figure", "thumb");
        if (lv.thumb) {
          const img = el("img", "");
          img.src = `${apiBase()}${lv.thumb}`;
          img.alt = "";
          img.loading = "lazy";
          pic.append(img);
        }
        a.append(
          pic,
          el("strong", "", lv.title),
          el("span", "by", w("community.by", { name: lv.author.name })),
          el("span", "stats", `${t(`world.${lv.world}.chip` as never)} · ${w("community.likes", { n: num(lv.likes) })} · ${w("community.plays", { n: num(lv.plays) })}`),
        );
        return a;
      }),
    );
  if (board === undefined) top.replaceChildren(el("li", "wait", "…"));
  else if (!board || !board.top.length) top.replaceChildren(el("li", "note", w(board ? "community.boardEmpty" : "community.offline")));
  else top.replaceChildren(...board.top.slice(0, 8).map((r) => el("li", "row", el("span", "rank", String(r.rank)), el("span", "name", r.name), el("span", "stars", `★ ${num(r.stars)}`))));
}

/** The browser game's saves, offered as a file (only to someone who has them). */
function keep() {
  document.querySelector(".keep")?.remove();
  const card = keepCard();
  if (card) document.querySelector("#soon")?.after(card);
}

function render() {
  skills();
  chapters();
  community();
  keep();
}

void startPage(render).then(async () => {
  for (const r of document.querySelectorAll(".reveal")) rising.observe(r);
  for (const v of document.querySelectorAll<HTMLVideoElement>(".band-video")) playing.observe(v);
  for (const c of document.querySelectorAll<HTMLCanvasElement>(".fireflies")) fireflies(c);
  // (The hero plays from the start, unless the visitor wants things still.)
  const hero = document.querySelector<HTMLVideoElement>(".hero-video");
  if (hero && stillness()) {
    hero.removeAttribute("autoplay");
    hero.pause();
  }
  trailer(music());
  skillTour();
  stageWatch();
  navFollows();
  heroParts();
  spotlights();
  void lookForSaves().then(keep);
  [list, board] = await Promise.all([apiGet<LevelListResponse>("/api/levels?tab=top"), apiGet<StandingsResponse>("/api/standings/overall?limit=8")]);
  community();
});
