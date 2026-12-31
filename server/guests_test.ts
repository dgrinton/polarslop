import { assert, assertEquals } from "@std/assert";
import { Prediction } from "../client/prediction.ts";
import {
  type ClientMessage,
  encode,
  MAX_GUESTS,
  parseClientMessage,
} from "../shared/protocol.ts";
import { IDLE, type Input } from "../shared/sim.ts";
import { MAX_PLAYERS } from "../shared/track.ts";
import { Game, type Player } from "./game.ts";
import { Rooms } from "./rooms.ts";

const gas: Input = { ...IDLE, throttle: 1 };
const sandbox = () => new Game({ minPlayers: Infinity, pickups: false });

/** As it would arrive from a browser. */
function send(game: Game, from: Player, message: ClientMessage) {
  const parsed = parseClientMessage(encode(message));
  assert(parsed, `refused: ${encode(message)}`);
  game.receive(from, parsed);
}

function withGuest(game = sandbox()) {
  const owner = game.join("Ann")!;
  send(game, owner, { type: "addGuest" });
  return { game, owner, guest: game.players.at(-1)! };
}

Deno.test("guests drive their own cars", () => {
  const { game, owner, guest } = withGuest();
  const starts = [owner.car.z, guest.car.z];
  for (let seq = 1; seq <= 60; seq++) {
    const guests = [{ id: guest.id, input: gas }];
    send(game, owner, { type: "input", seq, input: IDLE, guests });
    game.tick();
  }
  assert(Math.abs(owner.car.z - starts[0]) < 1);
  assert(guest.car.z > starts[1] + 5);
});

Deno.test("nobody can drive or remove somebody else's guest", () => {
  const { game, guest } = withGuest();
  const other = game.join()!;
  const guests = [{ id: guest.id, input: gas }];
  send(game, other, { type: "input", seq: 1, input: IDLE, guests });
  send(game, other, { type: "removeGuest", id: guest.id });
  game.tick();
  assertEquals(guest.input.throttle, 0);
  assert(game.players.includes(guest));
});

Deno.test("guests leave with whoever brought them, and are never the host", () => {
  const { game, owner, guest } = withGuest();
  const other = game.join()!;
  assertEquals(game.host, owner);
  game.leave(owner);
  assertEquals(game.players, [other]);
  assertEquals(game.host, other);
  assert(!game.players.includes(guest));
});

Deno.test("a room closes when someone leaves with their guests", () => {
  const rooms = new Rooms(() => new Game());
  const joined = rooms.join("seals", "Ann");
  assert(typeof joined === "object");
  joined.room.game.addGuest(joined.player);
  rooms.leave(joined.room, joined.player);
  assertEquals(rooms.all, []);
});

Deno.test("guests take the place of bots, up to a limit", () => {
  const game = sandbox();
  const owner = game.join()!;
  while (game.players.length < MAX_PLAYERS) game.addBot();
  for (let i = 0; i < MAX_GUESTS + 3; i++) {
    send(game, owner, { type: "addGuest" });
  }
  assertEquals(game.players.length, MAX_PLAYERS);
  const guests = game.players.filter((p) => p.owner === owner.id);
  assertEquals(guests.length, MAX_GUESTS);
});

Deno.test("a player with a guest can play rounds without bots", () => {
  const { game, owner, guest } = withGuest(new Game({ lobby: true }));
  send(game, owner, { type: "teams", count: 2 });
  send(game, owner, { type: "team", id: guest.id, team: 0 });
  assertEquals(guest.team, 0);
  send(game, owner, { type: "team", id: guest.id, team: 1 });
  send(game, owner, { type: "start" });
  assertEquals(game.round.phase, "playing");
});

Deno.test("inputs for every guest fit in a message, but no more", () => {
  const input = {
    throttle: -0.1234,
    steer: -0.1234,
    handbrake: false,
    fire: false,
    aim: { car: 7, right: -1.2345, up: -0.1234 },
  };
  const message = (count: number) =>
    encode({
      type: "input",
      seq: 1e6,
      input,
      guests: Array.from({ length: count }, (_, id) => ({ id, input })),
    });
  assertEquals(
    parseClientMessage(message(MAX_GUESTS)),
    JSON.parse(message(MAX_GUESTS)),
  );
  assertEquals(parseClientMessage(message(MAX_GUESTS + 1)), null);
  const broken = { type: "input", seq: 1, input, guests: [{ id: 1 }] };
  assertEquals(parseClientMessage(JSON.stringify(broken)), null);
});

Deno.test("guests' cars are predicted as exactly as our own", () => {
  const { game, owner, guest } = withGuest();
  const prediction = new Prediction(owner.id);
  const { spawned } = guest;
  const DELAY = 12;
  const sent: string[] = [];
  const predicted = new Map<number, number>();
  let compared = 0, worst = 0;
  // Not for so long that it slides into the sea, and comes back.
  for (let t = 0; t < 180; t++) {
    if (t % 2 === 0) {
      const [, snapshot] = game.snapshots().find(([p]) => p === owner)!;
      prediction.receive(JSON.parse(encode(snapshot)), 1);
    }
    const input = { ...gas, steer: Math.sin(t / 15) };
    const entry = prediction.tick(IDLE, [{ id: guest.id, input }])!;
    sent.push(encode({ type: "input", ...entry }));
    const car = prediction.racers.find((r) => r.id === guest.id)!.car;
    predicted.set(entry.seq, car.z);
    if (sent.length > DELAY) {
      game.receive(owner, parseClientMessage(sent.shift()!)!);
    }
    game.tick();
    const expected = predicted.get(owner.ack);
    if (owner.ack < 30 || expected === undefined) continue;
    compared++;
    assertEquals(guest.spawned, spawned);
    worst = Math.max(worst, Math.abs(expected - guest.car.z));
  }
  assertEquals(prediction.locals.map((r) => r.id), [owner.id, guest.id]);
  assert(compared > 100);
  assert(worst < 0.01, `off by ${worst} m`);
});
