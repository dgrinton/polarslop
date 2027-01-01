/**
 * A game between bots, or one bot driving alone, to watch and fire missiles at.
 * It runs right here, without the server.
 */
import { Game } from "../server/game.ts";
import { createWatcher } from "../shared/missiles.ts";
import { DEFAULT_GOAL, DEFAULT_SUDDEN_DEATH } from "../shared/scoring.ts";
import { IDLE, type Input } from "../shared/sim.ts";
import { MAX_PLAYERS } from "../shared/track.ts";
import { Prediction } from "./prediction.ts";

/** How long to show who won the game, before the next one. */
const FINISHED_TICKS = 8 * 60;
/** Doesn't match any car, as we aren't driving. */
export const NOBODY = -1;

export class Demo {
  readonly view = new Prediction(NOBODY);
  readonly #game: Game;
  #finishedTicks = 0;

  constructor(readonly isSolo = false) {
    this.#game = isSolo
      // There are never enough players for a round, so it just drives.
      ? new Game({ minPlayers: Infinity, pickups: false })
      : new Game({
        botsOnly: true,
        goal: DEFAULT_GOAL,
        suddenDeath: DEFAULT_SUDDEN_DEATH,
      });
    this.#game.world.watcher = createWatcher(NOBODY);
    const bots = isSolo ? 1 : MAX_PLAYERS;
    for (let i = 0; i < bots; i++) this.#game.addBot();
  }

  /** Given what whoever is watching aims at. */
  tick(input: Input = IDLE) {
    this.#game.world.watcher!.input = input;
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
