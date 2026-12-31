import { assert, assertEquals } from "@std/assert";
import { Demo } from "../client/demo.ts";
import { LAP_LENGTH } from "../shared/track.ts";
import { BLIND_TICKS } from "../shared/weapons.ts";
import { Game } from "./game.ts";

/** The same every time, unlike Math.random. */
function dice(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

/** Until the game gets to a phase, or for up to this many minutes. */
function playUntil(game: Game, phase: string, minutes: number) {
  for (let i = 0; i < minutes * 3600 && game.round.phase !== phase; i++) {
    game.tick();
  }
  assertEquals(game.round.phase, phase);
}

Deno.test("bots play whole games by themselves, if told to", () => {
  const game = new Game({ botsOnly: true, goal: 1, random: dice(7) });
  for (let i = 0; i < 4; i++) game.addBot();
  playUntil(game, "playing", 1);
  playUntil(game, "finished", 30);
  assert(game.players.some((p) => p.points > 0));
  game.play();
  assertEquals(game.round.phase, "playing");
  assert(game.players.every((p) => p.points === 0));
});

Deno.test("otherwise, bots wait for someone to play with", () => {
  const game = new Game({ random: dice(7) });
  for (let i = 0; i < 4; i++) game.addBot();
  for (let i = 0; i < 60; i++) game.tick();
  assertEquals(game.round.phase, "waiting");
});

Deno.test("one bot can lap the track alone, for watching", () => {
  const demo = new Demo(true);
  for (let i = 0; i < 60 * 60; i++) {
    const { round, pickups } = demo.tick();
    assertEquals([round.phase, pickups.length], ["waiting", 0]);
  }
  assertEquals(demo.view.racers.length, 1);
  assert(demo.view.racers[0].distance > LAP_LENGTH);
});

Deno.test("flashbangs also blind those who watch the bots", () => {
  const demo = new Demo();
  assertEquals(demo.view.blind, 0);
  let blind = 0;
  for (let i = 0; i < 60 * 60 * 10 && blind === 0; i++) {
    demo.tick();
    blind = demo.view.blind;
  }
  assert(blind > BLIND_TICKS - 5, `${blind}`);
});
