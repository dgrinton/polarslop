/** Messages between client and server, as JSON over a WebSocket. */
import type { Input } from "./sim.ts";
import type { Effect, World } from "./world.ts";

export type ClientMessage =
  /** One per client tick. seq goes up by one each time. */
  | { type: "input"; seq: number; input: Input }
  /** Back to the grid. Only while waiting. */
  | { type: "reset" }
  /** Test explosion beside the sender's car. Only while waiting. */
  | { type: "boom" };

export interface Round {
  /**
   * waiting: too few players, so drive freely and respawn.
   * playing: last car standing, starting with a countdown (World.locked).
   * over: a pause to show the winner.
   */
  phase: "waiting" | "playing" | "over";
  /** Set when over, unless nobody won. */
  winner: number | null;
}

export interface Snapshot {
  type: "snapshot";
  /** The receiver's last input that is included in this state. */
  ack: number;
  world: World;
  round: Round;
  /** Weapons waiting on the track. What's inside stays secret. */
  pickups: { id: number; x: number; z: number }[];
  /** Effects since the previous snapshot. */
  effects: Effect[];
}

export type ServerMessage =
  | { type: "welcome"; id: number }
  | { type: "full" }
  | Snapshot;

/** Shorten numbers: a tenth of a millimetre is plenty. */
export function encode(message: ServerMessage | ClientMessage) {
  return JSON.stringify(
    message,
    (_, v) => typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v,
  );
}

/** Check a message from a client, which can't be trusted. */
export function parseClientMessage(data: unknown): ClientMessage | null {
  if (typeof data !== "string" || data.length > 500) return null;
  let m;
  try {
    m = JSON.parse(data);
  } catch {
    return null;
  }
  if (m?.type === "reset" || m?.type === "boom") return { type: m.type };
  if (m?.type !== "input" || !Number.isSafeInteger(m.seq)) return null;
  const { throttle, steer, handbrake, fire } = m.input ?? {};
  if (!Number.isFinite(throttle) || !Number.isFinite(steer)) return null;
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return {
    type: "input",
    seq: m.seq,
    input: {
      throttle: clamp(throttle),
      steer: clamp(steer),
      handbrake: handbrake === true,
      fire: fire === true,
    },
  };
}
