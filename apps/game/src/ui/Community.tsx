import { For, Show, batch, createSignal, onCleanup, onMount } from "solid-js";
import { OfflineError, type LevelSort, type UserLevelSummary } from "@lr/net";
import { currentDiorama, goTitle, playUgc, screen, setScreen, toast } from "../app/controller";
import { api } from "../net";
import { Icon } from "./icons";
import { Modal } from "./common";
import { Leaderboard } from "./MapScreen";

const SORTS: { id: LevelSort; name: string; empty: string }[] = [
  { id: "featured", name: "Featured", empty: "Nothing featured yet. The curators are napping." },
  { id: "top", name: "Top", empty: "No levels yet. Be the very first!" },
  { id: "new", name: "New", empty: "No levels yet. Be the very first!" },
];

const WASHES = ["#9fd8b2", "#9fc8ee", "#c9b6ff", "#ffc6a8", "#f7c4d4", "#f2d98b"];

function hash(s: string): number {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!Number.isFinite(s)) return "";
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString();
}

const Heart = (p: { on: boolean }) => (
  <svg viewBox="0 0 32 32" fill={p.on ? "#e98b7c" : "none"} stroke={p.on ? "#c9665a" : "currentColor"} stroke-width="2.2" stroke-linejoin="round">
    <path d="M16 27S5 20 5 12a6 6 0 0 1 11-3.5A6 6 0 0 1 27 12c0 8-11 15-11 15z" />
  </svg>
);

function LevelTile(props: { lv: UserLevelSummary; index: number; onLike: (lv: UserLevelSummary) => void; onScores: (lv: UserLevelSummary) => void }) {
  const h = () => hash(props.lv.id);
  const wash = () => WASHES[h() % WASHES.length]!;
  const wash2 = () => WASHES[(h() >> 3) % WASHES.length]!;
  return (
    <div class={`cm-card ${props.index % 2 ? "tilt-r" : "tilt-l"}`} style={{ "animation-delay": `${Math.min(props.index, 12) * 40}ms` }}>
      <div class="cm-art" style={{ background: `radial-gradient(circle at 30% 35%, rgba(255,255,255,0.6), transparent 55%), linear-gradient(135deg, ${wash()}, ${wash2()})` }}>
        <span class="cm-lem" style={{ left: `${20 + (h() % 50)}%` }}>{Icon.lemming()}</span>
        <span class="cm-isle" />
        <Show when={props.lv.featured}><span class="cm-ribbon">Featured</span></Show>
      </div>
      <div class="cm-body">
        <div class="cm-name" title={props.lv.name}>{props.lv.name}</div>
        <div class="small muted cm-author">by {props.lv.author.name} · {ago(props.lv.createdAt)}</div>
        <div class="row cm-stats">
          <button class={`cm-like ${props.lv.likedByMe ? "on" : ""}`} onClick={() => props.onLike(props.lv)} title={props.lv.likedByMe ? "Unlike" : "Like"} aria-pressed={!!props.lv.likedByMe}>
            <Heart on={!!props.lv.likedByMe} /> {props.lv.likes}
          </button>
          <span class="stat small">{Icon.play()} {props.lv.plays} plays</span>
        </div>
        <div class="row" style={{ gap: "8px", "margin-top": "10px" }}>
          <button class="btn mint small" onClick={() => void playUgc(props.lv.id)}>Play</button>
          <button class="btn ghost small" onClick={() => props.onScores(props.lv)}>{Icon.trophy()} Scores</button>
        </div>
      </div>
    </div>
  );
}

