import { For, Show, createResource } from "solid-js";
import { SKILLS } from "@lr/sim";
import { dailyChallenge, dayNumber, getLevel } from "@lr/levels";
import { Icon, SKILL_DESC, SKILL_ICONS, SKILL_NAMES } from "./icons";
import { Modal } from "./common";
import {
  buyUpgrade, getSave, hud, modal, playDaily, quitToMap, restart, setHat, setHideUi, setModal, setPhotoMode, setPhotoTime,
  takePhoto, togglePause, totalStars, updateSettings, currentDiorama, stage,
} from "../app/controller";
import { ACHIEVEMENTS, HAT_NAMES, UPGRADES } from "../app/progression";
import { api } from "../net";
import { Leaderboard } from "./MapScreen";

export function PauseMenu() {
  const close = () => {
    setModal(null);
    if (hud()?.paused) togglePause();
  };
  return (
    <Modal onClose={close}>
      <h2>Paused</h2>
      <p class="muted hand" style={{ "font-size": "22px" }}>The lemmings are having a little sit-down.</p>
      <div class="col" style={{ "align-items": "stretch", margin: "12px 0" }}>
        <button class="btn mint" onClick={close}>Resume</button>
        <button class="btn sky" onClick={restart}>Restart</button>
        <button class="btn ghost" onClick={() => setModal("help")}>How to play</button>
        <button class="btn ghost" onClick={() => setModal("settings")}>Settings</button>
        <button class="btn ghost" onClick={quitToMap}>Quit to map</button>
      </div>
    </Modal>
  );
}

export function Settings() {
  const s = () => getSave().settings;
  const slider = (key: "master" | "music" | "sfx" | "voice" | "dof", label: string) => (
    <label class="setting">
      <span>{label}</span>
      <input class="slider" type="range" min="0" max="1" step="0.05" value={s()[key]} onInput={(e) => updateSettings({ [key]: Number(e.currentTarget.value) })} />
    </label>
  );
  const check = (key: "reducedMotion" | "calm" | "showFps" | "followGravity" | "accessiblePhases", label: string) => (
    <label class="setting">
      <span>{label}</span>
      <input type="checkbox" checked={s()[key]} onChange={(e) => updateSettings({ [key]: e.currentTarget.checked })} />
    </label>
  );
  return (
    <Modal onClose={() => setModal(null)}>
      <h2>Settings</h2>
      <div style={{ margin: "12px 0" }}>
        {slider("master", "Master volume")}
        {slider("music", "Music")}
        {slider("sfx", "Sound effects")}
        {slider("voice", "Lemming voices")}
        {slider("dof", "Tilt-shift blur")}
        <label class="setting">
          <span>Graphics</span>
          <select value={s().quality} onChange={(e) => updateSettings({ quality: e.currentTarget.value as "auto" })}>
            <option value="auto">Auto</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low (no AO / DoF)</option>
          </select>
        </label>
        {check("reducedMotion", "Reduced motion")}
        {check("calm", "Calm mode (no shake)")}
        {check("followGravity", "Camera follows gravity")}
        {check("accessiblePhases", "High-contrast other world")}
        {check("showFps", "Show FPS")}
      </div>
      <Show when={s().showFps}><p class="small faint">Rendering at {stage.fps} fps.</p></Show>
    </Modal>
  );
}

export function Achievements() {
  const got = () => Object.keys(getSave().achievements).length;
  return (
    <Modal wide onClose={() => setModal(null)}>
      <h2>Achievements <span class="hand faint" style={{ "font-size": "24px" }}>{got()} / {ACHIEVEMENTS.length}</span></h2>
      <div class="grid" style={{ margin: "14px 0" }}>
        <For each={ACHIEVEMENTS}>
          {(a) => (
            <div class={`ach ${getSave().achievements[a.id] ? "" : "locked"}`}>
              <div class="medal" style={{ width: "34px", height: "34px", "border-radius": "50%", background: "radial-gradient(circle at 35% 30%, #fff3c4, #f2c35b)", display: "grid", "place-items": "center", "flex-shrink": 0 }}>★</div>
              <div>
                <b>{a.name}</b>
                <div class="small muted">{a.desc}</div>
                <Show when={a.reward}>
                  <div class="small" style={{ color: "var(--accent)", "font-weight": 800 }}>
                    {a.reward?.gems ? `+${a.reward.gems} gems` : ""}{a.reward?.hat ? `Hat: ${HAT_NAMES[a.reward.hat]}` : ""}
                  </div>
                </Show>
              </div>
            </div>
          )}
        </For>
      </div>
    </Modal>
  );
}

