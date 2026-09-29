import { For, Show, batch, createEffect, createSignal, onCleanup, onMount, type JSX } from "solid-js";
import { Dir, Mat, PHASE_A, PHASE_B, PHASE_BOTH, SKILLS, encodeInputs, levelToJSON, type Skill } from "@lr/sim";
import { OfflineError, UGC_LIMITS } from "@lr/net";
import { WORLDS } from "@lr/levels";
import { goTitle, playLevel, playUgc, setEditorTestDone, setModal, setScreen, stage, toast } from "../app/controller";
import { api } from "../net";
import { PALETTES } from "../render/palette";
import { EditorView } from "../editor/editorView";
import { EditorInput, TOOL_COLORS, pickTool } from "../editor/tools";
import {
  MATERIALS, TICKS, boxCarve, boxHeight, camSnap, canPublish, cancelPending, contentHash, draftName, entFacing, entityKind, entranceLift,
  exportLevel, hover, lastPass, layer, level, linkDraft, material, padDir, pending, phaseBrush, pushUndo, recordPass, redo, redoLen,
  replaceLevel, resizeLevel, rev, setBoxCarve, setBoxHeight, setCamSnap, setDraftName, setEntFacing, setEntityKind, setEntranceLift,
  setLayer, setLinkDraft, setMaterial, setMeta, setPadDir, setPhaseBrush, setSkill, setViewPhase, shiftLevel, templateLevel, tool, touch,
  undo, undoLen, validation, viewPhase, type EntityKind, type Tool,
} from "../editor/store";
import * as storeDebug from "../editor/store";
import { deleteDraft, exportFile, importFile, listDrafts, loadDraft, saveDraft } from "../editor/drafts";
import { Icon, SKILL_ICONS, SKILL_NAMES } from "./icons";
import { Modal, fmtTime } from "./common";

// ─── Icons (same hand-drawn line style as ui/icons) ─────────────────────────

const S = (props: { children: JSX.Element }) => (
  <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">{props.children}</svg>
);
const TI = {
  place: () => <S><path d="M16 4l10 5v12l-10 5-10-5V9z" /><path d="M6 9l10 5 10-5M16 14v12" /></S>,
  erase: () => <S><path d="M19 5l9 9-11 11H9l-5-5z" /><path d="M13 11l9 9" /><path d="M9 25h18" /></S>,
  paint: () => Icon.brush(),
  box: () => <S><rect x="5" y="9" width="18" height="18" rx="2" /><path d="M5 9l5-5h18v18l-5 5M23 9l5-5" /></S>,
  eyedrop: () => <S><path d="M20 5l7 7-3 3-7-7z" /><path d="M18 11L7 22l-1 5 5-1 11-11" /></S>,
  phase: () => Icon.phase(),
  entity: () => Icon.door(),
  undo: () => <S><path d="M10 13h11a6 6 0 0 1 0 12h-6" /><path d="M14 8l-5 5 5 5" /></S>,
  redo: () => <S><path d="M22 13H11a6 6 0 0 0 0 12h6" /><path d="M18 8l5 5-5 5" /></S>,
  save: () => <S><path d="M6 5h16l4 4v18H6z" /><path d="M11 5v7h9V5M10 27v-8h12v8" /></S>,
  play: () => Icon.play(),
  upload: () => <S><path d="M16 22V6M9 13l7-7 7 7" /><path d="M6 22v5h20v-5" /></S>,
};

const TOOLS: { id: Tool; name: string; key: string; tip: string }[] = [
  { id: "place", name: "Place", key: "B", tip: "Click to place a block; drag to paint a row." },
  { id: "erase", name: "Erase", key: "X", tip: "Remove blocks and entities." },
  { id: "paint", name: "Paint", key: "P", tip: "Change the material of existing blocks." },
  { id: "box", name: "Box fill", key: "R", tip: "Drag a rectangle to fill (or carve) a box." },
  { id: "eyedrop", name: "Eyedropper", key: "I", tip: "Pick a block's material and phase." },
  { id: "phase", name: "Phase brush", key: "H", tip: "Make blocks exist in world A, world B, or both." },
  { id: "entity", name: "Entities", key: "N", tip: "Entrances, exits, pickups and gadgets." },
];

