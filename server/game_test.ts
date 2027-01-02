import { pointsFor } from "../shared/scoring.ts";
import { isAlive, MAX_IN_VIEW } from "../shared/world.ts";
import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { Prediction } from "../client/prediction.ts";
import {
  encode,
  MAX_NAME_LENGTH,
  parseClientMessage,
  type Snapshot,
} from "../shared/protocol.ts";
import {
  type Car,
  CAR_RADIUS,
  IDLE,
  type Input,
  isOut,
  spawnCar,
  TOP_SPEED,
} from "../shared/sim.ts";
import {
  ALL_WALLS,
  centreline,
  distanceToBend,
  isOverRoad,
  isStanding,
  LAP_LENGTH,
  MAX_PLAYERS,
  nearestOn,
  progressAt,
  STRAIGHT_HALF,
  useTrack,
  WALL_BOXES,
} from "../shared/track.ts";
import { BLIND_TICKS, explode, WEAPON_NAMES } from "../shared/weapons.ts";
import { DRAW_TICKS, Game } from "./game.ts";

/** A game without rounds or weapons. */
const sandbox = () =>
  new Game({ minPlayers: Infinity, pickups: false, debug: true });

const gas: Input = { ...IDLE, throttle: 1 };

/** A client talking to a game through a connection with a delay in ticks. */
class FakeClient {
  player;
  prediction;
  #up: [due: number, data: string][] = [];
  #down: [due: number, data: string][] = [];
  #now = 0;

  constructor(
    readonly game: Game,
    readonly drive: (tick: number) => Input,
    readonly delay: () => number,
  ) {
    this.player = game.join()!;
    this.prediction = new Prediction(this.player.id);
  }

  #push(queue: [number, string][], data: string) {
    const due = Math.max(this.#now + this.delay(), queue.at(-1)?.[0] ?? 0);
    queue.push([due, data]);
  }

  send(snapshot: Snapshot) {
    this.#push(this.#down, encode(snapshot));
  }

