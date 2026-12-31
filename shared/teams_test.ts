import { assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import { areFriends } from "./world.ts";

Deno.test("only cars on the same team are friends, and none without teams", () => {
  const game = new Game({ minPlayers: Infinity, pickups: false });
  const [a, b, c] = [1, 2, 3].map(() => game.join()!);
  assertEquals([areFriends(a, b), areFriends(a, c)], [false, false]);
  [a.team, b.team, c.team] = [0, 1, 0];
  assertEquals([areFriends(a, b), areFriends(a, c)], [false, true]);
});