const ENTITIES: { id: EntityKind; name: string; tip: string }[] = [
  { id: "entrance", name: "Entrance", tip: "Trapdoor where lemmings drop in" },
  { id: "exit", name: "Exit", tip: "The cottage they need to reach" },
  { id: "secret", name: "Secret exit", tip: "A hidden burrow" },
  { id: "gem", name: "Gem", tip: "Bonus pickup" },
  { id: "golden", name: "Golden statue", tip: "Rare treasure" },
  { id: "water", name: "Water", tip: "Drag a pool. Lemmings can't swim!" },
  { id: "lava", name: "Lava", tip: "Drag a pool of something hot" },
  { id: "gravityPad", name: "Gravity pad", tip: "Changes which way is down" },
  { id: "phaseGate", name: "Phase gate", tip: "Walk through to swap worlds" },
  { id: "teleporter", name: "Teleporter", tip: "Click the sender, then the receiver" },
  { id: "link", name: "Perspective link", tip: "Click 'from', then 'to', then pick the view" },
];

const HDIRS: { d: Dir; label: string }[] = [
  { d: Dir.PX, label: "+X" }, { d: Dir.NX, label: "−X" }, { d: Dir.PZ, label: "+Z" }, { d: Dir.NZ, label: "−Z" },
];
const ALLDIRS: { d: Dir; label: string }[] = [...HDIRS, { d: Dir.PY, label: "Up" }, { d: Dir.NY, label: "Down" }];
const TODS = ["dawn", "noon", "golden", "dusk", "night"] as const;
const PHASES = [
  { v: PHASE_BOTH, name: "Both", tip: "Solid in both worlds" },
  { v: PHASE_A, name: "A only", tip: "Only exists in world A" },
  { v: PHASE_B, name: "B only", tip: "Only exists in world B" },
];

const matColor = (m: number) => {
  const p = PALETTES[level.world ?? "meadow"] ?? PALETTES.meadow!;
  return m === Mat.EARTH ? p.earth : m === Mat.STONE ? p.stone : m === Mat.BRICK ? p.brick : m === Mat.SAND ? p.sand : p.metal;
};

// ─── Small controls ─────────────────────────────────────────────────────────

function Stepper(props: { value: number; min: number; max: number; step?: number; onChange: (v: number) => void; fmt?: (v: number) => string; width?: string }) {
  const step = () => props.step ?? 1;
  const set = (v: number) => {
    const c = Math.max(props.min, Math.min(props.max, Math.round(v / step()) * step()));
    if (c !== props.value) props.onChange(c);
  };
  return (
    <div class="ed-stepper">
      <button onClick={() => set(props.value - step())} disabled={props.value <= props.min} aria-label="Decrease">−</button>
      <Show when={!props.fmt} fallback={<span class="ed-val" style={{ width: props.width ?? "48px" }}>{props.fmt!(props.value)}</span>}>
        <input
          type="number" value={props.value} min={props.min} max={props.max} style={{ width: props.width ?? "48px" }}
          onChange={(e) => set(Number(e.currentTarget.value) || props.min)}
        />
      </Show>
      <button onClick={() => set(props.value + step())} disabled={props.value >= props.max} aria-label="Increase">+</button>
    </div>
  );
}

