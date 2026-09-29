import { For, Show, createResource, createSignal } from "solid-js";
import { PERKS, SKILLS, type PerkId } from "@lr/sim";
import { CONSTELLATION, WORLDS } from "@lr/levels";
import { Icon, SKILL_ICONS, SKILL_NAMES } from "./icons";
import { Stars, fmtTime } from "./common";
import {
  fetchBoard, getSave, goTitle, raceGhost, setRaceGhost, levelFor, perkPreview, playLevel, selectNode, selectedNode, setModal, togglePerk, totalStars, watchRun,
} from "../app/controller";
import { PERK_UNLOCK, nodeState } from "../app/progression";

export function Leaderboard(props: { levelId: string; compact?: boolean }) {
  const [type, setType] = createSignal<"score" | "time" | "saved">("score");
  const [scope, setScope] = createSignal<"global" | "friends">("global");
  const [data] = createResource(() => [props.levelId, type(), scope()] as const, ([id, t, s]) => fetchBoard(id, t, s));
  const val = (e: { score: number; timeTicks: number; saved: number }) => (type() === "score" ? e.score.toLocaleString() : type() === "time" ? fmtTime(e.timeTicks) : String(e.saved));
  return (
    <div class="col" style={{ gap: "6px" }}>
      <div class="row">
        <div class="tabs">
          <button class={`tab ${type() === "score" ? "on" : ""}`} onClick={() => setType("score")}>Score</button>
          <button class={`tab ${type() === "time" ? "on" : ""}`} onClick={() => setType("time")}>Fastest</button>
          <button class={`tab ${type() === "saved" ? "on" : ""}`} onClick={() => setType("saved")}>Saved</button>
        </div>
        <div class="spacer" />
        <div class="tabs">
          <button class={`tab ${scope() === "global" ? "on" : ""}`} onClick={() => setScope("global")}>World</button>
          <button class={`tab ${scope() === "friends" ? "on" : ""}`} onClick={() => setScope("friends")}>Friends</button>
        </div>
      </div>
      <Show when={!data.loading} fallback={<div class="small faint">Fetching the scrolls…</div>}>
        <Show when={data()} fallback={<div class="small faint">Leaderboards are offline. Your runs will sync later.</div>}>
          <Show when={data()!.entries.length} fallback={<div class="small faint">No runs yet. Be the first!</div>}>
            <table class="board">
              <tbody>
                <For each={data()!.entries.slice(0, props.compact ? 5 : 20)}>
                  {(e) => (
                    <tr class={data()!.me?.runId === e.runId ? "me" : ""}>
                      <td class="rank">{e.rank}</td>
                      <td>{e.player.name}</td>
                      <td class="val">{val(e)}</td>
                      <td style={{ width: "28px" }}>
                        <button class="tab" title="Watch this run" onClick={() => watchRun(e.runId)} style={{ padding: "2px 4px" }}>▶</button>
                      </td>
                    </tr>
                  )}
                </For>
                <Show when={data()!.me && !data()!.entries.some((e) => e.runId === data()!.me!.runId)}>
                  <tr class="me"><td class="rank">{data()!.me!.rank}</td><td>You</td><td class="val">{val(data()!.me!)}</td><td /></tr>
                </Show>
              </tbody>
            </table>
          </Show>
        </Show>
      </Show>
    </div>
  );
}

