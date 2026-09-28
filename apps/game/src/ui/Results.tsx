import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import { Icon } from "./icons";
import { Modal, fmtTime } from "./common";
import { goMap, nextLevel, restart, results, quitToMap } from "../app/controller";
import { audio } from "../audio";
import { Leaderboard } from "./MapScreen";

export function Results() {
  const r = () => results()!;
  const s = () => r().run.score;
  const [shown, setShown] = createSignal(0);
  const [total, setTotal] = createSignal(0);
  const lines = () => {
    const sc = s();
    const out: [string, string][] = [
      ["Lemmings saved", `${r().run.stats.saved} × 1000`],
      ["Combo chains", `+${sc.combo}${sc.bestChain > 1 ? ` (best ×${sc.bestChain})` : ""}`],
      ["Gems", `+${sc.collect}`],
      ["Time", `×${sc.timeMult.toFixed(2)}`],
      ["Skill thrift", `×${sc.skillMult.toFixed(2)}`],
    ];
    if (sc.goldenMult > 1) out.push(["Golden lemmings", `×${sc.goldenMult.toFixed(2)}`]);
    if (sc.perkMult !== 1) out.push(["Perks", `×${sc.perkMult.toFixed(2)}`]);
    if (sc.rewindMult !== 1) out.push(["Rewinds", `×${sc.rewindMult.toFixed(2)}`]);
    return out;
  };
  onMount(() => {
    let k = 0;
    const id = setInterval(() => {
      k++;
      setShown(k);
      audio.sfx("stamp", { pitch: 0.9 + k * 0.05 });
      if (k >= lines().length) {
        clearInterval(id);
        const target = s().total;
        const t0 = performance.now();
        const tick = () => {
          const p = Math.min(1, (performance.now() - t0) / 900);
          setTotal(Math.round(target * (1 - (1 - p) ** 3)));
          if (Math.random() < 0.4) audio.sfx("tally", { pitch: 1 + p });
          if (p < 1) requestAnimationFrame(tick);
          else s().stars && s().stars > 0 && audio.stinger("star", s().stars);
        };
        requestAnimationFrame(tick);
      }
    }, 260);
    onCleanup(() => clearInterval(id));
  });
  const srv = () => r().server;
  return (
    <Modal>
      <div class="results col" style={{ "text-align": "center", gap: "4px" }}>
        <div class="hand" style={{ "font-size": "24px", color: "var(--accent)" }}>{r().run.level.name}</div>
        <h1>{s().passed ? (r().run.stats.saved === r().run.level.lemmings ? "Everyone's home!" : "Level complete!") : "Not quite…"}</h1>
        <Show when={s().passed}>
          <div class="bigstars">
            <For each={[0, 1, 2]}>{(i) => <span class="s" style={{ "animation-delay": `${1.6 + i * 0.25}s` }}>{Icon.star(i < s().stars)}</span>}</For>
          </div>
        </Show>
        <Show when={!s().passed}>
          <p class="muted">You saved {r().run.stats.saved} of {r().run.level.saveQuota} needed. They believe in you.</p>
        </Show>
        <div class="breakdown" style={{ "text-align": "left" }}>
          <For each={lines().slice(0, shown())}>
            {([k, v]) => (
              <>
                <span class="line muted">{k}</span>
                <span class="line v">{v}</span>
              </>
            )}
          </For>
        </div>
        <div class="total">{total().toLocaleString()}</div>
        <div class="row" style={{ "justify-content": "center", gap: "14px" }}>
          <span class="small muted">{fmtTime(r().run.ticks)} · par {fmtTime(r().run.level.parTime)}</span>
          <Show when={r().rec.newBest}><span class="newbest">New best!</span></Show>
          <Show when={r().rec.gemsEarned > 0}><span class="pill">{Icon.gem()} +{r().rec.gemsEarned}</span></Show>
        </div>
        <div class="small" style={{ "min-height": "20px", "margin-top": "6px" }}>
          <Show when={srv() === "pending"}><span class="faint">Verifying your run with the leaderboard spirits…</span></Show>
          <Show when={srv() && srv() !== "pending"}>
            {(() => {
              const x = srv() as Exclude<ReturnType<typeof srv>, "pending" | null>;
              return <span class="muted">Verified ✓ {x.rank ? `· rank #${x.rank}` : ""} {x.personalBest ? "· personal best" : ""}{x.dailyOfficial ? " · counts for today's board" : ""}</span>;
            })()}
          </Show>
          <Show when={srv() === null}><span class="faint">Offline. Your run is queued and will sync later.</span></Show>
        </div>
        <Show when={r().rec.perks.length}>
          <div class="hand" style={{ "font-size": "20px", color: "var(--lav)" }}>New perk unlocked: {r().rec.perks.join(", ")}</div>
        </Show>
        <div class="row" style={{ "justify-content": "center", margin: "14px 0 6px", "flex-wrap": "wrap" }}>
          <button class="btn ghost" onClick={restart}>Retry</button>
          <button class="btn ghost" onClick={() => (r().ugc || r().isDaily ? quitToMap() : goMap(r().run.level.id))}>Map</button>
          <Show when={s().passed && !r().isDaily && !r().ugc}>
            <button class="btn big mint" onClick={nextLevel}>Next</button>
          </Show>
        </div>
        <Show when={srv() && srv() !== "pending"}>
          <div style={{ "text-align": "left", "margin-top": "8px" }}>
            <Leaderboard levelId={r().run.level.id} compact />
          </div>
        </Show>
      </div>
    </Modal>
  );
}
