import type { FeltColor } from "../../ui/kit";
import type { Hit, Show } from "../overlay";

export type ToolId = "paths" | "shape" | "links" | "ways" | "land" | "light" | "dress" | "sky" | "rules" | "checklist";

/** A pointer, as the tools see it. */
export interface Ptr {
  x: number;
  y: number;
  touch: boolean;
  shift: boolean;
  button: number;
}

/** A line in a context menu (long-press on touch, right-click with a mouse). */
export interface MenuItem {
  label: string;
  icon?: string;
  danger?: boolean;
  run(): void;
}

/**
 * One of the editor's tools. The editor routes the pointer to it: `grab` a handle to drag it
 * (`drag` … `release`), or `tap`; a drag that grabs nothing turns the camera instead. `hover`
 * says what's under a resting pointer (to highlight it). `panel` fills the context panel.
 */
export interface Tool {
  readonly id: ToolId;
  readonly name: string;
  /** The tool's picture (sewn felt, create/icons.ts). */
  readonly art: string;
  readonly felt: FeltColor;
  /** What the overlay shows for this tool. */
  readonly show: Partial<Show>;
  /** One line on how to use it (it may change with what's going on). */
  help(): string;
  enter?(): void;
  leave?(): void;
  panel(box: HTMLElement): void;
  hover?(p: Ptr): Hit | null;
  grab?(p: Ptr): boolean;
  drag?(p: Ptr): void;
  release?(p: Ptr): void;
  tap?(p: Ptr): void;
  /** Esc: drop what's in progress (true if there was something). */
  cancel?(): boolean;
  /** Enter: finish what's in progress. */
  finish?(): boolean;
  /** Delete: remove the selection (true if it did). */
  remove?(): boolean;
  menu?(p: Ptr): MenuItem[] | null;
}
