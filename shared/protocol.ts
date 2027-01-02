/** Messages between client and server, as JSON over a WebSocket. */
import type { BestLap, Laps } from "./laps.ts";
import { TRACK_NAMES, type TrackName } from "./track.ts";
import { type Weapon, WEAPON_NAMES } from "./weapons.ts";
import { MAX_GOAL, MAX_SUDDEN_DEATH, type Rounds } from "./scoring.ts";
import type { Aim, Input } from "./sim.ts";
import { type Effect, RULE_LIMITS, type Rules, type World } from "./world.ts";

export const MAX_NAME_LENGTH = 16;
/** How many teams there can be. 0 is everyone for themselves. */
export const TEAM_COUNTS = [0, 2, 3, 4];
export const MAX_ROOM_LENGTH = 24;

/** Browsers see up to 4 controllers, and someone can use the keyboard. */
export const MAX_GUESTS = 4;
/** Enough for the inputs of all of them. */
const MAX_MESSAGE_LENGTH = 2000;

/** What somebody playing on the sender's computer is doing. */
export interface GuestInput {
  id: number;
  input: Input;
}

export type ClientMessage =
  /**
   * Always first. The server makes up a name or a room if they're empty. If it
   * opens the room, private keeps it off the list of rooms.
   */
  | { type: "join"; name: string; room: string; private: boolean }
  /** One per client tick. seq goes up by one each time. */
  | { type: "input"; seq: number; input: Input; guests?: GuestInput[] }
  /** Someone else plays along on the sender's computer, or stops doing so. */
  | { type: "addGuest" }
  | { type: "removeGuest"; id: number }
  /** From the host of a room: start the game, or go back to the lobby. */
  | { type: "start" }
  | { type: "lobby" }
  /** Whether the sender has the menu open. It only pauses if they're the host. */
  | { type: "pause"; on: boolean }
  /** From the host too. */
  | { type: "addBot" }
  | { type: "removeBot"; id: number }
  /** From the host, in the lobby: points needed to win, or 0 for no end. */
  | { type: "goal"; points: number }
  /** From the host, in the lobby: rounds until sudden death, or 0 for never. */
  | { type: "suddenDeath"; rounds: number }
  /** From the host, in the lobby: how strong weapons or how big cars are. */
  | { type: "rule"; rule: keyof Rules; percent: number }
  /** From the host, in the lobby: where to play. */
  | { type: "track"; track: TrackName }
  /** From the host, in the lobby: whether the speedway is frozen over. */
  | { type: "icy"; on: boolean }
  /** From the host, in the lobby: swap left and right on the track, or not. */
  | { type: "mirror"; on: boolean }
  /** From the host, in the lobby: race in the dark, or not. */
  | { type: "night"; on: boolean }
  /** From the host, in the lobby: always wall in the ends, or leave it to chance. */
  | { type: "endWalls"; on: boolean }
  /** From the host, in the lobby: whether those who are out can fire missiles. */
  | { type: "deathMissiles"; on: boolean }
  /** From the host, in the lobby: whether a weapon can be in the boxes. */
  | { type: "allow"; weapon: Weapon; on: boolean }
  /** From the host, in the lobby: how good the bots are. */
  | { type: "difficulty"; level: Difficulty }
  /** From the host, in the lobby: play in this many teams, or 0 for none. */
  | { type: "teams"; count: number }
  /** In the lobby: join a team, or put a guest or, as the host, a bot in one. */
  | { type: "team"; id: number; team: number }
  /** For testing: clear the scores and start again. */
  | { type: "reset" }
  /** For testing: knock out the sender. */
  | { type: "kill" }
  /** For testing: launch a missile at the sender. */
  | { type: "missile" }
  /** For testing: arm the sender. */
  | { type: "weapon"; weapon: Weapon }
  /** Test explosion beside the sender's car. Only while waiting. */
  | { type: "boom" };

/** How good the bots are, from the easiest to the hardest. */
export const DIFFICULTIES = [1, 2, 3, 4] as const;
export type Difficulty = typeof DIFFICULTIES[number];
export const USUAL_DIFFICULTY: Difficulty = 3;

