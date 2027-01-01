/**
 * Decides how sharp the picture should be. It starts out as sharp as the screen,
 * and gets less so if the graphics chip can't keep up.
 */

/** Each step down has this part of the full width and height. */
export const STEPS = [1, 0.8, 0.65, 0.5];
/** Never fewer pixels from top to bottom than this, unless that's the screen. */
export const LEAST_HEIGHT = 700;
/** How long to measure for, in milliseconds. */
export const PERIOD_MS = 1000;
/** Fewer frames a second than this is slow. */
export const SLOW_FPS = 50;
/** It has to be slow this many times in a row. Loading can be slow, too. */
const PATIENCE = 3;
/** If our own code takes more of each frame than this, pixels aren't why. */
const MOST_CODE = 0.6;
/** If a step down doesn't make frames at least this much shorter, go back. */
const WORTH_IT = 0.93;
/** Longer than this, and the page was in the background. */
const PAUSE_MS = 250;

export class Sharpness {
  #step = 0;
  #last: number | null = null;
  #frames = 0;
  #gaps = 0;
  #code = 0;
  #slow = 0;
  /** How long frames took before the last step down. */
  #before: number | null = null;
  #hasGivenUp = false;

  /**
   * Call each frame with when it was due, how long our code took, both in
   * milliseconds, and the full height of the picture in pixels. Gives the part
   * of its full size to draw it at.
   */
  next(due: number, code: number, height: number) {
    const gap = this.#last === null ? Infinity : due - this.#last;
    this.#last = due;
    if (this.#hasGivenUp) return STEPS[this.#step];
    if (gap > PAUSE_MS) this.#restart();
    else {
      this.#frames++;
      this.#gaps += gap;
      this.#code += code;
      if (this.#gaps >= PERIOD_MS) this.#judge(height);
    }
    return STEPS[this.#step];
  }

  #restart() {
    this.#frames = this.#gaps = this.#code = 0;
  }

  #judge(height: number) {
    const each = this.#gaps / this.#frames;
    const isOurCode = this.#code > MOST_CODE * this.#gaps;
    this.#restart();
    if (each <= 1000 / SLOW_FPS) {
      this.#slow = 0;
      this.#before = null;
      return;
    }
    if (++this.#slow < PATIENCE) return;
    this.#slow = 0;
    if (this.#before !== null && each > WORTH_IT * this.#before) {
      // Something else is slow, such as a laptop that saves power.
      this.#step--;
      this.#hasGivenUp = true;
      return;
    }
    const next = STEPS[this.#step + 1];
    if (isOurCode || !next || next * height < LEAST_HEIGHT) return;
    this.#before = each;
    this.#step++;
  }
}
