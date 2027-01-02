import { TRACK_NAMES, useTrack } from "../shared/track.ts";
import { assert, assertEquals } from "@std/assert";
import {
  type Difficulty,
  parseClientMessage,
  USUAL_DIFFICULTY,
} from "../shared/protocol.ts";
import {
  isMatchPoint,
  MAX_GOAL,
  MAX_SUDDEN_DEATH,
  minPoints,
  mostPoints,
  pointsFor,
} from "../shared/scoring.ts";
import { DRAW_TICKS, Game, type Player } from "./game.ts";

/** A game under way, where the first person is the host. */
function started(people: number, goal = 0, teams = 0) {
  const game = new Game({ lobby: true, pickups: false, goal });
  const players = Array.from({ length: people }, () => game.join()!);
  if (teams > 0) game.receive(players[0], { type: "teams", count: teams });
  game.receive(players[0], { type: "start" });
  game.tick();
  assertEquals(game.round.phase, "playing");
  return { game, players };
}

/** Knock these out one by one, and wait for the round to end. */
function knockOut(game: Game, ...players: Player[]) {
  for (const p of players) {
    p.health = 0;
    game.tick();
  }
  waitForResult(game);
}

/** The last car has to last a little longer than the others to win. */
function waitForResult(game: Game) {
  for (let i = 0; i <= DRAW_TICKS && game.round.phase === "playing"; i++) {
    game.tick();
  }
  assertEquals(game.round.phase, "over");
}

function nextPhase(game: Game) {
  const { phase } = game.round;
  for (let i = 0; i < 1000 && game.round.phase === phase; i++) game.tick();
}

Deno.test("points go to the first and from the last places", () => {
  assertEquals(pointsFor(4), [2, 1, -1, -2]);
  assertEquals(pointsFor(8), [2, 1, 0, 0, 0, 0, -1, -2]);
  assertEquals(pointsFor(3), [2, 0, -2]);
  assertEquals(pointsFor(2), [2, -2]);
  assertEquals(pointsFor(1), [0]);
  assertEquals(mostPoints(2, 4), 3);
});

Deno.test("places are the order of going out", () => {
  const { game, players: [a, b, c, d] } = started(4);
  knockOut(game, c, a, d);
  assertEquals([b, d, a, c].map((p) => p.points), pointsFor(4));
  nextPhase(game);
  knockOut(game, c, a, d);
  assertEquals([b, d, a, c].map((p) => p.points), [4, 2, -2, -4]);
  assertEquals([b, d, a, c].map((p) => p.gained), pointsFor(4));
});

Deno.test("of cars that go out at once, those in front place higher", () => {
  const { game, players: [a, b, c] } = started(3);
  a.distance = b.distance + 10;
  a.health = b.health = 0;
  game.tick();
  waitForResult(game);
  assertEquals([c, a, b].map((p) => p.points), pointsFor(3));
});

Deno.test("when nobody wins, the points stay as they are", () => {
  for (const teams of [0, 2]) {
    const { game, players: [a, b, c, d] } = started(4, 0, teams);
    knockOut(game, d, c, b);
    const points = game.players.map((p) => p.points);
    const teamPoints = [...game.teams];
    assert(points.some((p) => p !== 0));
    nextPhase(game);
    d.health = 0;
    game.tick();
    a.health = b.health = c.health = 0;
    game.tick();
    assertEquals(game.round, { phase: "over", winner: null });
    assertEquals(game.players.map((p) => p.points), points);
    assertEquals(game.players.map((p) => p.gained), [0, 0, 0, 0]);
    assertEquals(game.teams, teamPoints);
  }
});

Deno.test("those who join or leave during a round don't upset the places", () => {
  const { game, players: [a, b, c, d] } = started(4);
  const late = game.join()!;
  game.leave(d);
  game.tick();
  knockOut(game, a, b);
  assertEquals(late.points, 0);
  assertEquals([c, b, a].map((p) => p.points), pointsFor(4).slice(0, 3));
});

Deno.test("teams add up their players' points", () => {
  const { game, players: [a, b, a2, b2] } = started(4, 0, 2);
  assertEquals([a.team, b.team, a2.team, b2.team], [0, 1, 0, 1]);
  // First and last.
  knockOut(game, a, b, b2);
  assertEquals(game.round.winningTeam, 0);
  assertEquals(game.teams, [0, 0]);
  nextPhase(game);
  // First and second: both are still driving at the end.
  knockOut(game, b, b2);
  assertEquals(game.teams, [3, -3]);
});