function Seg<T>(props: { options: { v: T; label: string; title?: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div class="tabs ed-seg">
      <For each={props.options}>
        {(o) => <button class={`tab ${props.value === o.v ? "on" : ""}`} title={o.title} onClick={() => props.onChange(o.v)}>{o.label}</button>}
      </For>
    </div>
  );
}

// ─── Tool options flyout ────────────────────────────────────────────────────

function MaterialPicker() {
  rev();
  return (
    <div class="ed-mats">
      <For each={MATERIALS}>
        {(m) => (
          <button class={`ed-mat ${material() === m.id ? "on" : ""}`} onClick={() => setMaterial(m.id)} title={`${m.name} (${m.key})`}>
            <i style={{ background: matColor(m.id) }} />
            <span>{m.name}</span>
            <kbd>{m.key}</kbd>
          </button>
        )}
      </For>
    </div>
  );
}

function PhasePicker() {
  return (
    <div class="col" style={{ gap: "6px" }}>
      <div class="ed-label">Phase</div>
      <Seg options={PHASES.map((p) => ({ v: p.v, label: p.name, title: p.tip }))} value={phaseBrush()} onChange={setPhaseBrush} />
    </div>
  );
}

function ToolOptions(props: { input: () => EditorInput | null }) {
  const refresh = () => props.input()?.refreshHover();
  return (
    <div class="paper ed-flyout tilt-r">
      <div class="ed-flyout-title">{TOOLS.find((t) => t.id === tool())!.name}</div>
      <div class="small muted" style={{ "margin-bottom": "8px" }}>{TOOLS.find((t) => t.id === tool())!.tip}</div>
      <Show when={tool() === "place" || tool() === "paint" || (tool() === "box" && !boxCarve())}>
        <MaterialPicker />
      </Show>
      <Show when={tool() === "place" || (tool() === "box" && !boxCarve())}>
        <PhasePicker />
      </Show>
      <Show when={tool() === "phase"}>
        <PhasePicker />
        <p class="small muted">Blocks outside the world you're viewing show as a watercolor ghost. <kbd>Tab</kbd> flips the view.</p>
      </Show>
      <Show when={tool() === "box"}>
        <div class="col" style={{ gap: "6px", "margin-top": "8px" }}>
          <Seg options={[{ v: false, label: "Fill" }, { v: true, label: "Carve" }]} value={boxCarve()} onChange={(v) => { setBoxCarve(v); refresh(); }} />
          <div class="row"><span class="ed-label">{boxCarve() ? "Depth" : "Height"}</span><div class="spacer" /><Stepper value={boxHeight()} min={1} max={level.size[1]} onChange={(v) => { setBoxHeight(v); refresh(); }} /></div>
        </div>
      </Show>
      <Show when={tool() === "entity"}>
        <div class="ed-ents">
          <For each={ENTITIES}>
            {(e) => (
              <button class={`ed-ent ${entityKind() === e.id ? "on" : ""}`} title={e.tip} onClick={() => { setEntityKind(e.id); cancelPending(); refresh(); }}>
                {e.name}
              </button>
            )}
          </For>
        </div>
        <div class="small muted" style={{ margin: "6px 0" }}>{ENTITIES.find((e) => e.id === entityKind())!.tip}</div>
        <Show when={entityKind() === "entrance"}>
          <div class="col" style={{ gap: "6px" }}>
            <div class="ed-label">Lemmings walk towards</div>
            <Seg options={HDIRS.map((h) => ({ v: h.d, label: h.label }))} value={entFacing()} onChange={setEntFacing} />
            <div class="row"><span class="ed-label">Height above ground</span><div class="spacer" /><Stepper value={entranceLift()} min={0} max={4} onChange={(v) => { setEntranceLift(v); refresh(); }} /></div>
          </div>
        </Show>
        <Show when={entityKind() === "gravityPad"}>
          <div class="col" style={{ gap: "6px" }}>
            <div class="ed-label">New "down"</div>
            <Seg options={ALLDIRS.map((h) => ({ v: h.d, label: h.label }))} value={padDir()} onChange={setPadDir} />
          </div>
        </Show>
        <Show when={pending()}>
          <div class="ed-pending">
            {pending()!.kind === "teleporter" ? "Now click where the receiver goes." : "Now click the 'to' cell."}
            <button class="tab" onClick={() => { cancelPending(); refresh(); }}>Cancel</button>
          </div>
        </Show>
      </Show>
      <Show when={tool() === "erase"}>
        <p class="small muted" style={{ margin: 0 }}>Entities are removed first; a teleporter takes its partner with it.</p>
      </Show>
    </div>
  );
}

// ─── Link dialog ────────────────────────────────────────────────────────────

function LinkDialog(props: { view: () => EditorView | null }) {
  const d = () => linkDraft()!;
  const add = () => {
    const l = d();
    pushUndo();
    level.links = [...(level.links ?? []), { snap: l.snap, from: l.from, dir: l.dir, to: l.to }];
    setLinkDraft(null);
    touch({ entities: true });
    toast("Perspective link added", "info", 1500);
  };
  return (
    <div class="paper ed-linkdlg tilt-l">
      <h3>Perspective link</h3>
      <p class="small muted" style={{ margin: "4px 0 10px" }}>
        While the camera sits at the chosen view, a lemming walking <b>{HDIRS.find((h) => h.d === d().dir)?.label}</b> off ({d().from.join(", ")}) lands on ({d().to.join(", ")}).
      </p>
      <div class="col" style={{ gap: "8px" }}>
        <div class="row"><span class="ed-label" style={{ width: "80px" }}>Direction</span><Seg options={HDIRS.map((h) => ({ v: h.d, label: h.label }))} value={d().dir} onChange={(v) => setLinkDraft({ ...d(), dir: v })} /></div>
        <div class="row">
          <span class="ed-label" style={{ width: "80px" }}>View</span>
          <Seg options={[0, 1, 2, 3].map((s) => ({ v: s, label: `${s + 1}` }))} value={d().snap} onChange={(v) => { setLinkDraft({ ...d(), snap: v }); props.view()?.snapTo(v); setCamSnap(v); }} />
        </div>
      </div>
      <div class="row" style={{ "margin-top": "12px" }}>
        <button class="btn ghost small" onClick={() => setLinkDraft(null)}>Cancel</button>
        <div class="spacer" />
        <button class="btn gold small" onClick={add}>Add link</button>
      </div>
    </div>
  );
}

// ─── Settings panel ─────────────────────────────────────────────────────────

function Section(props: { title: string; children: JSX.Element; open?: boolean }) {
  const [open, setOpen] = createSignal(props.open ?? true);
  return (
    <div class="ed-section">
      <button class="ed-section-h" onClick={() => setOpen(!open())}>
        <span>{props.title}</span><span class="faint">{open() ? "–" : "+"}</span>
      </button>
      <Show when={open()}>{props.children}</Show>
    </div>
  );
}

function SettingsPanel() {
  const v = <T,>(f: () => T) => {
    rev();
    return f();
  };
  const [size, setSize] = createSignal<[number, number, number]>([...level.size]);
  createEffect(() => {
    rev();
    setSize([...level.size]);
  });
  const secs = (t: number) => `${(t / TICKS).toFixed(t % TICKS === 0 ? 0 : 1)}s`;
  const vals = () => validation();
  return (
    <div class="paper ed-panel tilt-r">
      <Section title="Level">
        <label class="ed-field">
          <span class="ed-label">Name</span>
          <input class="ed-input" value={v(() => level.name)} maxLength={UGC_LIMITS.nameMax} onChange={(e) => setMeta({ name: e.currentTarget.value })} />
        </label>
        <label class="ed-field">
          <span class="ed-label">Hint <span class="faint">(optional)</span></span>
          <input class="ed-input" value={v(() => level.hint ?? "")} maxLength={200} placeholder="A gentle nudge for players" onChange={(e) => setMeta({ hint: e.currentTarget.value })} />
        </label>
        <div class="ed-grid2">
          <label class="ed-field">
            <span class="ed-label">World</span>
            <select value={v(() => level.world ?? "meadow")} onChange={(e) => setMeta({ world: e.currentTarget.value })}>
              <For each={WORLDS}>{(w) => <option value={w.id}>{w.name}</option>}</For>
            </select>
          </label>
          <label class="ed-field">
            <span class="ed-label">Time of day</span>
            <select value={v(() => level.tod ?? "golden")} onChange={(e) => setMeta({ tod: e.currentTarget.value as (typeof TODS)[number] })}>
              <For each={TODS}>{(t) => <option value={t}>{t[0]!.toUpperCase() + t.slice(1)}</option>}</For>
            </select>
          </label>
        </div>
      </Section>
      <Section title="Lemmings & time">
        <div class="ed-rows">
          <div class="row"><span class="ed-label">Lemmings</span><div class="spacer" /><Stepper value={v(() => level.lemmings)} min={1} max={UGC_LIMITS.maxLemmings} onChange={(n) => setMeta({ lemmings: n, saveQuota: Math.min(level.saveQuota, n) })} /></div>
          <div class="row"><span class="ed-label">Save quota</span><div class="spacer" /><Stepper value={v(() => level.saveQuota)} min={1} max={v(() => level.lemmings)} onChange={(n) => setMeta({ saveQuota: n })} /></div>
          <div class="row"><span class="ed-label">Release every</span><div class="spacer" /><Stepper value={v(() => level.releaseInterval)} min={6} max={600} step={6} fmt={secs} width="56px" onChange={(n) => setMeta({ releaseInterval: n })} /></div>
          <div class="row"><span class="ed-label">Time limit</span><div class="spacer" /><Stepper value={v(() => level.timeLimit)} min={15 * TICKS} max={15 * 60 * TICKS} step={15 * TICKS} fmt={fmtTime} width="56px" onChange={(n) => setMeta({ timeLimit: n })} /></div>
          <div class="row"><span class="ed-label">Par time</span><div class="spacer" /><Stepper value={v(() => level.parTime)} min={5 * TICKS} max={15 * 60 * TICKS} step={5 * TICKS} fmt={fmtTime} width="56px" onChange={(n) => setMeta({ parTime: n })} /></div>
        </div>
      </Section>
      <Section title="Skills">
        <div class="ed-skills">
          <For each={SKILLS as readonly Skill[]}>
            {(s) => {
              const n = () => v(() => level.skills[s] ?? 0);
              return (
                <div class={`ed-skill ${n() > 0 ? "on" : ""}`} title={SKILL_NAMES[s]}>
                  <span class="ed-skill-ic">{SKILL_ICONS[s]!()}</span>
                  <span class="ed-skill-name">{SKILL_NAMES[s]}</span>
                  <Stepper value={n()} min={0} max={99} width="34px" onChange={(k) => setSkill(s, k)} />
                </div>
              );
            }}
          </For>
        </div>
      </Section>
      <Section title="Size" open={false}>
        <div class="row" style={{ gap: "6px", "flex-wrap": "wrap" }}>
          <For each={[0, 1, 2] as const}>
            {(a) => (
              <label class="ed-dim">
                <span class="ed-label">{"XYZ"[a]}</span>
                <input type="number" class="ed-input" min={4} max={[UGC_LIMITS.maxX, UGC_LIMITS.maxY, UGC_LIMITS.maxZ][a]} value={size()[a]}
                  onChange={(e) => { const s = [...size()] as [number, number, number]; s[a] = Number(e.currentTarget.value) || 4; setSize(s); }} />
              </label>
            )}
          </For>
          <button class="btn sky small" disabled={v(() => size().every((n, i) => n === level.size[i]))} onClick={() => resizeLevel(...size())}>Resize</button>
        </div>
        <div class="small muted" style={{ margin: "6px 0" }}>Resizing keeps everything; it grows or trims from the far corner. Nudge content:</div>
        <div class="row ed-nudge">
          <button class="tab" onClick={() => shiftLevel(-1, 0, 0)}>−X</button>
          <button class="tab" onClick={() => shiftLevel(1, 0, 0)}>+X</button>
          <button class="tab" onClick={() => shiftLevel(0, -1, 0)}>Down</button>
          <button class="tab" onClick={() => shiftLevel(0, 1, 0)}>Up</button>
          <button class="tab" onClick={() => shiftLevel(0, 0, -1)}>−Z</button>
          <button class="tab" onClick={() => shiftLevel(0, 0, 1)}>+Z</button>
        </div>
      </Section>
      <Section title="Checks">
        <div class="ed-checks">
          <For each={vals().errors}>{(e) => <div class="ed-check err">✗ {e}</div>}</For>
          <For each={vals().warnings}>{(w) => <div class="ed-check warn">! {w}</div>}</For>
          <Show when={!vals().errors.length && !vals().warnings.length}><div class="ed-check ok">✓ Looks good. Playtest it!</div></Show>
          <Show when={!vals().errors.length}>
            <div class={`ed-check ${canPublish() ? "ok" : "todo"}`}>
              {canPublish() ? `✓ Cleared this version (saved ${lastPass()!.saved}). Ready to publish.` : "○ Clear a playtest of this exact version to publish."}
            </div>
          </Show>
        </div>
      </Section>
    </div>
  );
}

// ─── Drafts & publish modals ────────────────────────────────────────────────

function DraftsModal(props: { onClose: () => void; onChanged: () => void }) {
  const [list, setList] = createSignal(listDrafts());
  const [name, setName] = createSignal(draftName() ?? level.name);
  let file!: HTMLInputElement;
  const refresh = () => setList(listDrafts());
  const save = () => {
    const n = name().trim();
    if (!n) return;
    if (saveDraft(n)) {
      setDraftName(n);
      toast(`Saved draft "${n}"`, "info", 1600);
      refresh();
    } else toast("Couldn't save (browser storage unavailable)", "info");
  };
  const load = (n: string) => {
    const l = loadDraft(n);
    if (!l) return void toast("That draft seems damaged", "info");
    replaceLevel(l, n);
    props.onChanged();
    props.onClose();
    toast(`Loaded "${n}"`, "info", 1500);
  };
  const fresh = () => {
    replaceLevel(templateLevel(), null);
    props.onChanged();
    props.onClose();
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      const l = await importFile(f);
      replaceLevel(l, null);
      props.onChanged();
      props.onClose();
      toast(`Imported "${l.name}"`, "info", 1600);
    } catch (e) {
      toast(e instanceof Error ? e.message : "Import failed", "info");
    }
  };
  return (
    <Modal onClose={props.onClose}>
      <h2>Drafts</h2>
      <p class="muted small">Drafts live in this browser. Your work also autosaves as you go. Undo works across loads.</p>
      <div class="row" style={{ margin: "12px 0" }}>
        <input class="ed-input" style={{ flex: 1 }} value={name()} onInput={(e) => setName(e.currentTarget.value)} placeholder="Draft name" onKeyDown={(e) => e.key === "Enter" && save()} />
        <button class="btn mint small" onClick={save}>Save</button>
      </div>
      <div class="ed-drafts">
        <For each={list()} fallback={<div class="small faint" style={{ padding: "8px 0" }}>No drafts yet.</div>}>
          {(d) => (
            <div class="ed-draft">
              <div style={{ flex: 1, "min-width": 0 }}>
                <b>{d.name}</b>
                <div class="small faint">{d.size.join("×")} · {new Date(d.savedAt).toLocaleString()}</div>
              </div>
              <button class="btn sky small" onClick={() => load(d.name)}>Load</button>
              <button class="tab" title="Delete" onClick={() => { deleteDraft(d.name); refresh(); }}>✕</button>
            </div>
          )}
        </For>
      </div>
      <div class="row" style={{ "margin-top": "14px", "flex-wrap": "wrap" }}>
        <button class="btn ghost small" onClick={fresh}>New level</button>
        <div class="spacer" />
        <button class="btn ghost small" onClick={exportFile}>Export JSON</button>
        <button class="btn ghost small" onClick={() => file.click()}>Import JSON</button>
        <input ref={file} type="file" accept=".json,application/json" style={{ display: "none" }} onChange={(e) => { void onFile(e.currentTarget.files?.[0]); e.currentTarget.value = ""; }} />
      </div>
    </Modal>
  );
}