  tick() {
    this.#now++;
    while (this.#down[0]?.[0] <= this.#now) {
      this.prediction.receive(JSON.parse(this.#down.shift()![1]), 1);
    }
    const sent = this.prediction.tick(this.drive(this.#now));
    if (sent) this.#push(this.#up, encode({ type: "input", ...sent } as never));
    while (this.#up[0]?.[0] <= this.#now) {
      this.game.receive(
        this.player,
        parseClientMessage(this.#up.shift()![1])!,
      );
    }
  }
}

function run(
  game: Game,
  clients: FakeClient[],
  ticks: number,
  each = () => {},
) {
  for (let i = 0; i < ticks; i++) {
    for (const c of clients) c.tick();
    game.tick();
    if (i % 2 === 0) {
      for (const [player, snapshot] of game.snapshots()) {
        clients.find((c) => c.player === player)?.send(snapshot);
      }
    }
    each();
  }
}

Deno.test("a client on a steady connection predicts its own car exactly", () => {
  const game = sandbox();
  // Weaves up the straight, with a 200 ms round trip.
  const client = new FakeClient(
    game,
    (t) => ({ ...gas, steer: Math.sin(t / 15) }),
    () => 6,
  );
  // Remember every prediction, then compare once the server gets there.
  const predicted = new Map<number, number>();
  let compared = 0, worst = 0;
  run(game, [client], 240, () => {
    const seq = client.prediction.pending.at(-1)?.seq;
    if (seq) predicted.set(seq, client.prediction.me!.car.z);
    const expected = predicted.get(client.player.ack);
    if (client.player.ack < 30 || expected === undefined) return;
    compared++;
    worst = Math.max(worst, Math.abs(expected - client.player.car.z));
  });
  assert(client.prediction.pending.length >= 12, "client runs ahead");
  assert(compared > 100);
  assert(worst < 0.01, `off by ${worst} m`);
});

Deno.test("a car that respawns nearby is shown there at once", () => {
  const game = sandbox();
  const client = new FakeClient(game, () => IDLE, () => 2);
  const { player, prediction } = client;
  run(game, [client], 60);
  // Out of action, so it comes back a few metres away.
  for (let i = 0; i < 600; i++) prediction.smooth(1 / 60);
  prediction.teleported.clear();
  let jumps = 0;
  player.health = 0;
  run(game, [client], 300, () => {
    if (!prediction.teleported.delete(player.id)) return;
    const shown = prediction.pose(player.id, 1);
    assertAlmostEquals(shown.x, player.car.x, 0.1);
    assertAlmostEquals(shown.z, player.car.z, 0.1);
    jumps++;
  });
  assertEquals(jumps, 1);
});

Deno.test("jitter doesn't make the input queue grow for good", () => {
  const game = sandbox();
  let spike = true;
  const client = new FakeClient(game, () => IDLE, () => spike ? 15 : 2);
  run(game, [client], 120);
  spike = false;
  run(game, [client], 600);
  assert(client.player.queue.length <= 2, `${client.player.queue.length}`);
  assert(client.prediction.pending.length <= 10);
});

Deno.test("sending inputs faster doesn't make a car faster", () => {
  const game = sandbox();
  const honest = game.join()!;
  const cheat = game.join()!;
  const start = cheat.car.z;
  for (let t = 0; t < 60; t++) {
    game.receive(honest, { type: "input", seq: t + 1, input: gas });
    for (let i = 1; i <= 5; i++) {
      game.receive(cheat, { type: "input", seq: t * 5 + i, input: gas });
    }
    game.tick();
  }
  assert(honest.car.z > start + 5);
  assertAlmostEquals(cheat.car.z, honest.car.z, 0.001);
});

Deno.test("a silent player's car coasts to a stop", () => {
  const game = sandbox();
  const p = game.join()!;
  game.receive(p, { type: "input", seq: 1, input: gas });
  for (let i = 0; i < 60; i++) game.tick();
  assertEquals(p.input, IDLE);
  const coasting = p.car.vz;
  assert(coasting > 0);
  // How long that takes depends on the drag, but it only ever slows down.
  let last = coasting;
  for (let i = 0; i < 60 * 120 && last > 0.1; i++) {
    game.tick();
    assert(p.car.vz <= last);
    last = p.car.vz;
  }
  assert(last <= 0.1, `still going at ${last} m/s`);
});

Deno.test("ramming passes speed on, and the cars don't overlap", () => {
  const game = sandbox();
  const front = game.join()!;
  const back = game.join()!;
  back.car.x = front.car.x;
  back.car.z = front.car.z - 10;
  back.car.vz = 20;
  let hit = false;
  for (let i = 0; i < 90; i++) {
    game.tick();
    hit ||= front.car.vz > 5;
    assert(front.car.z - back.car.z > 3.5);
  }
  assert(hit);
});

Deno.test("both clients agree on where everyone ends up after a crash", () => {
  const game = sandbox();
  const a = new FakeClient(game, (t) => t < 90 ? gas : IDLE, () => 4);
  const b = new FakeClient(game, () => IDLE, () => 7);
  b.player.car.x = a.player.car.x;
  b.player.car.z = a.player.car.z + 15;
  // Clients see others a little in the past, so wait until nobody is moving.
  const isMoving = () =>
    game.players.some(({ car }) => Math.hypot(car.vx, car.vz) > 0.05);
  run(game, [a, b], 120);
  for (let i = 0; i < 120 && isMoving(); i++) run(game, [a, b], 60);
  assert(!isMoving() && b.player.car.z > a.player.car.z);
  for (const c of [a, b]) {
    // Corrections fade out on the screen.
    for (let i = 0; i < 60; i++) c.prediction.smooth(1 / 60);
    for (const p of game.players) {
      const pose = c.prediction.pose(p.id, 1);
      assertAlmostEquals(pose.x, p.car.x, 0.05);
      assertAlmostEquals(pose.z, p.car.z, 0.05);
    }
  }
});

Deno.test("explosions hit everyone nearby and falling cars respawn", () => {
  const game = sandbox();
  const a = game.join()!;
  const b = game.join()!;
  explode(game.world, {
    id: 0,
    x: (a.car.x + b.car.x) / 2,
    y: 0,
    z: a.car.z,
  });
  game.tick();
  assert(a.car.y > 0 && b.car.y > 0);

  a.car.x = -30;
  let fell = false;
  for (let i = 0; i < 300; i++) {
    game.tick();
    fell ||= isOut(a.car);
  }
  assert(fell && !isOut(a.car));
});

Deno.test("nothing is left of one track on the next", () => {
  const game = sandbox();
  const host = game.join()!;
  const arm = () => {
    game.receive(host, { type: "boom" });
    game.tick();
    const near = { id: 1, x: 0, z: 0 };
    game.world.slicks = [{ ...near, ticks: 99, fresh: 0, burning: true }];
    game.world.mines = [{ ...near, arming: 0 }];
  };
  arm();
  assert(game.snapshots()[0][1].effects.length > 0);
  arm();
  game.receive(host, { type: "lobby" });
  game.receive(host, { type: "track", track: "mountain" });
  const [[, { world, effects }]] = game.snapshots();
  assertEquals(world.track, "mountain");
  assertEquals(effects, []);
  const { shells, slicks, mines, missiles, faves, snakes, balls } = world;
  for (const left of [shells, slicks, mines, missiles, faves, snakes, balls]) {
    assertEquals(left, []);
  }
  useTrack("wharf");
});

Deno.test("the game holds 8 players and reuses free places", () => {
  const game = sandbox();
  const players = Array.from({ length: MAX_PLAYERS }, () => game.join()!);
  assertEquals(game.join(), null);
  game.leave(players[3]);
  assertEquals(game.join()!.id, 3);
});

Deno.test("progress and centreline are inverses all the way round", () => {
  for (let p = 0; p < LAP_LENGTH; p += 0.7) {
    const { x, z } = centreline(p);
    assertAlmostEquals(progressAt(x, z), p, 1e-6);
    assert(isOverRoad(x, z));
  }
});

/** Runs the game, returning metres driven forwards by a player. */
function distanceDriven(
  game: Game,
  p: { car: Car },
  ticks: number,
  check = () => {},
) {
  let total = 0;
  let last = progressAt(p.car.x, p.car.z);
  for (let i = 0; i < ticks; i++) {
    game.tick();
    assert(!isOut(p.car), `fell off at tick ${i}`);
    check();
    const now = progressAt(p.car.x, p.car.z);
    const step = now - last;
    total += step - Math.round(step / LAP_LENGTH) * LAP_LENGTH;
    last = now;
  }
  return total;
}

Deno.test("a bot laps from every grid slot without falling off", () => {
  for (let slot = 0; slot < MAX_PLAYERS; slot++) {
    const game = sandbox();
    const bots = Array.from({ length: slot + 1 }, () => game.addBot()!);
    for (const b of bots) if (b !== bots[slot]) game.leave(b);
    const speed = distanceDriven(game, bots[slot], 60 * 120) / 120;
    assert(speed > 16, `slot ${slot}: ${speed} m/s on average`);
  }
});

Deno.test("a bot goes flat out on the straights", () => {
  const game = sandbox();
  const { car } = game.addBot()!;
  let fastest = 0;
  for (let i = 0; i < 60 * 60; i++) {
    game.tick();
    fastest = Math.max(fastest, Math.hypot(car.vx, car.vz));
  }
  assert(fastest > TOP_SPEED * 0.85, `${fastest} of ${TOP_SPEED} m/s`);
});

Deno.test("a bot gets round the hairpin without touching the walls", () => {
  for (const walls of [ALL_WALLS, 0]) {
    const game = sandbox();
    game.world.walls = walls;
    const { car } = game.addBot()!;
    const driven = distanceDriven(game, { car }, 60 * 60, () => {
      const hit = WALL_BOXES.some((box, i) => {
        const { x, z } = nearestOn(box, car.x, car.z);
        return isStanding(walls, i) &&
          Math.hypot(x - car.x, z - car.z) < CAR_RADIUS + 1e-3;
      });
      assert(!hit, `hit a wall at ${car.x}, ${car.z}`);
    });
    assert(driven > 2 * LAP_LENGTH, `${driven} m`);
  }
});

Deno.test("bots get round the mountain quickly, and stay on the road", () => {
  const game = sandbox();
  game.world.track = "mountain";
  const bot = game.addBot()!;
  game.tick();
  const driven = distanceDriven(
    game,
    bot,
    60 * 100,
    () => assert(isAlive(bot)),
  );
  useTrack("wharf");
  assert(driven / 100 > TOP_SPEED * 0.5, `${driven / 100} m/s on average`);
});

Deno.test("a bot strays from its line while it's off the screen", () => {
  /** Metres from the middle on average, well away from the hairpins. */
  const strayed = (fromLeader: number) => {
    let total = 0, ticks = 0;
    // Always the same luck, and enough of it to even out.
    for (let seed = 1; seed <= 4; seed++) {
      let last = seed;
      const random = () => (last = last * 48271 % 2147483647) / 2147483647;
      const game = new Game({ minPlayers: Infinity, pickups: false, random });
      const leader = game.join()!;
      const bot = game.addBot()!;
      const { car } = bot;
      for (let i = 0; i < 60 * 60; i++) {
        // Out over the sea, to keep out of the way.
        leader.car = { ...spawnCar(), x: car.x + fromLeader, z: car.z };
        leader.distance = bot.distance + 1;
        game.tick();
        const progress = progressAt(car.x, car.z);
        const room = distanceToBend(progress);
        if (room < STRAIGHT_HALF || room > 1.5 * STRAIGHT_HALF) continue;
        total += Math.abs(car.x - centreline(progress).x);
        ticks++;
      }
    }
    assert(ticks > 0);
    return total / ticks;
  };
  const seen = strayed(MAX_IN_VIEW - 5), unseen = strayed(MAX_IN_VIEW + 5);
  assert(unseen > seen + 0.3, `${unseen} m, or ${seen} m on the screen`);
});

Deno.test("a flash makes bots let go, but not until all of it has faded", () => {
  const game = sandbox();
  const bot = game.addBot()!;
  for (let i = 0; i < 120; i++) game.tick();
  assert(bot.input.throttle > 0);
  bot.blind = BLIND_TICKS;
  let blinded = 0;
  while (bot.blind > 0) {
    game.tick();
    if (bot.input.throttle === 0) blinded++;
  }
  assert(blinded > BLIND_TICKS / 4 && blinded < BLIND_TICKS, `${blinded}`);
  assert(bot.input.throttle > 0);
});

Deno.test("armed bots pick up and use every weapon", () => {
  let seed = 1;
  const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;
  const game = new Game({ minPlayers: Infinity, random });
  const bots = Array.from({ length: 4 }, () => game.addBot()!);
  const used = new Set<string>();
  const before = bots.map(() => ({ weapon: "", ammo: 0 }));
  // Which ones turn up is up to chance, so give them time.
  const isDone = () => used.size === WEAPON_NAMES.length;
  for (let i = 0; i < 60 * 60 * 30 && !isDone(); i++) {
    game.tick();
    bots.forEach(({ weapon, ammo }, n) => {
      const last = before[n];
      if (last.weapon && ammo < last.ammo) used.add(last.weapon);
      before[n] = { weapon: weapon ?? "", ammo };
      if (bots[n].fuse > 0) used.add("bomb");
    });
  }
  assertEquals([...used].sort(), [...WEAPON_NAMES].sort());
});

Deno.test("a bot recovers from facing the wrong way or the wall", () => {
  const straight = 2 * STRAIGHT_HALF;
  const places = [
    40,
    straight / 2,
    straight - 45,
    straight,
    (LAP_LENGTH + straight) / 2,
  ];
  for (const heading of [Math.PI / 2, Math.PI, -Math.PI / 2]) {
    for (const progress of places) {
      const game = sandbox();
      const bot = game.addBot()!;
      Object.assign(bot.car, centreline(progress), { heading });
      const driven = distanceDriven(game, bot, 60 * 60);
      assert(driven > LAP_LENGTH, `${heading} at ${progress}: ${driven} m`);
    }
  }
});

Deno.test("a bot that's spun round at speed goes on backwards", () => {
  const speed = TOP_SPEED / 2;
  for (const heading of [Math.PI - 0.4, Math.PI, Math.PI + 0.4]) {
    const game = sandbox();
    const bot = game.addBot()!;
    Object.assign(bot.car, centreline(5), { heading, vx: 0, vz: speed });
    const seconds = 2;
    const driven = distanceDriven(game, bot, seconds * 60);
    // Turning round would take it much longer.
    assert(driven > 0.8 * speed * seconds, `${heading}: ${driven} m`);
    assert(Math.cos(bot.car.heading) < 0, "it turned round");
    assert(!isOut(bot.car));
  }
});

Deno.test("names are tidied up, and kept short", () => {
  const nameFor = (name: unknown) => {
    const m = parseClientMessage(
      JSON.stringify({ type: "join", name, room: "" }),
    );
    return m?.type === "join" ? m.name : null;
  };
  assertEquals(nameFor("  Dan \n the\tMan "), "Dan the Man");
  assertEquals(nameFor("a\u202eb\u0000c\u200b"), "abc");
  assertEquals(nameFor("🚗".repeat(50)), "🚗".repeat(MAX_NAME_LENGTH));
  assertEquals(nameFor("<b>hi</b>"), "<b>hi</b>"); // shown as it is
  assertEquals(nameFor(" "), "");
  assertEquals(nameFor(5), null);
});

Deno.test("everyone has a name that others can see", () => {
  const game = new Game();
  const named = game.join("Dan")!;
  const unnamed = game.join()!;
  const bot = game.addBot()!;
  const [[, { world }]] = game.snapshots();
  assertEquals(world.racers.map((r) => r.name), [
    "Dan",
    unnamed.name,
    bot.name,
  ]);
  assert(unnamed.name && bot.name && unnamed.name !== bot.name);
  // It can't be changed by joining again.
  game.receive(named, {
    type: "join",
    name: "Someone else",
    room: "",
    private: false,
  });
  assertEquals(named.name, "Dan");
});

/** A room with two people, where the first is the host. */
function lobby() {
  const game = new Game({ lobby: true, debug: true });
  const [host, other] = [game.join("Dan")!, game.join("Dave")!];
  const bots = () => game.players.filter((p) => p.isBot);
  return { game, host, other, bots };
}

Deno.test("nothing moves in the lobby until the host starts the game", () => {
  const { game, host, other } = lobby();
  game.addBot();
  const before = game.players.map(({ car }) => ({ ...car }));
  for (let seq = 1; seq < 200; seq++) {
    const input = { ...IDLE, throttle: 1, fire: true };
    game.receive(host, { type: "input", seq, input });
    if (seq === 50) game.receive(host, { type: "missile" });
    if (seq === 100) game.receive(other, { type: "start" });
    game.tick();
  }
  assertEquals(game.round.phase, "lobby");
  game.players.forEach(({ car }, i) => {
    assert(Math.hypot(car.x - before[i].x, car.z - before[i].z) < 0.01);
  });
  game.receive(host, { type: "start" });
  game.tick();
  assertEquals(game.round.phase, "playing");
  assert(game.players.every(isAlive));

  game.receive(other, { type: "lobby" });
  assertEquals(game.round.phase, "playing");
  game.receive(host, { type: "lobby" });
  game.tick();
  assertEquals(game.round.phase, "lobby");
});

Deno.test("only the host adds and removes bots, until they leave", () => {
  const { game, host, other, bots } = lobby();
  game.receive(other, { type: "addBot" });
  assertEquals(bots().length, 0);
  for (let i = 0; i < 20; i++) game.receive(host, { type: "addBot" });
  assertEquals(game.players.length, MAX_PLAYERS);
  const { id } = bots()[1];
  game.receive(other, { type: "removeBot", id });
  assertEquals(game.players.length, MAX_PLAYERS);
  game.receive(host, { type: "removeBot", id });
  assert(!game.players.some((p) => p.id === id));
  // People can't be removed.
  game.receive(host, { type: "removeBot", id: other.id });
  assert(game.players.includes(other));
  game.leave(host);
  const { length } = bots();
  game.receive(other, { type: "addBot" });
  assertEquals(bots().length, length + 1);
});

Deno.test("the host decides on teams, and everyone picks their own", () => {
  const { game, host, other } = lobby();
  const bot = game.addBot()!;
  const teams = () => game.players.map((p) => p.team);
  assertEquals(teams(), [null, null, null]);
  game.receive(other, { type: "teams", count: 2 });
  assertEquals(teams(), [null, null, null]);
  game.receive(host, { type: "teams", count: 3 });
  assertEquals(teams(), [0, 1, 2]);

  game.receive(other, { type: "team", id: other.id, team: 0 });
  assertEquals(teams(), [0, 0, 2]);
  // Not somebody else, or a team that doesn't exist.
  game.receive(other, { type: "team", id: host.id, team: 1 });
  game.receive(other, { type: "team", id: bot.id, team: 1 });
  game.receive(host, { type: "team", id: other.id, team: 1 });
  game.receive(host, { type: "team", id: host.id, team: 3 });
  game.receive(host, { type: "team", id: host.id, team: -1 });
  assertEquals(teams(), [0, 0, 2]);
  game.receive(host, { type: "team", id: bot.id, team: 1 });
  assertEquals(teams(), [0, 0, 1]);

  // Newcomers go where there are the fewest.
  assertEquals(game.join()!.team, 2);
  game.receive(host, { type: "start" });
  game.receive(host, { type: "team", id: host.id, team: 1 });
  assertEquals(host.team, 0);
  game.receive(host, { type: "lobby" });
  game.receive(host, { type: "teams", count: 0 });
  assertEquals(teams(), [null, null, null, null]);
});

Deno.test("the last team with a car left wins, together", () => {
  const { game, host, other } = lobby();
  const [mate, rival] = [game.join()!, game.join()!];
  game.receive(host, { type: "teams", count: 2 });
  assertEquals([mate.team, rival.team], [host.team, other.team]);
  game.receive(host, { type: "start" });
  game.tick();
  host.health = 0;
  other.health = 0;
  game.tick();
  assertEquals(game.round.phase, "playing");
  rival.health = 0;
  for (let i = 0; i < DRAW_TICKS; i++) game.tick();
  assertEquals(game.round, {
    phase: "over",
    winner: null,
    winningTeam: host.team!,
  });
  // The host went out first, unless the other was even further back.
  const points = [host, other, mate, rival].map((p) => p.points);
  assertEquals(points[2], pointsFor(4)[0]);
  assertEquals(points[3], pointsFor(4)[1]);
  assertEquals(game.teams, [points[0] + points[2], points[1] + points[3]]);
});

Deno.test("there's no round with everyone on the same team", () => {
  const { game, host, other } = lobby();
  game.receive(host, { type: "teams", count: 2 });
  game.receive(other, { type: "team", id: other.id, team: host.team! });
  game.receive(host, { type: "start" });
  game.tick();
  assertEquals(game.round.phase, "waiting");
  assertEquals(game.teams, [0, 0]);
});

Deno.test("bots make way for people", () => {
  const game = new Game();
  while (game.addBot());
  for (let people = 1; people <= MAX_PLAYERS; people++) {
    assert(game.join());
    assertEquals(game.players.length, MAX_PLAYERS);
    assertEquals(game.players.filter((p) => !p.isBot).length, people);
  }
  assertEquals(game.join(), null);
});

Deno.test("bad client messages are rejected or made safe", () => {
  for (
    const bad of [
      "nope",
      "null",
      "[]",
      '{"type":"input"}',
      '{"type":"input","seq":1.5,"input":{"throttle":1,"steer":0}}',
      '{"type":"input","seq":1,"input":{"throttle":"1","steer":0}}',
      new Uint8Array(3),
      '{"type":"removeBot"}',
      '{"type":"rule","rule":"damage","percent":-1}',
      '{"type":"rule","rule":"damage","percent":1e9}',
      '{"type":"rule","rule":"size","percent":0}',
      '{"type":"rule","rule":"toString","percent":50}',
      '{"type":"weapon","weapon":"banana"}',
      '{"type":"teams","count":1}',
      '{"type":"teams","count":1e9}',
      '{"type":"team","id":0}',
      '{"type":"join","name":"a"}',
    ]
  ) assertEquals(parseClientMessage(bad), null);
  assertEquals(
    parseClientMessage(
      '{"type":"input","seq":1,"input":{"throttle":99,"steer":-5}}',
    ),
    {
      type: "input",
      seq: 1,
      input: {
        throttle: 1,
        steer: -1,
        handbrake: false,
        fire: false,
        aim: null,
      },
    },
  );
});
