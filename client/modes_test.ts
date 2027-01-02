import { assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import { parseClientMessage } from "../shared/protocol.ts";
import { messagesFor, type Mode, modeOf, MODES } from "./modes.ts";

const modeIn = ({ world, banned, rounds }: Game) =>
  modeOf({
    banned,
    deathMissiles: world.deathMissiles,
    suddenDeath: rounds.suddenDeath,
    rules: world.rules,
    cars: world.racers.length,
  });

Deno.test("each mode sets the options that it's known by", () => {
  const game = new Game({ lobby: true });
  const host = game.join()!;
  const choose = (mode: Mode) => {
    const bots = game.players.filter((p) => p.isBot).map((p) => p.id);
    for (const message of messagesFor(mode, bots)) {
      game.receive(host, parseClientMessage(JSON.stringify(message))!);
    }
  };
  for (const mode of [...MODES, ...MODES]) {
    game.addBot();
    // Whatever was changed before.
    game.receive(host, { type: "rule", rule: "size", percent: 150 });
    game.receive(host, { type: "allow", weapon: "laser", on: false });
    assertEquals(modeIn(game), null);
    choose(mode);
    assertEquals(modeIn(game), mode);
    assertEquals(game.players.some((p) => p.isBot), mode !== "timeTrial");
  }
});
