import { For, Show, type JSX } from "solid-js";
import { Icon } from "./icons";
import { hideUi, stamp, tip, toasts } from "../app/controller";

export function fmtTime(ticks: number): string {
  const s = Math.max(0, Math.ceil(ticks / 60));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function Stars(props: { n: number; of?: number }) {
  return (
    <div class="stars">
      <For each={Array.from({ length: props.of ?? 3 })}>{(_, i) => Icon.star(i() < props.n)}</For>
    </div>
  );
}

export function Modal(props: { children: JSX.Element; wide?: boolean; onClose?: () => void; tilt?: "l" | "r" }) {
  return (
    <div class="overlay" onClick={(e) => e.target === e.currentTarget && props.onClose?.()}>
      <div class={`paper modal ${props.wide ? "wide" : ""} ${props.tilt ? "tilt-" + props.tilt : "tilt-l"}`} role="dialog">
        <Show when={props.onClose}>
          <button class="icon-btn" style={{ position: "absolute", top: "12px", right: "12px", width: "38px", height: "38px" }} onClick={() => props.onClose?.()} aria-label="Close">
            {Icon.close()}
          </button>
        </Show>
        {props.children}
      </div>
    </div>
  );
}

export function Toasts() {
  return (
    <div class="toast-area">
      <For each={toasts()}>
        {(t) =>
          t.kind === "ach" ? (
            <div class="paper toast ach-toast tilt-r">
              <div class="medal">★</div>
              <div style={{ "text-align": "left" }}>
                <div class="hand" style={{ "font-size": "18px", color: "var(--accent)" }}>Achievement unlocked</div>
                <b style={{ "font-family": "var(--serif)", "font-size": "18px" }}>{t.text}</b>
                <div class="small muted">{t.sub}</div>
              </div>
            </div>
          ) : (
            <div class={`paper toast ${t.kind} ${t.kind === "event" ? "tilt-r" : "tilt-l"}`}>{t.text}</div>
          )
        }
      </For>
    </div>
  );
}

export function StampLayer() {
  return (
    <Show when={stamp()} keyed>
      {(s) => <div class="stamp">{s.text}</div>}
    </Show>
  );
}

export function Tip() {
  return (
    <Show when={tip() && !hideUi()}>
      <div class="lemming-tip" style={{ left: `${tip()!.x}px`, top: `${tip()!.y}px` }}>{tip()!.text}</div>
    </Show>
  );
}
