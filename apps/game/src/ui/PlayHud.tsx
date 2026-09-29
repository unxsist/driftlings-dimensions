import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { WORLDS } from "@lr/levels";
import { SKILLS, type Skill } from "@lr/sim";
import { Icon, SKILL_DESC, SKILL_ICONS, SKILL_NAMES } from "./icons";
import { fmtTime } from "./common";
import {
  cycleSpeed, doNuke, modal, doRewind, followGravity, getSave, hideUi, hud, nukeArmed, playInfo, rotateCam, selectSkill, setModal, setPhotoMode,
  skill, toggleFollow, turnLeft, togglePause, togglePhaseView,
} from "../app/controller";
import { UPGRADES } from "../app/progression";

function IntroCard() {
  const [show, setShow] = createSignal(true);
  const lv = () => playInfo()?.level;
  onMount(() => {
    const t = setTimeout(() => setShow(false), 3200);
    onCleanup(() => clearTimeout(t));
  });
  return (
    <Show when={show() && lv() && !playInfo()?.opts.spectate}>
      <div class="intro-card passthrough">
        <div class="hand">{playInfo()?.opts.daily ? "Daily challenge" : WORLDS.find((w) => w.id === lv()!.world)?.name ?? ""}</div>
        <h1>{lv()!.name}</h1>
        <div class="intro-goal">Save {lv()!.saveQuota} of {lv()!.lemmings}</div>
      </div>
    </Show>
  );
}

export function PlayHud() {
  const h = () => hud();
  const lv = () => playInfo()?.level;
  const avail = () => SKILLS.filter((s) => (lv()?.skills[s] ?? 0) > 0);
  const upgraded = (s: Skill) => UPGRADES.some((u) => u.skill === s && getSave().upgrades.includes(u.id));
  const spectating = () => !!playInfo()?.opts.spectate;
  return (
    <Show when={h() && !hideUi() && modal() !== "photo"}>
      <Show when={playInfo()} keyed>{(_p) => <IntroCard />}</Show>
      <div class="hud-top">
        <div class="paper hud-card tilt-l">
          <div class="hud-level">{lv()?.name}</div>
          <div class="stats">
            <span class="stat" title="Out">{Icon.lemming()} {h()!.out}/{h()!.total}</span>
            <span class="stat" title="Saved">{Icon.door()} {h()!.saved}</span>
            <span class="stat muted" title="Needed">need {h()!.needed}</span>
            <Show when={h()!.gems + h()!.golden > 0}>
              <span class="stat">{Icon.gem()} {h()!.gems + h()!.golden}</span>
            </Show>
          </div>
          <div class="progress">
            <i style={{ width: `${(h()!.saved / h()!.total) * 100}%` }} />
            <span class="quota" style={{ left: `${(h()!.needed / h()!.total) * 100}%` }} />
          </div>
        </div>
        <div class="paper hud-card tilt-r" style={{ "text-align": "center" }}>
          <div class={`timer ${h()!.timeLeft < 30 * 60 ? "low" : ""}`}>{fmtTime(h()!.timeLeft)}</div>
          <div class="small muted" style={{ "font-weight": 800 }}>
            {h()!.elapsed <= h()!.par ? `par ${fmtTime(h()!.par - h()!.elapsed)}` : "over par"}
          </div>
        </div>
        <div class="spacer" />
        <div class="toolbar">
          <Show when={h()!.hasPhases}>
            <button class={`icon-btn ${h()!.viewPhase ? "on" : ""}`} onClick={togglePhaseView} title="Peek into the other world (Tab)">{Icon.phase()}</button>
          </Show>
          <button class="icon-btn" onClick={() => rotateCam(-1)} title="Rotate view (Q)">{Icon.camL()}</button>
          <button class="icon-btn" onClick={() => rotateCam(1)} title="Rotate view (E)">{Icon.camR()}</button>
          <button class={`icon-btn ${followGravity() ? "on" : ""}`} onClick={toggleFollow} title="Camera follows selected lemming's gravity (G)">{Icon.up()}</button>
          <button class={`icon-btn ${h()!.paused ? "on" : ""}`} onClick={togglePause} title="Pause (Space)">{h()!.paused ? Icon.play() : Icon.pause()}</button>
          <button class={`icon-btn ${h()!.speed > 1 ? "on" : ""}`} onClick={cycleSpeed} title="Fast forward (F)">
            {Icon.ff()}
            <Show when={h()!.speed > 1}><span class="badge">{h()!.speed}×</span></Show>
          </button>
          <Show when={!spectating()}>
            <button class="icon-btn" onClick={doRewind} title="Rewind 5 seconds (R)" disabled={h()!.rewinds <= 0}>
              {Icon.rewind()}
              <span class="badge" style={{ background: "var(--accent-2)" }}>{h()!.rewinds}</span>
            </button>
            <button class={`icon-btn ${nukeArmed() ? "on" : ""}`} onClick={doNuke} title="Nuke (N, twice)" style={{ color: "var(--danger)" }} disabled={h()!.nuked}>{Icon.nuke()}</button>
          </Show>
          <button class="icon-btn" onClick={() => setPhotoMode(true)} title="Photo mode (P)">{Icon.photo()}</button>
          <button class="icon-btn" onClick={() => setModal("pause")} title="Menu (Esc)">{Icon.menu()}</button>
        </div>
      </div>
      <Show when={!spectating() && avail().length}>
        <div class="paper skillbar">
          <For each={avail()}>
            {(s, i) => {
              const n = () => h()!.skills[s] ?? 0;
              return (
                <button class={`skill ${skill() === s ? "sel" : ""} ${n() <= 0 ? "empty" : ""}`} onClick={() => selectSkill(s)} title={`${SKILL_NAMES[s]}: ${SKILL_DESC[s]}`}>
                  <span class="key">{i() === 9 ? 0 : i() + 1}</span>
                  <Show when={upgraded(s)}><span class="upg" title="Upgraded" /></Show>
                  {SKILL_ICONS[s]!()}
                  <span class="count">{n()}</span>
                  <Show when={s === "turner"}><span class="dir">{turnLeft() ? "←" : "→"}</span></Show>
                </button>
              );
            }}
          </For>
        </div>
      </Show>
      <Show when={h()!.paused}>
        <div class="paper toast hint tilt-l" style={{ position: "absolute", bottom: "120px", left: "50%", transform: "translateX(-50%)" }}>
          Paused. You can still assign skills.
        </div>
      </Show>
    </Show>
  );
}
