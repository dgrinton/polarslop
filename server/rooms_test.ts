import { assert, assertEquals, assertNotEquals } from "@std/assert";
import { ownRoom, parseClientMessage } from "../shared/protocol.ts";
import { MAX_PLAYERS } from "../shared/track.ts";
import { Game } from "./game.ts";
import { MAX_ROOMS, MAX_ROOMS_EACH, Rooms } from "./rooms.ts";

function joined(rooms: Rooms, name: string) {
  const result = rooms.join(name, "");
  assert(typeof result === "object", `couldn't join: ${result}`);
  return result;
}

Deno.test("people with the same room name play together, others don't", () => {
  const rooms = new Rooms(() => new Game());
  const a = joined(rooms, "seals");
  const b = joined(rooms, "seals");
  const c = joined(rooms, "bears");
  assertEquals(a.room, b.room);
  assertEquals(a.room.game.players, [a.player, b.player]);
  assertEquals(c.room.game.players, [c.player]);
});

Deno.test("without a room name, you get a room of your own", () => {
  // Always picks the same words.
  const rooms = new Rooms(() => new Game(), () => 0);
  const [a, b] = [joined(rooms, ""), joined(rooms, "")];
  assert(a.room.name && b.room.name);
  assertNotEquals(a.room.name, b.room.name);
  // Others can join it by that name, just as it's written.
  const join = {
    type: "join" as const,
    name: "",
    room: b.room.name,
    private: false,
  };
  assertEquals(parseClientMessage(JSON.stringify(join)), join);
  assertEquals(joined(rooms, b.room.name).room, b.room);
});

Deno.test("a room closes when only bots are left", () => {
  const rooms = new Rooms(() => {
    const game = new Game();
    game.addBot();
    return game;
  });
  const a = joined(rooms, "seals");
  const b = joined(rooms, "seals");
  rooms.leave(a.room, a.player);
  assertEquals(rooms.all, [b.room]);
  rooms.leave(b.room, b.player);
  assertEquals(rooms.all, []);
  assertNotEquals(joined(rooms, "seals").room, a.room);
});

Deno.test("there's a limit to the players in a room, and to the rooms", () => {
  const rooms = new Rooms(() => new Game());
  for (let i = 0; i < MAX_PLAYERS; i++) joined(rooms, "seals");
  assertEquals(rooms.join("seals", ""), "room");
  for (let i = 1; i < MAX_ROOMS; i++) joined(rooms, "");
  assertEquals(rooms.join("bears", ""), "server");
  assertEquals(rooms.all.length, MAX_ROOMS);
});

Deno.test("room names are the same however they're typed", () => {
  for (const room of ["Dave's  Room", " daves-room ", "DAVES ROOM!"]) {
    const m = parseClientMessage(
      JSON.stringify({ type: "join", name: "", room }),
    );
    assertEquals(m, {
      type: "join",
      name: "",
      room: "daves-room",
      private: false,
    });
  }
});

Deno.test("one address can't open every room, but can still join others", () => {
  const rooms = new Rooms(() => new Game());
  for (let i = 0; i < MAX_ROOMS_EACH; i++) {
    assert(typeof rooms.join(`room-${i}`, "", "1.2.3.4") === "object");
  }
  assertEquals(rooms.join("another", "", "1.2.3.4"), "server");
  assert(typeof rooms.join("another", "", "5.6.7.8") === "object");
  assert(typeof rooms.join("another", "", "1.2.3.4") === "object");
});

Deno.test("the list has every room but the private ones, and only counts people", () => {
  const rooms = new Rooms(() => {
    const game = new Game();
    game.addBot();
    return game;
  });
  joined(rooms, "seals");
  joined(rooms, "seals");
  const secret = rooms.join("bears", "", "", true);
  assert(typeof secret === "object");
  // Whoever opened it chose, not those who join.
  joined(rooms, "bears");
  rooms.join("seals", "", "", true);
  assertEquals(rooms.listed, [{ room: "seals", players: 3, max: MAX_PLAYERS }]);
});

Deno.test("a room can be named after whoever opens it", () => {
  assertEquals(ownRoom("Dan"), "dans-room");
  assertEquals(ownRoom("James"), "james-room");
  assertEquals(ownRoom(" ! "), "");
});