export function SkillTree() {
  const stars = () => totalStars(getSave());
  return (
    <Modal wide onClose={() => setModal(null)}>
      <h2>Skill Tree</h2>
      <p class="muted">New skills appear as you explore the constellation. Spend gems on upgrades that change how they work. Upgrades are part of your replay, so leaderboards stay fair.</p>
      <div class="row" style={{ gap: "8px", margin: "8px 0" }}>
        <span class="pill">{Icon.star(true)} {stars()}</span>
        <span class="pill">{Icon.gem()} {getSave().gems}</span>
      </div>
      <div class="grid" style={{ "grid-template-columns": "repeat(auto-fill, minmax(240px, 1fr))", margin: "12px 0" }}>
        <For each={SKILLS}>
          {(s) => {
            const seen = () => getSave().seenSkills.includes(s);
            const ups = UPGRADES.filter((u) => u.skill === s);
            return (
              <div class={`ach ${seen() ? "" : "locked"}`} style={{ "align-items": "flex-start", "flex-direction": "column" }}>
                <div class="row">
                  <span style={{ width: "32px", height: "32px", display: "inline-block" }}>{SKILL_ICONS[s]!()}</span>
                  <div>
                    <b>{seen() ? SKILL_NAMES[s] : "???"}</b>
                    <div class="small muted">{seen() ? SKILL_DESC[s] : "Not discovered yet."}</div>
                  </div>
                </div>
                <For each={ups}>
                  {(u) => {
                    const owned = () => getSave().upgrades.includes(u.id);
                    const can = () => !owned() && getSave().gems >= u.cost && stars() >= u.stars;
                    return (
                      <div class="row" style={{ "margin-left": "14px", "border-left": "2px dashed rgba(59,51,80,0.2)", "padding-left": "10px", width: "100%" }}>
                        <div style={{ flex: 1 }}>
                          <b style={{ "font-size": "14px" }}>{u.name}</b>
                          <div class="small muted">{u.desc}</div>
                          <Show when={!owned()}><div class="small faint">Needs ★ {u.stars} · {u.cost} gems</div></Show>
                        </div>
                        <Show when={!owned()} fallback={<span class="pill" style={{ color: "#3f9a6a" }}>Owned</span>}>
                          <button class="btn gold small" disabled={!can()} onClick={() => buyUpgrade(u.id)}>Buy</button>
                        </Show>
                      </div>
                    );
                  }}
                </For>
              </div>
            );
          }}
        </For>
      </div>
    </Modal>
  );
}

export function Wardrobe() {
  const hats = () => getSave().hats;
  return (
    <Modal onClose={() => setModal(null)}>
      <h2>Wardrobe</h2>
      <p class="muted">Earn hats from achievements. Every lemming wears your pick.</p>
      <div class="grid" style={{ "grid-template-columns": "1fr 1fr", margin: "12px 0" }}>
        <button class={`perk ${getSave().hat === null ? "on" : ""}`} onClick={() => setHat(null)}><b>Bare tuft</b><div class="small muted">The classic look.</div></button>
        <For each={Object.keys(HAT_NAMES)}>
          {(h) => {
            const owned = () => hats().includes(h);
            return (
              <button class={`perk ${getSave().hat === h ? "on" : ""} ${owned() ? "" : "locked"}`} disabled={!owned()} onClick={() => setHat(h)}>
                <b>{HAT_NAMES[h]}</b>
                <div class="small muted">{owned() ? "Wear it proudly." : `🔒 ${ACHIEVEMENTS.find((a) => a.reward?.hat === h)?.name ?? ""}`}</div>
              </button>
            );
          }}
        </For>
      </div>
    </Modal>
  );
}

export function Daily() {
  const local = dailyChallenge(dayNumber());
  const [srv] = createResource(() => api.daily().catch(() => null));
  const done = () => getSave().daily[String(local.day)];
  return (
    <Modal wide onClose={() => setModal(null)}>
      <div class="world-tag">Daily Challenge · Day {local.day}</div>
      <h2>{local.level.name}</h2>
      <div class="row" style={{ margin: "12px 0", "flex-wrap": "wrap" }}>
        <For each={local.mutators}>
          {(m) => (
            <div class="perk on" style={{ "max-width": "260px" }}>
              <b>{m.name}</b>
              <div class="small muted">{m.desc}</div>
            </div>
          )}
        </For>
      </div>
      <p class="muted small">
        Everyone gets the same remix today. Your <b>first</b> submitted attempt counts for the board; after that it's practice.
        {srv()?.attempted ? " You've already used your official attempt today." : ""}
      </p>
      <div class="row">
        <button class="btn big sky" onClick={playDaily}>{done() || srv()?.attempted ? "Practice" : "Play"}</button>
      </div>
      <h3 style={{ "margin-top": "16px" }}>Today's board</h3>
      <Leaderboard levelId={local.level.id} />
      <Show when={!getLevel(local.level.id.replace(/^daily-\d+$/, ""))}><span /></Show>
    </Modal>
  );
}

