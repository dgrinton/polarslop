/**
 * A game between bots, or one bot driving alone, to watch and fire missiles at.
 * It runs right here, without the server, but with the settings of our room.
 */
import { Game } from "../server/game.ts";
import { createWatcher } from "../shared/missiles.ts";
import { IDLE, type Input } from "../shared/sim.ts";
import { MAX_PLAYERS } from "../shared/track.ts";
import { Prediction } from "./prediction.ts";
import { type Settings, setUp } from "./settings.ts";

/** How long to show who won the game, before the next one. */
const FINISHED_TICKS = 8 * 60;
/** Doesn't match any car, as we aren't driving. */
export const NOBODY = -1;

export class Demo {
  readonly view = new Prediction(NOBODY);
  readonly #game: Game;
  #finishedTicks = 0;

  /** With one bot, it drives alone. Without any, all places are for bots. */
  constructor(settings: Settings) {
    const game = this.#game = new Game({
      lobby: true,
      botsOnly: true,
      // There are never enough players for a round, so it just drives.
      ...(settings.bots === 1 && { minPlayers: Infinity, pickups: false }),
    });
    // Only a host can change the settings, so there's one until that's done.
    const host = game.join()!;
    for (const message of setUp(settings, [])) game.receive(host, message);
    game.leave(host);
    const bots = settings.bots || MAX_PLAYERS;
    while (game.players.length < bots) game.addBot();
    game.world.watcher = createWatcher(NOBODY);
    game.play();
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
