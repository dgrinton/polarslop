import {
  type ClientMessage,
  encode,
  type ServerMessage,
} from "../shared/protocol.ts";

const RECONNECT_MS = 1000;

/** Fake a bad connection with ?lag=100&jitter=30 (milliseconds, round trip). */
const query = new URLSearchParams(location.search);
const milliseconds = (name: string) =>
  Math.max(0, Number(query.get(name)) || 0);
const lag = milliseconds("lag");
const jitter = milliseconds("jitter");

/** Delays calls by half the fake round trip, keeping them in order. */
function delayLine() {
  let lastDue = 0;
  return (deliver: () => void) => {
    if (lag + jitter === 0) return deliver();
    const now = performance.now();
    lastDue = Math.max(lastDue, now + (lag + Math.random() * jitter) / 2);
    setTimeout(deliver, lastDue - now);
  };
}

/** Connects, and keeps reconnecting. Returns a function to send messages. */
export function connect(
  onMessage: (m: ServerMessage) => void,
  onDisconnect: () => void,
) {
  let socket: WebSocket;
  const outgoing = delayLine();

  function open() {
    const scheme = location.protocol === "https:" ? "wss" : "ws";
    const current = new WebSocket(`${scheme}://${location.host}/ws`);
    const incoming = delayLine();
    current.onmessage = (e) =>
      incoming(() => {
        if (current === socket) onMessage(JSON.parse(e.data));
      });
    current.onclose = () =>
      incoming(() => {
        onDisconnect();
        setTimeout(open, RECONNECT_MS);
      });
    socket = current;
  }
  open();

  return (message: ClientMessage) => {
    const target = socket;
    outgoing(() => {
      if (target.readyState === WebSocket.OPEN) target.send(encode(message));
    });
  };
}
