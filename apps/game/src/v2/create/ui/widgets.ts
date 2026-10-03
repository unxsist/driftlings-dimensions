import { discButton, disc, kitIcon, type FeltColor, type KitIcon } from "../../ui/kit";
import { t } from "../../i18n";

/**
 * Small felt-and-wood controls for the editor's panels: everything at least 44 px to touch,
 * labelled in plain words. Each returns its element; changes come back through callbacks.
 */
type Kids = (Node | string | null | undefined | false)[];

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: Kids): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") e.className = v;
    else if (k === "html") e.innerHTML = v;
    else e.setAttribute(k, v);
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

const fromHtml = (html: string) => {
  const t = document.createElement("template");
  t.innerHTML = html.trim();
  return t.content.firstElementChild as HTMLElement;
};

/** A heading and its controls. */
export function section(title: string, ...kids: Kids): HTMLElement {
  return el("section", { class: "ce-sec" }, title ? el("h3", {}, title) : null, ...kids);
}

/** A line of help text. */
export const note = (text: string, cls = "") => el("p", { class: `ce-note ${cls}`, html: text });

/** A felt pill button. */
export function pill(label: string, onClick: () => void, o: { color?: FeltColor; icon?: string; title?: string; cls?: string; disabled?: boolean } = {}): HTMLButtonElement {
  const b = el("button", { class: `ce-pill sp-pill ${o.color ?? "cream"} ${o.cls ?? ""}`, type: "button", ...(o.title ? { title: o.title } : {}) });
  b.innerHTML = `${o.icon ?? ""}<span>${label}</span>`;
  b.disabled = !!o.disabled;
  b.onclick = (e) => {
    e.stopPropagation();
    onClick();
  };
  return b;
}

/** A round felt button with a kit icon. */
export function disk(icon: KitIcon, title: string, onClick: () => void, color: FeltColor = "cream", cls = ""): HTMLButtonElement {
  const b = fromHtml(discButton({ cls: `ce-kd ${cls}`, color, icon, title })) as HTMLButtonElement;
  b.type = "button";
  b.onclick = (e) => {
    e.stopPropagation();
    onClick();
  };
  return b;
}

/** − value + : whole steps (or halves), with a word for what it counts. */
export function stepper(o: { label: string; value: number; min: number; max: number; step?: number; format?: (v: number) => string; onChange(v: number): void; sub?: string }): HTMLElement {
  const step = o.step ?? 1;
  const fmt = o.format ?? ((v: number) => String(v));
  const val = el("b", { class: "v" }, fmt(o.value));
  let v = o.value;
  const set = (nv: number) => {
    nv = Math.round(Math.max(o.min, Math.min(o.max, nv)) / step) * step;
    nv = Math.round(nv * 100) / 100;
    if (nv === v) return;
    v = nv;
    val.textContent = fmt(v);
    o.onChange(v);
  };
  const minus = disk("minus", t("create.less", { label: o.label }), () => set(v - step), "stone", "sm");
  const plus = disk("plus", t("create.more", { label: o.label }), () => set(v + step), "stone", "sm");
  // Hold to keep counting.
  for (const [b, d] of [[minus, -1], [plus, 1]] as const) {
    let timer = 0;
    const stop = () => clearInterval(timer);
    b.addEventListener("pointerdown", () => {
      stop();
      const t0 = performance.now();
      timer = window.setInterval(() => performance.now() - t0 > 450 && set(v + d * step), 90);
    });
    b.addEventListener("pointerup", stop);
    b.addEventListener("pointerleave", stop);
  }
  return el("div", { class: "ce-row ce-stepper" }, el("label", {}, o.label, o.sub ? el("small", {}, o.sub) : null), el("div", { class: "ctl" }, minus, val, plus));
}

/** A felt slider with a wooden knob: live while dragging (`onInput`), settled when let go (`onChange`). */
export function slider(o: { label: string; value: number; min: number; max: number; step?: number; format?: (v: number) => string; onInput?(v: number): void; onChange(v: number): void; ends?: [string, string] }): HTMLElement {
  const fmt = o.format ?? ((v: number) => String(v));
  const input = el("input", { type: "range", min: String(o.min), max: String(o.max), step: String(o.step ?? 0.01), value: String(o.value), "aria-label": o.label });
  const val = el("b", { class: "v" }, fmt(o.value));
  const paint = () => input.style.setProperty("--f", String((Number(input.value) - o.min) / (o.max - o.min || 1)));
  paint();
  input.oninput = () => {
    paint();
    val.textContent = fmt(Number(input.value));
    o.onInput?.(Number(input.value));
  };
  input.onchange = () => o.onChange(Number(input.value));
  return el(
    "div",
    { class: "ce-row ce-slider" },
    el("label", {}, o.label, val),
    input,
    o.ends ? el("div", { class: "ends" }, el("span", {}, o.ends[0]), el("span", {}, o.ends[1])) : null,
  );
}