Deno.test("points only go down to a limit, for teams' players too", () => {
  assertEquals(minPoints(20), -20);
  for (const [goal, teams] of [[0, 0], [0, 2], [20, 0], [20, 2]]) {
    const { game, players: [a, b] } = started(2, goal, teams);
    const limit = minPoints(goal);
    // One short of the limit, so that only part of the loss counts.
    b.points = limit + 1;
    knockOut(game, b);
    assertEquals([b.points, b.gained], [limit, -1]);
    if (teams) assertEquals(game.teams, [pointsFor(2)[0], -1]);
    nextPhase(game);
    knockOut(game, b);
    assertEquals([b.points, b.gained], [limit, 0]);
    if (teams) assertEquals(game.teams, [2 * pointsFor(2)[0], -1]);
    nextPhase(game);
    // Winning counts in full from there.
    knockOut(game, a);
    assertEquals(b.points, limit + pointsFor(2)[0]);
  }
});

Deno.test("in sudden death nobody loses points, until the next game", () => {
  for (const teams of [0, 2]) {
    const { game, players: [a, b, c, d] } = started(4, 0, teams);
    game.rounds.suddenDeath = 2;
    for (let i = 1; i <= 4; i++) {
      assertEquals(game.rounds.number, i);
      const before = game.players.map((p) => p.points);
      knockOut(game, d, c, b);
      const gained = game.players.map((p) => p.points - before[p.id]);
      const lowest = i > 2 ? 0 : -Infinity;
      assertEquals(gained, pointsFor(4).map((p) => Math.max(p, lowest)));
      if (teams) {
        const sums = [a.points + c.points, b.points + d.points];
        assertEquals(game.teams, sums);
      }
      nextPhase(game);
    }
    game.receive(a, { type: "lobby" });
    game.receive(a, { type: "start" });
    assertEquals(game.rounds, { number: 1, suddenDeath: 2 });
  }
});

Deno.test("match point is when one more win could be enough", () => {
  const [win] = pointsFor(4);
  assert(isMatchPoint(10 - win, 10, 1, 4));
  assert(!isMatchPoint(10 - win - 1, 10, 1, 4));
  // Two of them could come first and second.
  assert(isMatchPoint(10 - mostPoints(2, 4), 10, 2, 4));
  assert(!isMatchPoint(5, 0, 1, 4), "without a goal");
});

Deno.test("only the host sets when sudden death starts, in the lobby", () => {
  const game = new Game({ lobby: true, pickups: false });
  const [host, other] = [game.join()!, game.join()!];
  game.receive(other, { type: "suddenDeath", rounds: 3 });
  assertEquals(game.rounds.suddenDeath, 0);
  game.receive(host, { type: "suddenDeath", rounds: 3 });
  assertEquals(game.rounds.suddenDeath, 3);
  game.receive(host, { type: "start" });
  game.receive(host, { type: "suddenDeath", rounds: 5 });
  assertEquals(game.rounds.suddenDeath, 3);
  for (const rounds of [-1, 1.5, "3", MAX_SUDDEN_DEATH + 1]) {
    const message = JSON.stringify({ type: "suddenDeath", rounds });
    assertEquals(parseClientMessage(message), null);
  }
});

Deno.test("winning the game takes enough points and winning a round", () => {
  const { game, players: [a, b, c, d] } = started(4, 10);
  a.points = 9;
  knockOut(game, d, c, a);
  // Enough points, but only from second place.
  assertEquals([a.points, game.round.isFinal], [10, undefined]);
  nextPhase(game);
  assertEquals(game.round.phase, "playing");
  // Winning, but not with enough points.
  knockOut(game, d, a, c);
  assertEquals([b.points, game.round.isFinal], [4, undefined]);
  nextPhase(game);
  b.points = 20;
  knockOut(game, d, c, b);
  assertEquals(game.round, { phase: "over", winner: a.id, isFinal: true });
  nextPhase(game);
  assertEquals(game.round.phase, "finished");
  // It stays that way until the host decides.
  for (let i = 0; i < 1000; i++) game.tick();
  game.receive(b, { type: "start" });
  assertEquals(game.round.phase, "finished");
  game.receive(a, { type: "start" });
  assertEquals(game.round.phase, "playing");
  assertEquals(game.players.map((p) => p.points), [0, 0, 0, 0]);
});

Deno.test("without a goal, the game goes on", () => {
  const { game, players: [a, b] } = started(2);
  a.points = 1000;
  knockOut(game, b);
  nextPhase(game);
  assertEquals(game.round.phase, "playing");
});

Deno.test("only the host turns on mirror mode, in the lobby", () => {
  const game = new Game({ lobby: true, pickups: false });
  const [host, other] = [game.join()!, game.join()!];
  const shown = () => game.snapshots().map(([, s]) => s.mirror);
  assertEquals(shown(), [false, false]);
  game.receive(other, { type: "mirror", on: true });
  assertEquals(shown(), [false, false]);
  game.receive(host, { type: "mirror", on: true });
  assertEquals(shown(), [true, true]);
  game.receive(host, { type: "start" });
  game.receive(host, { type: "mirror", on: false });
  assertEquals(shown(), [true, true]);
  for (const on of [undefined, 1, "yes"]) {
    const message = JSON.stringify({ type: "mirror", on });
    assertEquals(parseClientMessage(message), null);
  }
});