export function Community() {
  const [sort, setSort] = createSignal<LevelSort>("new");
  const [levels, setLevels] = createSignal<UserLevelSummary[]>([]);
  const [page, setPage] = createSignal(0);
  const [hasMore, setHasMore] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [offline, setOffline] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [peek, setPeek] = createSignal<UserLevelSummary | null>(null);
  let reqId = 0;

  const load = async (s: LevelSort, p: number) => {
    const id = ++reqId;
    setLoading(true);
    setError(null);
    try {
      const r = await api.listLevels(s, p);
      if (id !== reqId) return;
      batch(() => {
        setOffline(false);
        setLevels((cur) => (p === 0 ? r.levels : [...cur, ...r.levels.filter((l) => !cur.some((c) => c.id === l.id))]));
        setPage(p);
        setHasMore(r.hasMore);
      });
    } catch (e) {
      if (id !== reqId) return;
      if (e instanceof OfflineError) setOffline(true);
      else setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      if (id === reqId) setLoading(false);
    }
  };

  const pick = (s: LevelSort) => {
    if (s === sort() && levels().length) return;
    setSort(s);
    setLevels([]);
    void load(s, 0);
  };

  const like = async (lv: UserLevelSummary) => {
    const was = !!lv.likedByMe;
    const patch = (f: (l: UserLevelSummary) => UserLevelSummary) => setLevels((ls) => ls.map((l) => (l.id === lv.id ? f(l) : l)));
    patch((l) => ({ ...l, likedByMe: !was, likes: Math.max(0, l.likes + (was ? -1 : 1)) }));
    try {
      const r = await api.likeLevel(lv.id);
      patch((l) => ({ ...l, likedByMe: r.liked, likes: r.likes }));
    } catch {
      patch((l) => ({ ...l, likedByMe: was, likes: lv.likes }));
      toast("Couldn't reach the server to like that level", "info", 2200);
    }
  };

  onMount(() => void load(sort(), 0));

  // Keep the title diorama alive behind the panel: when its little run ends, start the next one.
  const timer = setInterval(() => {
    const d = currentDiorama();
    if (screen() === "community" && d?.session.sim.finished) {
      batch(() => {
        goTitle();
        setScreen("community");
      });
    }
  }, 2000);
  onCleanup(() => clearInterval(timer));

  return (
    <div class="cm-wrap">
      <div class="paper cm-panel tilt-l">
        <div class="row cm-head">
          <button class="icon-btn" onClick={() => setScreen("title")} aria-label="Back to title" title="Back">{Icon.back()}</button>
          <div>
            <div class="hand cm-kicker">made by lemming lovers</div>
            <h2>Community Levels</h2>
          </div>
          <div class="spacer" />
          <button class="btn mint" onClick={() => setScreen("editor")}>{"✎ Make your own"}</button>
        </div>
        <div class="row" style={{ margin: "14px 0 10px" }}>
          <div class="tabs cm-tabs">
            <For each={SORTS}>{(s) => <button class={`tab ${sort() === s.id ? "on" : ""}`} onClick={() => pick(s.id)}>{s.name}</button>}</For>
          </div>
          <div class="spacer" />
          <button class="tab" onClick={() => void load(sort(), 0)} title="Refresh">↻ Refresh</button>
        </div>

        <div class="cm-scroll">
          <Show when={offline()}>
            <div class="cm-empty">
              <div class="cm-empty-ic">{Icon.ghost()}</div>
              <h3>The post office is closed</h3>
              <p class="muted">We can't reach the level server right now. Check your connection, or make something in the editor meanwhile; drafts save locally.</p>
              <div class="row" style={{ "justify-content": "center" }}>
                <button class="btn sky small" onClick={() => void load(sort(), 0)}>Try again</button>
                <button class="btn ghost small" onClick={() => setScreen("editor")}>Open editor</button>
              </div>
            </div>
          </Show>
          <Show when={error() && !offline()}>
            <div class="cm-empty"><p class="muted">{error()}</p><button class="btn sky small" onClick={() => void load(sort(), 0)}>Try again</button></div>
          </Show>
          <Show when={!offline() && !error()}>
            <Show when={levels().length || loading()} fallback={
              <div class="cm-empty">
                <div class="cm-empty-ic">{Icon.lemming()}</div>
                <h3>{SORTS.find((s) => s.id === sort())!.empty}</h3>
                <p class="muted">Build a level, clear it once, and it'll show up here for everyone.</p>
                <button class="btn mint small" onClick={() => setScreen("editor")}>Make a level</button>
              </div>
            }>
              <div class="cm-grid">
                <For each={levels()}>{(lv, i) => <LevelTile lv={lv} index={i()} onLike={(l) => void like(l)} onScores={setPeek} />}</For>
              </div>
              <div class="row" style={{ "justify-content": "center", margin: "16px 0 4px" }}>
                <Show when={loading()}><span class="hand faint" style={{ "font-size": "22px" }}>fetching the scrolls…</span></Show>
                <Show when={!loading() && hasMore()}><button class="btn ghost small" onClick={() => void load(sort(), page() + 1)}>Load more</button></Show>
              </div>
            </Show>
          </Show>
        </div>
      </div>

      <Show when={peek()} keyed>
        {(lv) => (
          <Modal onClose={() => setPeek(null)} tilt="r">
            <div class="hand" style={{ "font-size": "20px", color: "var(--accent)" }}>by {lv.author.name}</div>
            <h2 style={{ "margin-bottom": "12px" }}>{lv.name}</h2>
            <Leaderboard levelId={lv.id} compact />
            <div class="row" style={{ "margin-top": "14px" }}>
              <button class="btn ghost small" onClick={() => setPeek(null)}>Close</button>
              <div class="spacer" />
              <button class="btn mint" onClick={() => void playUgc(lv.id)}>Play</button>
            </div>
          </Modal>
        )}
      </Show>
    </div>
  );
}
