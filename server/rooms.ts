/** Separate games on one server. Each lasts for as long as someone's in it. */
import { MAX_PLAYERS } from "../shared/track.ts";
import { Game, type Player } from "./game.ts";

/** Every room takes some work each tick, played in or not. */
export const MAX_ROOMS = 20;
/** How many of them one address can open, so that nobody takes them all. */
export const MAX_ROOMS_EACH = 4;

const FIRST_WORDS = [
  "chilly",
  "frosty",
  "frozen",
  "icy",
  "nippy",
  "polar",
  "slippery",
  "snowy",
];
const SECOND_WORDS = [
  "bear",
  "fox",
  "moose",
  "owl",
  "penguin",
  "seal",
  "walrus",
  "yeti",
];

export interface Room {
  name: string;
  game: Game;
  /** The address of whoever opened it. */
  openedFrom: string;
  /** Not on the list. Anyone who knows its name can still join. */
  isPrivate: boolean;
}

export class Rooms {
  readonly #rooms = new Map<string, Room>();

  constructor(
    readonly createGame: () => Game,
    readonly random: () => number = Math.random,
  ) {}

  get all(): Room[] {
    return [...this.#rooms.values()];
  }

  /** The rooms to show everyone, and how many people are in them. */
  get listed() {
    return this.all.filter((r) => !r.isPrivate).map(({ name, game }) => ({
      room: name,
      players: game.players.filter((p) => !p.isBot).length,
      max: MAX_PLAYERS,
    }));
  }

  /**
   * Join a room, or open it if there isn't one by that name. Without a name,
   * it's a new room. If there's no space, says what is full.
   */
  join(
    name: string,
    playerName: string,
    from = "",
    isPrivate = false,
  ): { room: Room; player: Player } | "room" | "server" {
    let room = this.#rooms.get(name);
    if (!room) {
      const theirs = this.all.filter((r) => from && r.openedFrom === from);
      if (this.#rooms.size >= MAX_ROOMS || theirs.length >= MAX_ROOMS_EACH) {
        return "server";
      }
      room = {
        name: name || this.#unusedName(),
        game: this.createGame(),
        openedFrom: from,
        isPrivate,
      };
    }
    const player = room.game.join(playerName);
    if (!player) return "room";
    this.#rooms.set(room.name, room);
    return { room, player };
  }

  /** Closes the room behind the last person to leave. */
  leave(room: Room, player: Player) {
    room.game.leave(player);
    if (room.game.players.every((p) => p.bot)) this.#rooms.delete(room.name);
  }

  #unusedName() {
    const pick = (words: string[]) =>
      words[Math.floor(this.random() * words.length)];
    const base = `${pick(FIRST_WORDS)}-${pick(SECOND_WORDS)}`;
    let name = base;
    for (let i = 2; this.#rooms.has(name); i++) name = `${base}-${i}`;
    return name;
  }
}