Deno.test("only the host turns on night mode, in the lobby", () => {
  const game = new Game({ lobby: true, pickups: false });
  const [host, other] = [game.join()!, game.join()!];
  const shown = () => game.snapshots().map(([, s]) => s.night);
  assertEquals(shown(), [false, false]);
  game.receive(other, { type: "night", on: true });
  assertEquals(shown(), [false, false]);
  game.receive(host, parseClientMessage('{"type":"night","on":true}')!);
  assertEquals(shown(), [true, true]);
  // It's kept on other tracks, also where it's always dark.
  for (const track of TRACK_NAMES) {
    game.receive(host, { type: "track", track });
    assertEquals(shown(), [true, true]);
  }
  game.receive(host, { type: "start" });
  game.receive(host, { type: "night", on: false });
  assertEquals(shown(), [true, true]);
  for (const on of [undefined, 1, "yes"]) {
    const message = JSON.stringify({ type: "night", on });
    assertEquals(parseClientMessage(message), null);
  }
});

Deno.test("only the host freezes the speedway, in the lobby", () => {
  const game = new Game({ lobby: true, pickups: false });
  const [host, other] = [game.join()!, game.join()!];
  const shown = () => game.snapshots()[0][1].world.icy;
  game.receive(host, { type: "track", track: "speedway" });
  game.receive(other, { type: "icy", on: true });
  assertEquals(shown(), false);
  game.receive(host, { type: "icy", on: true });
  assertEquals(shown(), true);
  game.receive(host, { type: "start" });
  game.receive(host, { type: "icy", on: false });
  assertEquals(shown(), true);
  const message = JSON.stringify({ type: "icy", on: 1 });
  assertEquals(parseClientMessage(message), null);
  // The next room's speedway isn't.
  useTrack("wharf");
});

Deno.test("only the host walls in the ends and bans weapons, in the lobby", () => {
  const game = new Game({ lobby: true });
  const [host, other] = [game.join()!, game.join()!];
  const change = (player: typeof host, on: boolean) => {
    game.receive(player, { type: "endWalls", on });
    game.receive(player, { type: "allow", weapon: "mine", on: !on });
  };
  const shown = () => {
    const [, { endWalls, banned }] = game.snapshots()[0];
    return [endWalls, banned];
  };
  change(other, true);
  assertEquals(shown(), [false, []]);
  change(host, true);
  assertEquals(shown(), [true, ["mine"]]);
  game.receive(host, { type: "start" });
  change(host, false);
  assertEquals(shown(), [true, ["mine"]]);
  for (
    const message of [
      { type: "endWalls", on: 1 },
      { type: "allow", weapon: "mine" },
      { type: "allow", weapon: "trebuchet", on: true },
    ]
  ) assertEquals(parseClientMessage(JSON.stringify(message)), null);
});

Deno.test("only the host chooses how good the bots are, in the lobby", () => {
  const game = new Game({ lobby: true });
  const [host, other] = [game.join()!, game.join()!];
  const change = (player: typeof host, level: Difficulty) => {
    game.receive(player, { type: "difficulty", level });
    return game.snapshots()[0][1].difficulty;
  };
  assertEquals(change(other, 1), USUAL_DIFFICULTY);
  assertEquals(change(host, 1), 1);
  game.receive(host, { type: "start" });
  assertEquals(change(host, 4), 1);
  for (const level of [0, 5, 1.5, "2", null, undefined]) {
    const message = JSON.stringify({ type: "difficulty", level });
    assertEquals(parseClientMessage(message), null);
  }
});

Deno.test("only the host turns off death missiles, in the lobby", () => {
  const game = new Game({ lobby: true });
  const [host, other] = [game.join()!, game.join()!];
  const change = (player: typeof host, on: boolean) => {
    game.receive(player, { type: "deathMissiles", on });
    return game.snapshots()[0][1].world.deathMissiles;
  };
  assertEquals(change(other, false), true);
  assertEquals(change(host, false), false);
  game.receive(host, { type: "start" });
  assertEquals(change(host, true), false);
  const message = JSON.stringify({ type: "deathMissiles", on: 1 });
  assertEquals(parseClientMessage(message), null);
});

Deno.test("only the host sets the goal, in the lobby", () => {
  const game = new Game({ lobby: true });
  const [host, other] = [game.join()!, game.join()!];
  game.receive(other, { type: "goal", points: 3 });
  assertEquals(game.goal, 0);
  game.receive(host, { type: "goal", points: 7 });
  assertEquals(game.goal, 7);
  game.receive(host, { type: "start" });
  game.receive(host, { type: "goal", points: 3 });
  assertEquals(game.goal, 7);
  const parse = (points: unknown) =>
    parseClientMessage(JSON.stringify({ type: "goal", points }));
  assert(parse(0) && parse(MAX_GOAL));
  for (const bad of [-1, 1.5, MAX_GOAL + 1, "5", null]) {
    assertEquals(parse(bad), null);
  }
});
