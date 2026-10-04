import type { Field } from "./field";

/**
 * When a moment comes round (the sky whale surfacing, a flock crossing, a rabbit popping out of its
 * burrow): the first after `first` seconds, then a `gap` after each one ends, every wait drawn from
 * the island's own seeded numbers (`Field.rnd`), so an island keeps its rhythm from one visit to
 * the next. It runs on the critters' frame time, never the simulation's.
 */
export class Rhythm {
  private left: number;

  constructor(private f: Field, first: [number, number], private gap: [number, number]) {
    this.left = first[0] + f.rnd() * (first[1] - first[0]);
  }

  /** Count the wait down: true once it's time. */
  due(dt: number): boolean {
    this.left -= dt;
    return this.left <= 0;
  }

  /** The moment is over: start the wait for the next. */
  again() {
    this.left = this.gap[0] + this.f.rnd() * (this.gap[1] - this.gap[0]);
  }

  /** Not yet after all (no room for it now): look again in `s` seconds. */
  later(s: number) {
    this.left = s;
  }
}
