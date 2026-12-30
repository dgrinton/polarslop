/** A game between bots, to watch. It runs right here, without the server. */
import { Game } from "../server/game.ts";
import { DEFAULT_GOAL } from "../shared/scoring.ts";
import { MAX_PLAYERS } from "../shared/track.ts";
import { Prediction } from "./prediction.ts";

/** How long to show who won the game, before the next one. */
const FINISHED_TICKS = 8 * 60;
/** Doesn't match any car, as we aren't driving. */
const NOBODY = -1;

export class Demo {
  readonly view = new Prediction(NOBODY);
  readonly #game = new Game({ botsOnly: true, goal: DEFAULT_GOAL });
  #finishedTicks = 0;

  constructor() {
    for (let i = 0; i < MAX_PLAYERS; i++) this.#game.addBot();
  }

  tick() {
    return this.view.watch(() => {
      const isFinished = this.#game.round.phase === "finished";
      this.#finishedTicks = isFinished ? this.#finishedTicks + 1 : 0;
      if (this.#finishedTicks > FINISHED_TICKS) this.#game.play();
      this.#game.tick();
      // They're all the same but for the acknowledgements.
      const [[, snapshot]] = this.#game.snapshots();
      return snapshot;
    });
  }
}