function LevelCard(props: { id: string }) {
  const lv = () => levelFor(props.id)!;
  const rec = () => getSave().levels[props.id];
  const world = () => WORLDS.find((w) => w.id === lv().world);
  const node = () => CONSTELLATION.find((n) => n.id === props.id)!;
  const state = () => nodeState(getSave(), node());
  const mult = () => perkPreview();
  return (
    <div class="paper level-card tilt-r">
      <div class="world-tag">{world()?.name}</div>
      <div class="row" style={{ "align-items": "flex-start" }}>
        <h2 style={{ flex: 1 }}>{lv().name}</h2>
        <Stars n={rec()?.stars ?? 0} />
      </div>
      <Show when={state() === "locked"}>
        <p class="muted">
          Locked. {node().stars ? `Needs ★ ${node().stars} (you have ${totalStars(getSave())}) and ` : ""}clear a neighbouring level first.
        </p>
      </Show>
      <Show when={state() !== "locked"}>
        <p class="muted" style={{ margin: "8px 0" }}>{lv().hint}</p>
        <div class="row small" style={{ "font-weight": 800, gap: "14px" }}>
          <span class="stat">{Icon.lemming()} Save {lv().saveQuota}/{lv().lemmings}</span>
          <span class="stat">{Icon.clock()} Par {fmtTime(lv().parTime)}</span>
          <Show when={rec()?.bestScore}>
            <span class="stat">{Icon.trophy()} {rec()!.bestScore.toLocaleString()}</span>
          </Show>
        </div>
        <div class="skills-mini" style={{ margin: "10px 0" }}>
          <For each={SKILLS.filter((s) => (lv().skills[s] ?? 0) > 0)}>
            {(s) => <span title={SKILL_NAMES[s]}>{SKILL_ICONS[s]!()}{lv().skills[s]}</span>}
          </For>
          <Show when={!SKILLS.some((s) => (lv().skills[s] ?? 0) > 0)}><span class="faint">No skills. Just vibes.</span></Show>
        </div>
        <h3 style={{ "margin-top": "10px" }}>Perks <span class={`mult ${mult() > 1 ? "up" : mult() < 1 ? "down" : ""}`}>×{mult().toFixed(2)}</span></h3>
        <div class="grid" style={{ "grid-template-columns": "1fr 1fr", margin: "8px 0" }}>
          <For each={Object.values(PERKS)}>
            {(p) => {
              const unlocked = () => getSave().perks.includes(p.id as PerkId);
              const on = () => getSave().equipped.includes(p.id as PerkId);
              return (
                <button class={`perk ${on() ? "on" : ""} ${unlocked() ? "" : "locked"}`} disabled={!unlocked()} onClick={() => togglePerk(p.id as PerkId)} title={unlocked() ? p.desc : PERK_UNLOCK[p.id as PerkId].hint}>
                  <div class="row" style={{ gap: "6px" }}>
                    <b style={{ "font-size": "14px" }}>{p.name}</b>
                    <span class={`mult small ${p.mult > 1 ? "up" : p.mult < 1 ? "down" : ""}`}>×{p.mult}</span>
                  </div>
                  <div class="small muted">{unlocked() ? p.desc : `🔒 ${PERK_UNLOCK[p.id as PerkId].hint}`}</div>
                </button>
              );
            }}
          </For>
        </div>
        <div class="row" style={{ margin: "12px 0" }}>
          <button class="btn big" onClick={() => playLevel(lv())}>Play</button>
          <div class="spacer" />
          <Show when={rec()?.best}>
            <label class="row small" style={{ gap: "6px", "font-weight": 800, cursor: "pointer" }} title="A translucent replay of your best run plays alongside you">
              <input type="checkbox" checked={raceGhost()} onChange={(e) => setRaceGhost(e.currentTarget.checked)} /> Race my ghost
            </label>
          </Show>
        </div>
        <Leaderboard levelId={props.id} compact />
      </Show>
    </div>
  );
}

export function MapScreen() {
  const stars = () => totalStars(getSave());
  return (
    <>
      <div class="cons-top">
        <button class="icon-btn" onClick={goTitle} aria-label="Back to title">{Icon.back()}</button>
        <span class="pill">{Icon.star(true)} {stars()}</span>
        <span class="pill">{Icon.gem()} {getSave().gems}</span>
        <div class="spacer" />
        <button class="btn sky small" onClick={() => setModal("daily")}>{"Daily"}</button>
        <button class="btn lav small" onClick={() => setModal("tree")}>Skill Tree</button>
        <button class="btn gold small" onClick={() => setModal("wardrobe")}>Wardrobe</button>
        <button class="btn ghost small" onClick={() => setModal("achievements")}>Achievements</button>
        <button class="icon-btn" onClick={() => setModal("fame")} aria-label="Hall of Fame" title="Hall of Fame">{Icon.trophy()}</button>
        <button class="icon-btn" onClick={() => setModal("profile")} aria-label="Profile" title="Profile & friends">{Icon.users()}</button>
        <button class="icon-btn" onClick={() => setModal("settings")} aria-label="Settings">{Icon.gear()}</button>
      </div>
      <Show when={selectedNode()} keyed>
        {(id) => <LevelCard id={id} />}
      </Show>
      <Show when={!selectedNode()}>
        <div class="paper toast hint" style={{ position: "absolute", bottom: "24px", left: "50%", transform: "translateX(-50%)" }}>
          Pick a star to visit. Drag to look around.
        </div>
      </Show>
      <button class="btn ghost small" style={{ position: "absolute", left: "16px", bottom: "16px" }} onClick={() => selectNode(null)}>Overview</button>
    </>
  );
}
