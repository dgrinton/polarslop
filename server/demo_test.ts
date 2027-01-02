import { assert, assertEquals } from "@std/assert";
import { Demo, NOBODY } from "../client/demo.ts";
import { type Settings, settingsOf } from "../client/settings.ts";
import { COOLDOWN, LAUNCH_DELAY, LOCK_TICKS } from "../shared/missiles.ts";
import { IDLE } from "../shared/sim.ts";
import { LAP_LENGTH, MAX_PLAYERS } from "../shared/track.ts";
import { BLIND_TICKS } from "../shared/weapons.ts";
import { leaderOf, USUAL_RULES } from "../shared/world.ts";
import { Game } from "./game.ts";

/** The same every time, unlike Math.random. */
function dice(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

const SETTINGS: Settings = {
  bots: 0,
  difficulty: 3,
  teams: 0,
  goal: 10,
  suddenDeath: 20,
  mirror: false,
  night: false,
  track: "wharf",
  icy: false,
  endWalls: false,
  deathMissiles: true,
  banned: [],
  rules: USUAL_RULES,
};
const SOLO = { ...SETTINGS, bots: 1 };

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
  const demo = new Demo(SOLO);
  for (let i = 0; i < 60 * 60; i++) {
    const { round, pickups } = demo.tick();
    assertEquals([round.phase, pickups.length], ["waiting", 0]);
  }
  assertEquals(demo.view.racers.length, 1);
  assert(demo.view.racers[0].distance > LAP_LENGTH);
});

Deno.test("the bots to watch play by the settings of the room", () => {
  const settings: Settings = {
    bots: 4,
    difficulty: 1,
    teams: 2,
    goal: 3,
    suddenDeath: 7,
    mirror: true,
    night: true,
    track: "speedway",
    icy: true,
    endWalls: true,
    deathMissiles: false,
    banned: ["mortar"],
    rules: { damage: 50, knockback: 200, size: 150 },
  };
  const demo = new Demo(settings);
  const snapshot = demo.tick();
  assertEquals(settingsOf(snapshot), settings);
  assertEquals(snapshot.round.phase, "playing");
  assertEquals(new Set(snapshot.world.racers.map((r) => r.team)).size, 2);
});

Deno.test("without bots in the room, there's still a full field to watch", () => {
  const { racers } = new Demo(SETTINGS).tick().world;
  assertEquals(racers.length, MAX_PLAYERS);
  assert(racers.every((r) => r.isBot));
});

Deno.test("flashbangs also blind those who watch the bots", () => {
  const demo = new Demo(SETTINGS);
  assertEquals(demo.view.blind, 0);
  let blind = 0;
  for (let i = 0; i < 60 * 60 * 60 && blind === 0; i++) {
    demo.tick();
    blind = demo.view.blind;
  }
  assert(blind > BLIND_TICKS - 5, `${blind}`);
});

for (const isSolo of [false, true]) {
  const who = isSolo ? "one bot" : "the bots";
  Deno.test(`those who watch ${who} can fire missiles without a wait`, () => {
    const demo = new Demo(isSolo ? SOLO : SETTINGS);
    demo.tick();
    const launches: number[] = [];
    const gone: number[] = [];
    const ours = () =>
      demo.view.world.missiles.filter((m) => m.owner === NOBODY).length;
    for (let i = 0; i < 60 * 60 && launches.length < 4; i++) {
      const before = ours();
      const leader = leaderOf(demo.view.world);
      const aim = leader && { car: leader.id, right: 0, up: 0 };
      demo.tick({ ...IDLE, aim, fire: true });
      if (ours() > before) launches.push(i);
      if (ours() < before) gone.push(i);
    }
    assertEquals(launches.length, 4);
    // Some have to wait for the next round, but not all of them.
    const waits = gone.slice(0, 3).map((t, i) => launches[i + 1] - t);
    const least = LOCK_TICKS + LAUNCH_DELAY;
    assert(Math.min(...waits) >= least - 2, `${waits}`);
    assert(Math.min(...waits) < least + COOLDOWN / 2, `${waits}`);
  });
}
