/**
 * Serves the client and runs the game.
 * Options: --host=0.0.0.0 (to allow other machines), --port=8000,
 * --bots=1 (test cars that drive themselves), --debug (let any player reset the
 * game, knock themselves out and so on)
 */
import {
  encode,
  parseClientMessage,
  type ServerMessage,
} from "../shared/protocol.ts";
import { DT } from "../shared/sim.ts";
import { Game, type Player } from "./game.ts";

const TICKS_PER_SNAPSHOT = 2;
const MAX_CATCH_UP_TICKS = 10;
/** Skip snapshots for a client whose connection has backed up this far. */
const MAX_BUFFERED_BYTES = 32_000;

const FILES: Record<string, [path: string, type: string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/main.js": ["dist/main.js", "text/javascript; charset=utf-8"],
};

const game = new Game({ debug: Deno.args.includes("--debug") });
const sockets = new Map<Player, WebSocket>();

function connect(socket: WebSocket) {
  const send = (m: ServerMessage) => socket.send(encode(m));
  let player: Player | null = null;
  const join = (name: string) => {
    player = game.join(name);
    if (!player) {
      send({ type: "full" });
      socket.close();
      return;
    }
    sockets.set(player, socket);
    send({ type: "welcome", id: player.id, debug: game.debug });
    console.log(`Player ${player.id} joined (${sockets.size} playing)`);
  };
  socket.onmessage = (e) => {
    const message = parseClientMessage(e.data);
    if (player && message) game.receive(player, message);
    else if (message?.type === "join") join(message.name);
  };
  socket.onclose = () => {
    if (!player) return;
    game.leave(player);
    sockets.delete(player);
    console.log(`Player ${player.id} left (${sockets.size} playing)`);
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
    game.tick();
    nextTick += DT * 1000;
    if (++ticks % TICKS_PER_SNAPSHOT === 0) broadcast();
  }
  setTimeout(loop, Math.max(0, nextTick - performance.now()));
}

function broadcast() {
  for (const [player, snapshot] of game.snapshots()) {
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

for (let i = 0; i < Number(option("bots", "0")); i++) game.addBot();

Deno.serve({
  hostname: option("host", "127.0.0.1"),
  port: Number(option("port", "8000")),
}, async (req) => {
  const { pathname } = new URL(req.url);
  if (pathname === "/ws") {
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket", { status: 426 });
    }
    const { socket, response } = Deno.upgradeWebSocket(req, {
      idleTimeout: 10,
    });
    connect(socket);
    return response;
  }

  const file = FILES[pathname];
  if (!file) return new Response("Not found", { status: 404 });
  try {
    const body = await Deno.readFile(`client/${file[0]}`);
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