export interface Round {
  /**
   * lobby: nobody can drive until the host starts the game.
   * waiting: too few players, so drive freely and respawn.
   * playing: last car standing, starting with a countdown (World.locked).
   * over: a pause to show the winner.
   * finished: someone won the whole game. The host decides what's next.
   */
  phase: "lobby" | "waiting" | "playing" | "over" | "finished";
  /** Set when over, unless nobody won, or a team did. */
  winner: number | null;
  /** Set when over, if a team won. */
  winningTeam?: number;
  /** Set if they won the whole game with it. */
  isFinal?: boolean;
}

export interface Snapshot {
  type: "snapshot";
  /** The receiver's last input that is included in this state. */
  ack: number;
  world: World;
  round: Round;
  /** The host has the menu open, so nothing moves. */
  paused: boolean;
  /** Whoever is in charge of the room, or -1. */
  host: number;
  /** Points needed to win the game, by winning a round. 0 if it never ends. */
  goal: number;
  rounds: Rounds;
  /** Players see the track with left and right swapped. */
  mirror: boolean;
  /** It's dark, where it isn't already. Only for show. */
  night: boolean;
  /** The far sides of the yards have all their walls in every round. */
  endWalls: boolean;
  /** How good the bots are. */
  difficulty: Difficulty;
  /** Weapons that are never in the boxes. Without any left, there are no boxes. */
  banned: Weapon[];
  /** Points of each team. Empty when there are none. */
  teams: number[];
  /** Progress of the start line in use: one of STARTS. */
  start: number;
  /** Weapons waiting on the track. What's inside stays secret. */
  pickups: { id: number; x: number; y: number; z: number }[];
  /** Lap times of someone who's practising alone. Or else null. */
  laps: Laps | null;
  /** In the lobby, the best few for the chosen track, fastest first. */
  bestLaps: BestLap[];
  /** Effects since the previous snapshot. */
  effects: Effect[];
}

export type ServerMessage =
  /** debug: whether the messages that are for testing will work. */
  | {
    type: "welcome";
    id: number;
    room: string;
    private: boolean;
    debug: boolean;
  }
  | { type: "full"; what: "room" | "server" }
  | Snapshot;

/** Shorten numbers: a tenth of a millimetre is plenty. */
export function encode(message: ServerMessage | ClientMessage) {
  return JSON.stringify(
    message,
    (_, v) => typeof v === "number" ? Math.round(v * 1e4) / 1e4 : v,
  );
}

function parseAim(aim: unknown): Aim | null {
  const { car, right, up } = (aim ?? {}) as Partial<Aim>;
  return Number.isInteger(car) && Number.isFinite(right) && Number.isFinite(up)
    ? { car: car!, right: right!, up: up! }
    : null;
}

function parseInput(sent: unknown): Input | null {
  const { throttle, steer, handbrake, fire, aim } = (sent ?? {}) as Partial<
    Input
  >;
  if (!Number.isFinite(throttle) || !Number.isFinite(steer)) return null;
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  return {
    throttle: clamp(throttle!),
    steer: clamp(steer!),
    handbrake: handbrake === true,
    fire: fire === true,
    aim: parseAim(aim),
  };
}

function parseGuests(sent: unknown): GuestInput[] | null {
  if (!Array.isArray(sent) || sent.length > MAX_GUESTS) return null;
  const guests = sent.flatMap((guest) => {
    const input = parseInput(guest?.input);
    return input && Number.isInteger(guest.id) ? [{ id: guest.id, input }] : [];
  });
  return guests.length === sent.length ? guests : null;
}

/** On one line, without characters that are invisible or mess up the text. */
export function cleanName(name: string) {
  const visible = name.normalize("NFC").replace(/\s+/g, " ")
    .replace(/\p{C}/gu, "").trim();
  return [...visible].slice(0, MAX_NAME_LENGTH).join("").trim();
}

/** Lower case with dashes, so that it's easy to share and looks good in links. */
export function cleanRoom(room: string) {
  const plain = room.normalize("NFC").toLowerCase().trim()
    .replace(/\s+/g, "-").replace(/[^\p{L}\p{N}-]/gu, "");
  return [...plain].slice(0, MAX_ROOM_LENGTH).join("");
}

/** The room that's someone's own: "dans-room" for Dan. Empty without a name. */
export function ownRoom(name: string) {
  const plain = cleanRoom(name);
  return plain && cleanRoom(`${plain}${plain.endsWith("s") ? "" : "s"}-room`);
}