export function PhotoPanel() {
  const d = () => currentDiorama();
  return (
    <div class="paper photo-panel tilt-l" style={{ display: modal() === "photo" ? "block" : "none" }}>
      <h3>Photo mode</h3>
      <p class="small muted">Drag to orbit, scroll to zoom. <kbd>H</kbd> hides this panel, <kbd>Space</kbd> snaps a photo.</p>
      <label class="setting" style={{ "grid-template-columns": "90px 1fr" }}>
        <span>Blur</span>
        <input class="slider" type="range" min="0" max="1" step="0.05" value={getSave().settings.dof} onInput={(e) => updateSettings({ dof: Number(e.currentTarget.value) })} />
      </label>
      <label class="setting" style={{ "grid-template-columns": "90px 1fr" }}>
        <span>Time</span>
        <select onChange={(e) => setPhotoTime(e.currentTarget.value as "golden")} value={d()?.session.level.tod ?? "golden"}>
          <option value="dawn">Dawn</option>
          <option value="noon">Noon</option>
          <option value="golden">Golden hour</option>
          <option value="dusk">Dusk</option>
          <option value="night">Night</option>
        </select>
      </label>
      <div class="row" style={{ "margin-top": "10px" }}>
        <button class="btn gold" onClick={() => void takePhoto()}>Snap ✿</button>
        <button class="btn ghost small" onClick={() => setHideUi(true)}>Hide UI</button>
        <button class="btn ghost small" onClick={() => setPhotoMode(false)}>Done</button>
      </div>
    </div>
  );
}

export function Help() {
  const rows: [string, string][] = [
    ["Click a lemming", "Assign the selected skill"],
    ["1–0", "Pick a skill"],
    ["Right-drag", "Orbit (release to snap)"],
    ["Q / E", "Rotate the view 90°"],
    ["Scroll / WASD", "Zoom / pan"],
    ["Space", "Pause (you can still assign)"],
    ["F", "Fast forward 1× / 2× / 4×"],
    ["R", "Rewind 5 seconds (limited)"],
    ["Tab", "Peek into the other world"],
    ["G", "Camera follows the selected lemming's gravity"],
    ["N N", "Nuke. Oh no!"],
    ["P", "Photo mode"],
    ["Right-click", "With Signpost: point left instead of right"],
  ];
  return (
    <Modal onClose={() => setModal(null)}>
      <h2>How to play</h2>
      <p class="muted">Lemmings walk forward and turn around at walls. Guide enough of them home by handing out skills. Three dimensions means three new tricks: <b>gravity</b> can turn walls into floors, <b>phases</b> hide a second world inside the first, and <b>perspective</b> can make impossible bridges real.</p>
      <table class="board" style={{ margin: "10px 0" }}>
        <tbody>
          <For each={rows}>{([k, v]) => <tr><td><kbd>{k}</kbd></td><td>{v}</td></tr>}</For>
        </tbody>
      </table>
      <p class="small muted">Score = saved × 1000 + combos + gems, multiplied by time, skill thrift, golden lemmings and perks. Get lemmings through the exit less than ⅔ s apart to chain combos. Hold a crowd back, then let them go!</p>
    </Modal>
  );
}

export function HallOfFame() {
  const [data] = createResource(() => api.globalLeaderboard(50).catch(() => null));
  return (
    <Modal onClose={() => setModal(null)}>
      <h2>Hall of Fame</h2>
      <p class="muted small">Sum of every player's best verified score across the campaign.</p>
      <Show when={!data.loading} fallback={<p class="faint">Unrolling the scroll…</p>}>
        <Show when={data()} fallback={<p class="faint">The leaderboard server is offline.</p>}>
          <table class="board" style={{ "margin-top": "10px" }}>
            <tbody>
              <For each={data()!.entries}>
                {(e) => (
                  <tr class={data()!.me?.player.id === e.player.id ? "me" : ""}>
                    <td class="rank">{e.rank}</td>
                    <td>{e.player.name}</td>
                    <td class="small muted">{e.levels} levels</td>
                    <td class="val">{e.total.toLocaleString()}</td>
                  </tr>
                )}
              </For>
            </tbody>
          </table>
          <Show when={data()!.me && !data()!.entries.some((e) => e.player.id === data()!.me!.player.id)}>
            <p class="small">You: #{data()!.me!.rank} · {data()!.me!.total.toLocaleString()}</p>
          </Show>
        </Show>
      </Show>
    </Modal>
  );
}
