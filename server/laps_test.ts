import { assert, assertEquals, assertThrows } from "@std/assert";
import { lapText } from "../shared/laps.ts";
import { encode } from "../shared/protocol.ts";
import { carAt, IDLE } from "../shared/sim.ts";
import {
  headingAt,
  LAP_LENGTH,
  onRoad,
  placeAt,
  TRACK_NAMES,
  type TrackName,
} from "../shared/track.ts";
import { giveWeapon } from "../shared/weapons.ts";
import { Bot } from "./bot.ts";
import { Game, type Player } from "./game.ts";
import { BestLaps, MAX_BEST } from "./laps.ts";

/** The same every time, unlike Math.random. */
function dice(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

const MINUTE = 60 * 60;

/** Someone practising alone, as good as a bot if it drives for them. */
function practise({ track = "speedway", icy = false, drives = true }: {
  track?: TrackName;
  icy?: boolean;
  drives?: boolean;
} = {}) {
  const bestLaps = new BestLaps(() => new Date("2027-01-02T03:04:05Z"));
  const game = new Game({
    lobby: true,
    pickups: false,
    debug: true,
    random: dice(7),
    bestLaps,
  });
  const player = game.join("Dan")!;
  game.receive(player, { type: "track", track });
  game.receive(player, { type: "icy", on: icy });
  if (drives) player.bot = new Bot(dice(7));
  const begin = () => {
    game.play();
    while (game.world.locked > 0) game.tick();
  };
  return { game, player, bestLaps, begin };
}

function tickUntil(game: Game, isDone: () => boolean, most = 5 * MINUTE) {
  for (let i = 0; i < most && !isDone(); i++) game.tick();
  assert(isDone());
}

/** Put a car this far past the start line, without that being a respawn. */
function move(game: Game, player: Player, past: number, aside = 0) {
  const progress = (game.start + past + LAP_LENGTH) % LAP_LENGTH;
  const place = onRoad(placeAt({ progress, aside }));
  const heading = headingAt(progress);
  Object.assign(player.car, carAt({ ...place, heading, pitch: 0 }, 1));
}

/** In steps that a car could have driven, until this far past the line. */
function carry(
  game: Game,
  player: Player,
  from: number,
  to: number,
  aside: (at: number) => number = () => 0,
) {
  const step = Math.sign(to - from) * 2;
  for (let at = from; (to - at) * step > 0; at += step) {
    move(game, player, at, aside(at));
    game.tick();
  }
}

for (const track of TRACK_NAMES) {
  Deno.test(`laps are timed from line to line on the ${track}`, () => {
    const { game, player, bestLaps, begin } = practise({ track });
    begin();
    assertEquals(game.laps?.current, null);
    const line = () => Math.floor((player.distance - game.start) / LAP_LENGTH);
    // Whoever drives may fall off now and then, so wait for a whole lap.
    let crossed = 0;
    let tick = 0;
    let time: number | null = null;
    for (; tick < 15 * MINUTE && time === null; tick++) {
      const before = line();
      const { spawned } = player;
      game.tick();
      if (player.spawned === spawned && line() > before) {
        time = game.laps!.last;
        if (time === null) crossed = tick;
      }
    }
    assertEquals(time, tick - 1 - crossed);
    assertEquals(bestLaps.of(track, false), [
      { name: "Dan", ticks: time!, date: "2027-01-02" },
    ]);
    assertEquals(game.laps!.best, time);
    assertEquals(game.laps!.record?.ticks, time);
    // The next lap is already under way.
    assertEquals(game.laps!.current, 0);
  });
}

Deno.test("driving back over the line doesn't make a lap", () => {
  const { game, player, bestLaps, begin } = practise({ drives: false });
  begin();
  carry(game, player, -4, 30);
  assert(game.laps!.current! > 0);
  carry(game, player, 30, -30);
  assertEquals(game.laps!.current, null);
  assertEquals(game.laps!.spoiled, "back");
  carry(game, player, -30, 30);
  assert(game.laps!.current! > 0);
  // All the way round backwards, and forwards over the line.
  carry(game, player, 30, 30 - LAP_LENGTH - 60);
  carry(game, player, -30, 30);
  assertEquals(game.laps!.last, null);
  assertEquals(bestLaps.of("speedway", false), []);
});

Deno.test("a lap has to stay on the road", () => {
  for (const aside of [0, -30]) {
    const { game, player, begin } = practise({ drives: false });
    begin();
    carry(game, player, -4, 100);
    // Across the grass for a bit.
    const wander = (at: number) => at > 300 && at < 330 ? aside : 0;
    carry(game, player, 100, LAP_LENGTH + 10, wander);
    assertEquals(game.laps!.last !== null, aside === 0);
  }
});

Deno.test("after falling off, the next lap starts at the line", () => {
  const { game, player, begin } = practise({ track: "wharf", drives: false });
  begin();
  carry(game, player, -4, 60);
  assert(game.laps!.current! > 0);
  const { spawned } = player;
  move(game, player, 60, 30);
  player.car.y = -3;
  game.tick();
  assertEquals(game.laps!.current, null);
  assertEquals(game.laps!.spoiled, "off");
  tickUntil(game, () => player.spawned !== spawned);
  carry(game, player, 50, LAP_LENGTH + 10);
  assertEquals(game.laps!.last, null);
  assert(game.laps!.current !== null);
});

Deno.test("using a weapon spoils the lap, but having one doesn't", () => {
  for (const weapon of ["blink", "machinegun", "quadcopter", "oil"] as const) {
    const { game, player, begin } = practise({ drives: false });
    begin();
    carry(game, player, -4, 20);
    giveWeapon(player, weapon);
    carry(game, player, 20, 40);
    const isHarmless = weapon !== "quadcopter";
    assertEquals(game.laps!.current !== null, isHarmless, weapon);
    const input = { ...IDLE, fire: true };
    for (let seq = 1; seq <= 60; seq++) player.queue.push({ seq, input });
    tickUntil(game, () => game.laps!.current === null, 60);
    assertEquals(game.laps!.spoiled, "weapon");
  }
});

Deno.test("laps only count alone, and a lap under way is dropped", () => {
  for (const company of ["bot", "person"]) {
    const { game, player, begin } = practise({ drives: false });
    begin();
    carry(game, player, -4, 40);
    assert(game.laps!.current! > 0);
    const other = company === "bot" ? game.addBot()! : game.join("Eve")!;
    game.tick();
    assertEquals(game.laps, null);
    game.leave(other);
    tickUntil(game, () => game.round.phase === "waiting");
    game.tick();
    assertEquals(game.laps!.current, null);
  }
});

Deno.test("a bot that drives alone isn't timed", () => {
  const game = new Game({ botsOnly: true, minPlayers: Infinity });
  game.addBot();
  for (let i = 0; i < 60; i++) game.tick();
  assertEquals(game.round.phase, "waiting");
  assertEquals(game.laps, null);
});

Deno.test("time stands still while the game is paused", () => {
  const { game, player, begin } = practise({ drives: false });
  begin();
  carry(game, player, -4, 40);
  const { current } = game.laps!;
  game.receive(player, { type: "pause", on: true });
  for (let i = 0; i < 100; i++) game.tick();
  assertEquals(game.laps!.current, current);
});

Deno.test("with another size of car, laps are timed but not kept", () => {
  const { game, player, bestLaps, begin } = practise({ drives: false });
  bestLaps.add("speedway", false, "Dan", 5);
  game.receive(player, { type: "rule", rule: "size", percent: 50 });
  begin();
  carry(game, player, -4, LAP_LENGTH + 10);
  const { last, best, record, isSaved } = game.laps!;
  assert(last !== null && last === best);
  assertEquals([record, isSaved], [null, false]);
  assertEquals(bestLaps.of("speedway", false).length, 1);
});

Deno.test("the lobby shows a few of the best, and practice only the first", () => {
  const { game, bestLaps, begin } = practise({ icy: true });
  for (let i = 1; i <= 8; i++) bestLaps.add("speedway", true, `P${i}`, i * 99);
  bestLaps.add("speedway", false, "Dry", 50);
  const snapshot = () => JSON.parse(encode(game.snapshots()[0][1]));
  assertEquals(snapshot().bestLaps[0].name, "P1");
  assert(snapshot().bestLaps.length < 8);
  assertEquals(snapshot().laps, null);
  begin();
  assertEquals(snapshot().bestLaps, []);
  assertEquals(snapshot().laps.record.name, "P1");
});

Deno.test("everyone is in the list once, with their best", () => {
  const best = new BestLaps();
  let saves = 0;
  best.onChange = () => saves++;
  best.add("wharf", false, "Dan", 300);
  best.add("wharf", false, "Dan", 400);
  best.add("wharf", false, "Dan", 300);
  assertEquals(saves, 1);
  best.add("wharf", false, "Dan", 200);
  best.add("wharf", false, "Eve", 250);
  // Only the speedway freezes over.
  const ticks = best.of("wharf", true).map((l) => [l.name, l.ticks]);
  assertEquals(ticks, [["Dan", 200], ["Eve", 250]]);
  for (let i = 0; i < 20; i++) best.add("wharf", false, `P${i}`, 100 + i);
  assertEquals(best.of("wharf", false).length, MAX_BEST);
});

Deno.test("damaged laps are left out, and unknown tracks kept", () => {
  const date = "2027-01-02";
  const good = { name: "Dan", ticks: 300, date };
  const best = new BestLaps();
  best.load(JSON.stringify({
    wharf: [
      null,
      7,
      { name: "Dan" },
      { name: 3, ticks: 300, date },
      { name: "Eve", ticks: -1, date },
      { name: "Eve", ticks: 1.5, date },
      { name: "Eve", ticks: "9", date },
      { name: "\u0000 ", ticks: 300, date },
      { name: "Eve", ticks: 300, date: "<b>" },
      { ...good, ticks: 500 },
      good,
    ],
    mountain: "nonsense",
    moon: [good],
  }));
  assertEquals(best.of("wharf", false), [good]);
  assertEquals(best.of("mountain", false), []);
  assertEquals(JSON.parse(best.text).moon, [good]);
  for (const text of ["", "{", "null", "[]", "3"]) {
    assertThrows(() => best.load(text));
  }
});

Deno.test("times are written in minutes and seconds", () => {
  assertEquals(lapText(0), "0:00.00");
  assertEquals(lapText(61), "0:01.01");
  assertEquals(lapText(MINUTE - 1, 1), "0:59.9");
  assertEquals(lapText(MINUTE + 5 * 60 + 30), "1:05.50");
});
