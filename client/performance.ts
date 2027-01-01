/** A panel with the frame rate and so on, which P shows and hides. */
import { DT } from "../shared/sim.ts";
import { onPress } from "./input.ts";
import type { Prediction } from "./prediction.ts";
import { drawn, graphicsChip, resolution } from "./scene.ts";

/** How much time each set of numbers covers. */
const PERIOD_MS = 500;
/** Longer than this and the page was in the background, so it doesn't count. */
const PAUSE_MS = 1000;
const SHOWN_KEY = "polarslop.performance";

const panel = document.getElementById("performance")!;

/** Browsers can refuse to store anything: then it starts out hidden. */
try {
  panel.hidden = localStorage.getItem(SHOWN_KEY) !== "yes";
} catch {
  // Never mind.
}
onPress("KeyP", () => {
  panel.hidden = !panel.hidden;
  try {
    localStorage.setItem(SHOWN_KEY, panel.hidden ? "no" : "yes");
  } catch {
    // Never mind.
  }
});

/** Times between things that should happen regularly, in milliseconds. */
class Gaps {
  #last: number | null = null;
  #count = 0;
  #total = 0;
  #longest = 0;

  add(now: number) {
    const gap = this.#last === null ? Infinity : now - this.#last;
    this.#last = now;
    if (gap > PAUSE_MS) return;
    this.#count++;
    this.#total += gap;
    this.#longest = Math.max(this.#longest, gap);
  }

  /** What has been added since the last call. */
  take() {
    const perSecond = this.#total > 0 ? this.#count * 1000 / this.#total : 0;
    const longest = this.#longest;
    this.#count = this.#total = this.#longest = 0;
    return { perSecond: Math.round(perSecond), longest: Math.round(longest) };
  }
}

const frames = new Gaps();
const updates = new Gaps();
let working = 0;
let worked = 0;
let shownAt = 0;

/** Call for each snapshot from the server. */
export const countUpdate = () => updates.add(performance.now());

/**
 * Call at the end of each frame, with when it was due and when we began on it.
 */
export function countFrame(
  due: number,
  began: number,
  game: Prediction | null,
) {
  frames.add(due);
  const now = performance.now();
  working += now - began;
  worked++;
  if (now - shownAt < PERIOD_MS) return;
  shownAt = now;
  const frame = frames.take();
  const update = updates.take();
  const each = working / worked;
  working = worked = 0;
  if (panel.hidden) return;

  const { calls, triangles } = drawn();
  const lines = [
    `${frame.perSecond} fps · slowest ${frame.longest} ms`,
    `${each.toFixed(1)} ms of code per frame`,
    `${calls} draw calls · ${Math.round(triangles / 1000)}k triangles`,
    graphicsChip,
    resolution(),
  ];
  // The demo has no server.
  if (game?.me) {
    const delay = Math.round(game.pending.length * DT * 1000);
    lines.push(
      `${delay} ms delay`,
      `${update.perSecond} updates/s · longest gap ${update.longest} ms`,
    );
  }
  panel.textContent = lines.join("\n");
}
