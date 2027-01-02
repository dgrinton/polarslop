import { assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import { parseClientMessage, USUAL_DIFFICULTY } from "../shared/protocol.ts";
import { DEFAULT_SUDDEN_DEATH } from "../shared/scoring.ts";
import { MAX_PLAYERS } from "../shared/track.ts";
import { RULE_LIMITS, USUAL_RULES } from "../shared/world.ts";
import { parseSettings, type Settings, setUp } from "./settings.ts";

Deno.test("a new room gets the host's settings, however many bots it has", () => {
  for (const bots of [0, 2, MAX_PLAYERS - 1]) {
    for (const already of [0, 3]) {
      const game = new Game({ lobby: true, pickups: false, goal: 10 });
      for (let i = 0; i < already; i++) game.addBot();
      const host = game.join()!;
      const settings: Settings = {
        bots,
        difficulty: 2,
        teams: 2,
        goal: 5,
        suddenDeath: 4,
        mirror: true,
        night: true,
        track: "speedway",
        icy: true,
        endWalls: true,
        deathMissiles: false,
        banned: ["mortar", "mine"],
        rules: { damage: 50, knockback: 200, size: 150 },
      };
      const ids = game.players.filter((p) => p.isBot).map((p) => p.id);
      for (const message of setUp(settings, ids)) {
        game.receive(host, parseClientMessage(JSON.stringify(message))!);
      }
      assertEquals(game.players.filter((p) => p.isBot).length, bots);
      assertEquals([game.teams.length, game.goal], [2, 5]);
      assertEquals([game.mirror, game.night], [true, true]);
      assertEquals([game.rounds.suddenDeath, game.difficulty], [4, 2]);
      assertEquals(game.world.rules, settings.rules);
      assertEquals([game.world.track, game.world.icy], ["speedway", true]);
      assertEquals([game.endWalls, game.banned], [true, settings.banned]);
      assertEquals(game.world.deathMissiles, false);
      const blue = game.players.filter((p) => p.team === 0).length;
      assertEquals(blue, Math.ceil((bots + 1) / 2));
    }
  }
});

Deno.test("only sensible settings are remembered", () => {
  const good = {
    bots: 3,
    difficulty: 4,
    teams: 2,
    goal: 10,
    suddenDeath: 5,
    mirror: false,
    night: true,
    track: "wharf",
    icy: true,
    endWalls: true,
    deathMissiles: false,
    banned: ["laser"],
    rules: { damage: 0, knockback: RULE_LIMITS.knockback[1], size: 100 },
  };
  assertEquals(parseSettings(JSON.stringify(good)), good);
  const bad = [
    { ...good, bots: MAX_PLAYERS },
    { ...good, bots: "3" },
    { ...good, difficulty: 0 },
    { ...good, difficulty: 5 },
    { ...good, teams: 99 },
    { ...good, goal: -1 },
    { ...good, suddenDeath: 1.5 },
    { ...good, mirror: undefined },
    { ...good, icy: 1 },
    { ...good, night: 1 },
    { ...good, endWalls: 1 },
    { ...good, deathMissiles: 1 },
    { ...good, banned: ["trebuchet"] },
    { ...good, banned: "laser" },
    { ...good, rules: { damage: 50 } },
    ...Object.entries(RULE_LIMITS).flatMap(([rule, [least, most]]) =>
      [least - 1, most + 1].map((percent) => ({
        ...good,
        rules: { ...good.rules, [rule]: percent },
      }))
    ),
    null,
  ];
  for (const b of bad) assertEquals(parseSettings(JSON.stringify(b)), null);
  // From before there was sudden death, or rules, walls or weapons to change.
  const {
    suddenDeath: _,
    rules: __,
    icy: _i,
    night: _n,
    endWalls: _e,
    deathMissiles: _d,
    banned: _b,
    difficulty: _f,
    ...old
  } = good;
  assertEquals(parseSettings(JSON.stringify(old)), {
    ...old,
    track: "wharf",
    icy: false,
    night: false,
    suddenDeath: DEFAULT_SUDDEN_DEATH,
    rules: USUAL_RULES,
    endWalls: false,
    deathMissiles: true,
    banned: [],
    difficulty: USUAL_DIFFICULTY,
  });
  // And from before cars came in sizes.
  const { size: ___, ...rules } = good.rules;
  assertEquals(parseSettings(JSON.stringify({ ...good, rules })), good);
  for (const text of [null, "", "{"]) assertEquals(parseSettings(text), null);
});
