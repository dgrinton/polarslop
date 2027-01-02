/**
 * Keeps what the server sent until the next frame, when only the newest counts.
 * Working through every snapshot would take a slow computer longer than it takes
 * for more to arrive, as each has our inputs replayed on top of it. Then it would
 * get further and further behind.
 */
import type { Snapshot } from "../shared/protocol.ts";

/** Nothing is drawn in a hidden tab, so a lot can happen until the next frame. */
export const MAX_EFFECTS = 100;

export class Inbox {
  #waiting: Snapshot | null = null;

  add(snapshot: Snapshot) {
    // All else is in the newest one, but each effect is only ever sent once.
    // Those from another track would show up in the wrong place.
    const last = this.#waiting;
    const { track, icy } = snapshot.world;
    const isSame = last?.world.track === track && last.world.icy === icy;
    const missed = isSame ? last.effects : [];
    const effects = [...missed, ...snapshot.effects].slice(-MAX_EFFECTS);
    this.#waiting = { ...snapshot, effects };
  }

  /** What's new since last time, if anything. */
  take() {
    const snapshot = this.#waiting;
    this.#waiting = null;
    return snapshot;
  }

  clear() {
    this.#waiting = null;
  }
}