/** Messages with nothing else in them. */
const SIMPLE_TYPES = [
  "start",
  "lobby",
  "addBot",
  "addGuest",
  "reset",
  "kill",
  "missile",
  "boom",
];

/** Check a message from a client, which can't be trusted. */
export function parseClientMessage(data: unknown): ClientMessage | null {
  if (typeof data !== "string" || data.length > MAX_MESSAGE_LENGTH) {
    return null;
  }
  let m;
  try {
    m = JSON.parse(data);
  } catch {
    return null;
  }
  if (SIMPLE_TYPES.includes(m?.type)) return { type: m.type };
  if (m?.type === "goal") {
    return Number.isInteger(m.points) && m.points >= 0 && m.points <= MAX_GOAL
      ? { type: "goal", points: m.points }
      : null;
  }
  if (m?.type === "suddenDeath") {
    return Number.isInteger(m.rounds) && m.rounds >= 0 &&
        m.rounds <= MAX_SUDDEN_DEATH
      ? { type: "suddenDeath", rounds: m.rounds }
      : null;
  }
  if (m?.type === "rule") {
    if (!Object.hasOwn(RULE_LIMITS, m.rule)) return null;
    const [least, most] = RULE_LIMITS[m.rule as keyof Rules];
    return Number.isInteger(m.percent) && m.percent >= least &&
        m.percent <= most
      ? { type: "rule", rule: m.rule, percent: m.percent }
      : null;
  }
  if (m?.type === "mirror") {
    return typeof m.on === "boolean" ? { type: "mirror", on: m.on } : null;
  }
  if (m?.type === "night") {
    return typeof m.on === "boolean" ? { type: "night", on: m.on } : null;
  }
  if (m?.type === "icy") {
    return typeof m.on === "boolean" ? { type: "icy", on: m.on } : null;
  }
  if (m?.type === "pause") {
    return typeof m.on === "boolean" ? { type: "pause", on: m.on } : null;
  }
  if (m?.type === "track") {
    return TRACK_NAMES.includes(m.track)
      ? { type: "track", track: m.track }
      : null;
  }
  if (m?.type === "endWalls") {
    return typeof m.on === "boolean" ? { type: "endWalls", on: m.on } : null;
  }
  if (m?.type === "deathMissiles") {
    return typeof m.on === "boolean"
      ? { type: "deathMissiles", on: m.on }
      : null;
  }
  if (m?.type === "allow") {
    return WEAPON_NAMES.includes(m.weapon) && typeof m.on === "boolean"
      ? { type: "allow", weapon: m.weapon, on: m.on }
      : null;
  }
  if (m?.type === "difficulty") {
    return DIFFICULTIES.includes(m.level)
      ? { type: "difficulty", level: m.level }
      : null;
  }
  if (m?.type === "teams") {
    return TEAM_COUNTS.includes(m.count)
      ? { type: "teams", count: m.count }
      : null;
  }
  if (m?.type === "team") {
    return Number.isInteger(m.id) && Number.isInteger(m.team)
      ? { type: "team", id: m.id, team: m.team }
      : null;
  }
  if (m?.type === "weapon") {
    return WEAPON_NAMES.includes(m.weapon)
      ? { type: "weapon", weapon: m.weapon }
      : null;
  }
  if (m?.type === "removeBot") {
    return Number.isInteger(m.id) ? { type: "removeBot", id: m.id } : null;
  }
  if (m?.type === "removeGuest") {
    return Number.isInteger(m.id) ? { type: "removeGuest", id: m.id } : null;
  }
  if (m?.type === "join") {
    return typeof m.name === "string" && typeof m.room === "string"
      ? {
        type: "join",
        name: cleanName(m.name),
        room: cleanRoom(m.room),
        private: m.private === true,
      }
      : null;
  }
  if (m?.type !== "input" || !Number.isSafeInteger(m.seq)) return null;
  const input = parseInput(m.input);
  if (!input) return null;
  if (m.guests === undefined) return { type: "input", seq: m.seq, input };
  const guests = parseGuests(m.guests);
  return guests && { type: "input", seq: m.seq, input, guests };
}
