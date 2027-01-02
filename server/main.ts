/**
 * Serves the client and runs the games.
 * Options: --host=0.0.0.0 (to allow other machines), --port=8000,
 * --bots=1 (how many a new room starts with), --laps=data/laps.json (where to
 * save the best laps, which otherwise last until it stops), --debug (let any
 * player reset the game, knock themselves out and so on)
 */
import {
  encode,
  parseClientMessage,
  type ServerMessage,
} from "../shared/protocol.ts";
import { DEFAULT_GOAL, DEFAULT_SUDDEN_DEATH } from "../shared/scoring.ts";
import { DT } from "../shared/sim.ts";
import { Game, type Player } from "./game.ts";
import { keepLaps } from "./lap_file.ts";
import { BestLaps } from "./laps.ts";
import { type Room, Rooms } from "./rooms.ts";

const TICKS_PER_SNAPSHOT = 2;
const MAX_CATCH_UP_TICKS = 10;
const MAX_CONNECTIONS = 300;
/** From one address, which a household can share. */
const MAX_CONNECTIONS_EACH = 24;
/** How long a client has to join a room. */
const JOIN_MS = 10_000;
/** Skip snapshots for a client whose connection has backed up this far. */
const MAX_BUFFERED_BYTES = 32_000;

const FILES: Record<string, [path: string, type: string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/main.js": ["dist/main.js", "text/javascript; charset=utf-8"],
};

/** The page, saying which version this is if the build could tell. */
async function readPage(path: string) {
  const version = await Deno.readTextFile("client/dist/version.txt")
    .catch(() => "");
  return (await Deno.readTextFile(path)).replace("{version}", version);
}

/** From all rooms. */
const bestLaps = new BestLaps();
const lapFile = option("laps", "");
if (lapFile) await keepLaps(bestLaps, lapFile);
else console.warn("Lap times won't be saved: that takes --laps=<file>");

const rooms = new Rooms(() => {
  const game = new Game({
    lobby: true,
    goal: DEFAULT_GOAL,
    suddenDeath: DEFAULT_SUDDEN_DEATH,
    debug: Deno.args.includes("--debug"),
    bestLaps,
  });
  for (let i = 0; i < Number(option("bots", "0")); i++) game.addBot();
  return game;
});
const sockets = new Map<Player, WebSocket>();
/** Addresses of all connections, including those that haven't joined a room. */
const connections: string[] = [];

function connect(socket: WebSocket, from: string) {
  const send = (m: ServerMessage) => socket.send(encode(m));
  let joined: { room: Room; player: Player } | null = null;
  connections.push(from);
  const tooLate = setTimeout(() => {
    if (!joined) socket.close();
  }, JOIN_MS);
  const report = (what: string, { room, player }: NonNullable<typeof joined>) =>
    console.log(
      `${room.name}: ${player.name} ${what} (${sockets.size} online)`,
    );

  function join(roomName: string, playerName: string, isPrivate: boolean) {
    const result = rooms.join(roomName, playerName, from, isPrivate);
    if (typeof result === "string") {
      send({ type: "full", what: result });
      socket.close();
      return;
    }
    joined = result;
    const { room, player } = joined;
    sockets.set(player, socket);
    const { debug } = room.game;
    send({
      type: "welcome",
      id: player.id,
      room: room.name,
      private: room.isPrivate,
      debug,
    });
    report("joined", joined);
  }
  socket.onmessage = (e) => {
    const message = parseClientMessage(e.data);
    if (!message) return;
    if (joined) joined.room.game.receive(joined.player, message);
    else if (message.type === "join") {
      join(message.room, message.name, message.private);
    }
  };
  socket.onclose = () => {
    connections.splice(connections.indexOf(from), 1);
    clearTimeout(tooLate);
    if (!joined) return;
    rooms.leave(joined.room, joined.player);
    sockets.delete(joined.player);
    report("left", joined);
  };
  socket.onerror = () => {}; // always followed by close
}

let nextTick = performance.now();
let ticks = 0;
function loop() {
  const now = performance.now();
  // After a long stall, skip the missed time instead of racing through it.
  nextTick = Math.max(nextTick, now - MAX_CATCH_UP_TICKS * DT * 1000);
  while (nextTick <= now) {
    for (const { game } of rooms.all) game.tick();
    nextTick += DT * 1000;
    if (++ticks % TICKS_PER_SNAPSHOT === 0) broadcast();
  }
  setTimeout(loop, Math.max(0, nextTick - performance.now()));
}

function broadcast() {
  const snapshots = rooms.all.flatMap(({ game }) => game.snapshots());
  for (const [player, snapshot] of snapshots) {
    const socket = sockets.get(player);
    if (socket?.readyState !== WebSocket.OPEN) continue;
    if (socket.bufferedAmount > MAX_BUFFERED_BYTES) continue;
    socket.send(encode(snapshot));
  }
}

function option(name: string, fallback: string) {
  const prefix = `--${name}=`;
  return Deno.args.find((a) => a.startsWith(prefix))?.slice(prefix.length) ??
    fallback;
}

Deno.serve({
  hostname: option("host", "127.0.0.1"),
  port: Number(option("port", "8000")),
}, async (req, info) => {
  const { pathname } = new URL(req.url);
  if (pathname === "/ws") {
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    // A proxy in front can say who's really there.
    const from = req.headers.get("x-client-ip") || info.remoteAddr.hostname;
    const theirs = connections.filter((c) => c === from).length;
    if (
      connections.length >= MAX_CONNECTIONS || theirs >= MAX_CONNECTIONS_EACH
    ) {
      return new Response("Too many connections", { status: 503 });
    }
    const { socket, response } = Deno.upgradeWebSocket(req, {
      idleTimeout: 10,
    });
    connect(socket, from);
    return response;
  }

  // For the slop bucket's page, which shows which rooms there are to join.
  if (pathname === "/rooms") {
    return Response.json(rooms.listed, {
      headers: { "cache-control": "no-store" },
    });
  }

  const file = FILES[pathname];
  if (!file) return new Response("Not found", { status: 404 });
  try {
    const path = `client/${file[0]}`;
    const body = pathname === "/"
      ? await readPage(path)
      : await Deno.readFile(path);
    return new Response(body, {
      headers: { "content-type": file[1], "cache-control": "no-store" },
    });
  } catch (e) {
    if (!(e instanceof Deno.errors.NotFound)) throw e;
    return new Response("Client not built yet: run `deno task build`", {
      status: 503,
    });
  }
});
loop();
