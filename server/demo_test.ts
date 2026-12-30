import { assert, assertEquals } from "@std/assert";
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
