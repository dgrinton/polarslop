import { assert } from "@std/assert";
import { DIFFICULTIES, type Difficulty } from "../shared/protocol.ts";
import {
  isOverRoad,
  LAP_LENGTH,
  STARTS,
  TRACK_NAMES,
  type TrackName,
  useTrack,
} from "../shared/track.ts";
import { isAirborne } from "../shared/sim.ts";
import { isAlive } from "../shared/world.ts";
import { Game } from "./game.ts";

/** The same every time, unlike Math.random. */
function dice(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** How far a bot gets in this many seconds, on its own. */
function drive(track: TrackName, difficulty: Difficulty, seconds: number) {
  const game = new Game({
    ...{ minPlayers: Infinity, pickups: false, botsOnly: true },
    random: dice(7),
  });
  game.world.track = track;
  game.difficulty = difficulty;
  const bot = game.addBot()!;
  for (let i = 0; i < seconds * 60; i++) {
    game.tick();
    assert(isAlive(bot), `${track}, level ${difficulty}: out at ${i}`);
  }
  return bot.distance;
}

for (const track of TRACK_NAMES) {
  Deno.test(`better bots are faster, and all get round the ${track}`, () => {
    const seconds = 30;
    const [first, second, third, fourth] = DIFFICULTIES.map((level) =>
      drive(track, level, seconds)
    );
    assert(first < second && second < third, `${[first, second, third]}`);
    assert(fourth > third * 0.97, `${[third, fourth]}`);
    useTrack(track);
    assert(drive(track, 1, 150) > LAP_LENGTH);
  });
}

for (const difficulty of [3, 4] as const) {
  Deno.test(`from the grid on the mountain, level ${difficulty} stays on`, () => {
    useTrack("mountain");
    for (const [i, start] of STARTS.entries()) {
      if (i % 3) continue;
      const game = new Game({
        ...{ pickups: false, botsOnly: true, random: dice(i + 7) },
      });
      game.world.track = "mountain";
      game.difficulty = difficulty;
      const bots = Array.from({ length: 8 }, () => game.addBot()!);
      game.tick();
      game.start = start;
      game.play();
      while (game.round.phase !== "playing" || game.world.locked > 0) {
        game.tick();
      }
      for (let t = 0; t < 5 * 60; t++) {
        game.tick();
        for (const { car, ...bot } of bots) {
          if (!isAlive({ ...bot, car })) continue;
          const isOn = isOverRoad(car.x, car.z) || isAirborne(car);
          assert(isOn, `from ${start}, off after ${t} ticks`);
        }
      }
    }
  });
}