type PubState = { s: "idle" } | { s: "sending" } | { s: "done"; id: string; name: string } | { s: "error"; msg: string };

function PublishModal(props: { onClose: () => void; onLeave: () => void }) {
  const [st, setSt] = createSignal<PubState>({ s: "idle" });
  const publish = async () => {
    const p = lastPass();
    if (!p || !canPublish()) return;
    setSt({ s: "sending" });
    try {
      const r = await api.publishLevel({ name: level.name.trim(), level: levelToJSON(exportLevel()), replay: { inputs: encodeInputs(p.inputs), ticks: p.ticks } });
      setSt({ s: "done", id: r.level.id, name: r.level.name });
    } catch (e) {
      setSt({ s: "error", msg: e instanceof OfflineError ? "The server can't be reached right now. Your level is safe here; try again later." : e instanceof Error ? e.message : "Publishing failed." });
    }
  };
  return (
    <Modal onClose={props.onClose} tilt="r">
      <Show when={st().s !== "done"}>
        <h2>Publish “{level.name}”</h2>
        <p class="muted">Share your level with every lemming wrangler. The server replays your clearing run to make sure it's beatable.</p>
        <div class="ed-checks" style={{ margin: "12px 0" }}>
          <div class={`ed-check ${validation().errors.length ? "err" : "ok"}`}>{validation().errors.length ? `✗ ${validation().errors[0]}` : "✓ Level is valid"}</div>
          <div class={`ed-check ${canPublish() ? "ok" : "err"}`}>{canPublish() ? `✓ You cleared this version (saved ${lastPass()!.saved}/${level.saveQuota}) in ${fmtTime(lastPass()!.ticks)}` : "✗ Clear a playtest of this exact version first"}</div>
        </div>
        <Show when={st().s === "error"}>
          <div class="ed-error">{(st() as { msg: string }).msg}</div>
        </Show>
        <div class="row" style={{ "margin-top": "14px" }}>
          <button class="btn ghost" onClick={props.onClose}>Not yet</button>
          <div class="spacer" />
          <button class="btn gold" disabled={!canPublish() || st().s === "sending"} onClick={() => void publish()}>{st().s === "sending" ? "Checking your run…" : "Publish"}</button>
        </div>
      </Show>
      <Show when={st().s === "done"}>
        <div style={{ "text-align": "center" }}>
          <div class="hand" style={{ "font-size": "30px", color: "var(--accent)", transform: "rotate(-3deg)" }}>It's out in the world!</div>
          <h2 style={{ margin: "8px 0" }}>{(st() as { name: string }).name}</h2>
          <p class="muted">Published as <b>{(st() as { id: string }).id}</b>. Other players can find it under Community → New.</p>
          <div class="row" style={{ "justify-content": "center", "margin-top": "14px" }}>
            <button class="btn ghost" onClick={props.onClose}>Keep editing</button>
            <button class="btn lav" onClick={props.onLeave}>Open Community</button>
            <button class="btn mint" onClick={() => void playUgc((st() as { id: string }).id)}>Play it</button>
          </div>
        </div>
      </Show>
    </Modal>
  );
}