/** A row of felt chips; one is picked. */
export function chips<T extends string>(o: { options: { id: T; label: string; icon?: string; color?: FeltColor; title?: string; disabled?: boolean }[]; value: T | null; onPick(id: T): void; cls?: string }): HTMLElement {
  const box = el("div", { class: `ce-chips ${o.cls ?? ""}`, role: "radiogroup" });
  for (const opt of o.options) {
    const on = opt.id === o.value;
    const b = el("button", { class: `ce-chip sp-pill ${on ? (opt.color ?? "moss") : "cream"} ${on ? "on" : ""}`, type: "button", role: "radio", "aria-checked": String(on), ...(opt.title ? { title: opt.title } : {}) });
    b.innerHTML = `${opt.icon ?? ""}<span>${opt.label}</span>`;
    b.disabled = !!opt.disabled;
    b.onclick = (e) => {
      e.stopPropagation();
      o.onPick(opt.id);
    };
    box.append(b);
  }
  return box;
}

/** A felt on/off switch with a line saying what it means. */
export function toggle(o: { label: string; sub?: string; on: boolean; onChange(on: boolean): void; disabled?: boolean }): HTMLElement {
  const b = el("button", { class: `ce-toggle ${o.on ? "on" : ""}`, type: "button", role: "switch", "aria-checked": String(o.on), "aria-label": o.label });
  b.innerHTML = `<i class="knob" style="background-image:${disc(o.on ? "moss" : "stone")}"></i>`;
  b.disabled = !!o.disabled;
  const row = el("div", { class: "ce-row ce-switch" }, el("label", {}, o.label, o.sub ? el("small", {}, o.sub) : null), b);
  row.onclick = (e) => {
    e.stopPropagation();
    if (!b.disabled) o.onChange(!o.on);
  };
  return row;
}

/** A text field (or a few lines): changes are kept when you leave it or press Enter. */
export function field(o: { label: string; value: string; max: number; lines?: number; placeholder?: string; onChange(v: string): void; check?(v: string): string | null }): HTMLElement {
  const input = o.lines ? el("textarea", { rows: String(o.lines), maxlength: String(o.max), placeholder: o.placeholder ?? "" }) : el("input", { type: "text", maxlength: String(o.max), placeholder: o.placeholder ?? "" });
  input.value = o.value;
  const err = el("small", { class: "err" });
  const commit = () => {
    const v = input.value;
    const problem = o.check?.(v) ?? null;
    err.textContent = problem ?? "";
    if (!problem && v !== o.value) o.onChange(v);
  };
  input.addEventListener("change", commit);
  input.addEventListener("keydown", (ev) => {
    const e = ev as KeyboardEvent;
    // Typing never reaches the game's keys (WASD pans the camera, digits pick tools…).
    e.stopPropagation();
    if (e.key === "Enter" && !o.lines) input.blur();
    if (e.key === "Escape") {
      input.value = o.value;
      input.blur();
    }
  });
  input.addEventListener("keyup", (e) => e.stopPropagation());
  return el("div", { class: "ce-row ce-field" }, el("label", {}, o.label), input, err);
}

/** A select from a list (points, light points…). */
export function choose(o: { label: string; value: string; options: { id: string; label: string }[]; onChange(v: string): void; sub?: string }): HTMLElement {
  const s = el("select", { "aria-label": o.label });
  for (const opt of o.options) {
    const e = el("option", { value: opt.id }, opt.label);
    if (opt.id === o.value) e.selected = true;
    s.append(e);
  }
  s.onchange = () => o.onChange(s.value);
  s.addEventListener("keydown", (e) => e.stopPropagation());
  return el("div", { class: "ce-row ce-choose" }, el("label", {}, o.label, o.sub ? el("small", {}, o.sub) : null), s);
}

/** A kit icon as an element (for buttons that want one). */
export const icon = (name: KitIcon) => kitIcon(name, "ce-ic");
