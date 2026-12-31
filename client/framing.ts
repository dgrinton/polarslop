/** Moves the camera smoothly. Where it should be is up to shared/view.ts. */
import type { Point } from "../shared/view.ts";

const AXES = ["x", "y", "z"] as const;

/**
 * Hides sudden changes to where the camera should be: it starts out where it
 * was, and gently glides over.
 */
export class Glide {
  /** Shown minus wanted position, on its way to zero, and how fast it moves. */
  offset: Point = { x: 0, y: 0, z: 0 };
  #speed: Point = { x: 0, y: 0, z: 0 };

  /** quickness: the higher, the sooner it gets there. */
  constructor(readonly quickness: number) {}

  /** The wanted position is about to jump, from one place to another. */
  jump(from: Point, to: Point) {
    for (const k of AXES) this.offset[k] += from[k] - to[k];
  }

  /** Go straight to the wanted position. */
  cut() {
    for (const k of AXES) this.offset[k] = this.#speed[k] = 0;
  }

  /** Like a spring that doesn't swing back, so it also sets off gently. */
  update(dt: number) {
    const keep = Math.exp(-this.quickness * dt);
    for (const k of AXES) {
      const pull = this.#speed[k] + this.quickness * this.offset[k];
      this.offset[k] = (this.offset[k] + pull * dt) * keep;
      this.#speed[k] = (this.#speed[k] - this.quickness * pull * dt) * keep;
    }
  }
}