// ─── Screen ─────────────────────────────────────────────────────────────────

export function Editor() {
  let surface!: HTMLDivElement;
  const [view, setView] = createSignal<EditorView | null>(null);
  const [input, setInput] = createSignal<EditorInput | null>(null);
  const [dlg, setDlg] = createSignal<null | "drafts" | "publish">(null);

  onMount(() => {
    setModal(null);
    const v = new EditorView();
    v.onLook = () => queueMicrotask(() => stage.setView(v));
    v.setViewPhase(viewPhase());
    stage.setView(v);
    setView(v);
    const inp = new EditorInput(v, surface);
    setInput(inp);
    setCamSnap(v.snap);
    if (import.meta.env.DEV) (window as unknown as { __editor: unknown }).__editor = { view: v, input: inp, store: storeDebug };
  });
  onCleanup(() => {
    input()?.dispose();
    view()?.saveCam();
  });
  createEffect(() => view()?.setLayer(layer()));
  createEffect(() => view()?.setViewPhase(viewPhase()));
  createEffect(() => {
    const p = pending();
    view()?.setMarker(p ? p.from : null);
  });

  const leave = (to: "title" | "community") => {
    view()?.saveCam();
    batch(() => {
      goTitle();
      if (to === "community") setScreen("community");
    });
  };

  const playtest = () => {
    const errs = validation().errors;
    if (errs.length) {
      toast(errs[0]!, "info", 3500);
      return;
    }
    const lv = exportLevel();
    const hash = contentHash();
    view()?.saveCam();
    setEditorTestDone((run) => {
      setEditorTestDone(null);
      if (run?.score.passed) {
        recordPass(run.replay.inputs, run.replay.ticks, run.stats.saved, hash);
        toast("Cleared! Your level is ready to publish ✿", "event", 3500);
      } else if (run) {
        toast(`Saved ${run.stats.saved}/${lv.saveQuota}. Not quite; tweak it or try again!`, "info", 3500);
      }
      setTimeout(() => {
        setModal(null);
        setScreen("editor");
      }, run?.score.passed ? 1500 : run ? 700 : 0);
    });
    playLevel({ ...lv, id: "editor-test" }, { editorTest: true });
  };

  const hist = (f: () => boolean) => {
    if (f()) input()?.afterHistory();
  };

  return (
    <div class="editor">
      <div class="ed-surface" ref={surface} />

      <div class="ed-top">
        <button class="icon-btn" onClick={() => leave("title")} aria-label="Back to title" title="Back to title">{Icon.back()}</button>
        <div class="paper ed-titlecard">
          <div class="hand ed-kicker">Level editor{draftName() ? ` · ${draftName()}` : ""}</div>
          <div class="ed-name">{(rev(), level.name || "Untitled")}</div>
        </div>
        <button class="icon-btn" disabled={!undoLen()} onClick={() => hist(undo)} title="Undo (Ctrl+Z)" aria-label="Undo">{TI.undo()}</button>
        <button class="icon-btn" disabled={!redoLen()} onClick={() => hist(redo)} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">{TI.redo()}</button>
        <button class="btn ghost small" onClick={() => setDlg("drafts")}>Drafts & files</button>
        <div class="spacer" />
        <Show when={canPublish()} fallback={<span class="pill ed-gate">○ Playtest to unlock publishing</span>}>
          <span class="pill ed-gate ok">✓ Cleared</span>
        </Show>
        <button class="btn mint" onClick={playtest}>▶ Playtest</button>
        <button class="btn gold" disabled={!canPublish()} onClick={() => setDlg("publish")} title={canPublish() ? "Publish to Community" : "Clear a playtest of this version first"}>Publish</button>
      </div>

      <div class="ed-left">
        <div class="paper ed-toolbar tilt-l">
          <For each={TOOLS}>
            {(t) => (
              <button class={`ed-tool ${tool() === t.id ? "on" : ""}`} style={{ "--tc": TOOL_COLORS[t.id] }} onClick={() => pickTool(t.id, input())} title={`${t.name} (${t.key})`} aria-label={t.name}>
                {TI[t.id]()}
                <kbd>{t.key}</kbd>
              </button>
            )}
          </For>
        </div>
        <ToolOptions input={input} />
      </div>

      <SettingsPanel />

      <div class="ed-bottom">
        <div class="paper ed-status tilt-l">
          <span class="ed-coord">{hover() ? `${hover()!.cell.join(", ")}` : "—"}</span>
          <span class="muted small ed-what">{hover()?.what ?? "Hover the level"}</span>
          <span class="ed-sep" />
          <span class="ed-label">Build height</span>
          <Stepper value={layer()} min={0} max={(rev(), level.size[1] - 1)} width="34px" onChange={(n) => { setLayer(n); input()?.refreshHover(); }} />
          <span class="ed-sep" />
          <button class={`tab ${viewPhase() ? "on" : ""}`} onClick={() => setViewPhase(1 - viewPhase())} title="Peek at the other world (Tab)">World {viewPhase() ? "B" : "A"}</button>
          <span class="ed-sep" />
          <span class="ed-label">View</span>
          <Seg options={[0, 1, 2, 3].map((s) => ({ v: s, label: `${s + 1}` }))} value={camSnap()} onChange={(s) => { view()?.snapTo(s); setCamSnap(s); }} />
        </div>
        <div class="ed-help small">
          <kbd>Right-drag</kbd> orbit · <kbd>Wheel</kbd> zoom · <kbd>Middle/Shift-drag</kbd> pan · <kbd>Q</kbd>/<kbd>E</kbd> snap view · <kbd>[</kbd>/<kbd>]</kbd> height · <kbd>Tab</kbd> world
        </div>
      </div>

      <Show when={linkDraft()}><LinkDialog view={view} /></Show>
      <Show when={dlg() === "drafts"}><DraftsModal onClose={() => setDlg(null)} onChanged={() => input()?.afterHistory()} /></Show>
      <Show when={dlg() === "publish"}><PublishModal onClose={() => setDlg(null)} onLeave={() => leave("community")} /></Show>
    </div>
  );
}
