/** The authoritative game. Knows nothing about sockets or clocks. */
import type { ClientMessage, Round, Snapshot } from "../shared/protocol.ts";
import { IDLE, type Input, spawnCar, SUNK_Y } from "../shared/sim.ts";
import { MAX_PLAYERS, progressAt } from "../shared/track.ts";
import { explode, nextShotId } from "../shared/weapons.ts";
import {
  behindLeader,
  type Effect,
  isAlive,
  MAX_BEHIND,
  MAX_HEALTH,
  type Racer,
  stepWorld,
  type World,
} from "../shared/world.ts";
import { Bot } from "./bot.ts";
import { Pickups } from "./pickups.ts";

const COUNTDOWN_TICKS = 180;
const ROUND_OVER_TICKS = 240;
/** While waiting for a round, wrecked and fallen cars come back after this. */
const RESPAWN_TICKS = 90;

const MAX_QUEUE = 30;
/** Ticks without input before letting go of a player's controls. */
const STARVED_LIMIT = 30;
/** How often to check whether a player's inputs are queueing needlessly. */
const QUEUE_CHECK_TICKS = 120;

export interface Player extends Racer {
  queue: { seq: number; input: Input }[];
  received: number;
  ack: number;
  starved: number;
  shortestQueue: number;
  deadTicks: number;
  wantsReset: boolean;
  wantsBoom: boolean;
  /** Drives instead of the network, if set. */
  bot?: Bot;
}

interface Options {
  /** Rounds need this many cars, at least one of them driven by a person. */
  minPlayers?: number;
  pickups?: boolean;
  random?: () => number;
}

export class Game {
  world: World<Player> = {
    racers: [],
    shells: [],
    slicks: [],
    mines: [],
    locked: 0,
  };
  round: Round = { phase: "waiting", winner: null };
  #overTicks = 0;
  #tick = 0;
  #effects: Effect[] = [];
  readonly #minPlayers: number;
  readonly #random: () => number;
  readonly #pickups: Pickups | null;

  constructor(
    { minPlayers = 2, pickups = true, random = Math.random }: Options = {},
  ) {
    this.#minPlayers = minPlayers;
    this.#random = random;
    this.#pickups = pickups ? new Pickups(random) : null;
  }

  get pickups() {
    return this.#pickups?.available ?? [];
  }

  get players() {
    return this.world.racers;
  }

  /** Returns null when the game is full. */
  join(): Player | null {
    let id = 0;
    while (this.players.some((p) => p.id === id)) id++;
    if (id >= MAX_PLAYERS) return null;
    const player: Player = {
      id,
      car: spawnCar(id),
      input: { ...IDLE },
      health: MAX_HEALTH,
      weapon: null,
      ammo: 0,
      reload: 0,
      // Never repeats the ids of whoever had this place before.
      shots: this.#tick,
      oiled: 0,
      blind: 0,
      distance: 0,
      wins: 0,
      queue: [],
      received: 0,
      ack: 0,
      starved: 0,
      shortestQueue: Infinity,
      deadTicks: 0,
      wantsReset: false,
      wantsBoom: false,
    };
    player.distance = progressAt(player.car.x, player.car.z);
    if (this.round.phase !== "waiting") {
      // Watch until the next round.
      player.health = 0;
      player.car.y = SUNK_Y;
    }
    this.players.push(player);
    return player;
  }

  addBot() {
    const player = this.join();
    if (player) player.bot = new Bot(this.#random);
    return player;
  }

  leave(player: Player) {
    this.world.racers = this.players.filter((p) => p !== player);
  }

  receive(player: Player, message: ClientMessage) {
    if (message.type === "reset") player.wantsReset = true;
    else if (message.type === "boom") player.wantsBoom = true;
    else if (message.seq > player.received) {
      player.received = message.seq;
      player.queue.push({ seq: message.seq, input: message.input });
      if (player.queue.length > MAX_QUEUE) player.queue.shift();
    }
  }

  tick() {
    this.#tick++;
    this.#updateRound();
    for (const p of this.players) {
      if (p.bot) p.input = p.bot.drive(p, this.pickups);
      else this.#takeInput(p);
    }
    this.#effects.push(...stepWorld(this.world));
    if (this.round.phase === "playing") this.#dropStragglers();
    this.#pickups?.tick(this.players);
  }

  #updateRound() {
    if (this.round.phase === "waiting") {
      if (this.#canStart()) this.#startRound();
      else this.#runSandbox();
    } else if (this.round.phase === "playing") {
      const alive = this.players.filter(isAlive);
      // Don't make people wait for bots to finish each other off.
      if (alive.length > 1 && alive.some((p) => !p.bot)) return;
      const winner = alive.length === 1 ? alive[0] : null;
      if (winner) winner.wins++;
      this.round = { phase: "over", winner: winner?.id ?? null };
      this.#overTicks = ROUND_OVER_TICKS;
    } else if (--this.#overTicks <= 0) {
      if (this.#canStart()) this.#startRound();
      else {
        this.round = { phase: "waiting", winner: null };
        for (const p of this.players) this.#respawn(p);
      }
    }
  }

  /** Blow up any car that has fallen too far behind the leader. */
  #dropStragglers() {
    const stragglers = this.players.filter((p) =>
      isAlive(p) && behindLeader(this.world, p) > MAX_BEHIND
    );
    for (const p of stragglers) {
      const { x, z } = p.car;
      this.#effects.push(
        explode(this.world, { id: nextShotId(p), x, y: 0, z }),
      );
      p.health = 0;
    }
  }

  #canStart() {
    return this.players.length >= this.#minPlayers &&
      this.players.some((p) => !p.bot);
  }

  #startRound() {
    this.round = { phase: "playing", winner: null };
    this.world.shells = [];
    this.world.slicks = [];
    this.world.mines = [];
    this.#pickups?.reset();
    this.world.locked = COUNTDOWN_TICKS;
    for (const p of this.players) this.#respawn(p);
  }

  #runSandbox() {
    for (const p of this.players) {
      p.deadTicks = isAlive(p) ? 0 : p.deadTicks + 1;
      if (p.wantsReset || p.deadTicks > RESPAWN_TICKS) this.#respawn(p);
      if (p.wantsBoom) this.#boomBeside(p);
      p.wantsReset = p.wantsBoom = false;
    }
  }

  #respawn(p: Player) {
    p.car = spawnCar(p.id);
    p.health = MAX_HEALTH;
    p.weapon = null;
    p.ammo =
      p.reload =
      p.oiled =
      p.blind =
        0;
    p.deadTicks = 0;
    p.distance = progressAt(p.car.x, p.car.z);
    p.wantsReset = p.wantsBoom = false;
  }

  /**
   * Use exactly one input per tick, so nobody can speed up by sending more.
   * If none has arrived, the last one is held; the late input then stays
   * queued, which builds up just enough buffer to absorb network jitter.
   */
  #takeInput(p: Player) {
    p.shortestQueue = Math.min(p.shortestQueue, p.queue.length);
    if (this.#tick % QUEUE_CHECK_TICKS === 0) {
      // Never close to running dry: that buffer is only adding delay.
      if (p.shortestQueue > 1) p.queue.splice(0, p.shortestQueue - 1);
      p.shortestQueue = Infinity;
    }
    const next = p.queue.shift();
    if (next) {
      p.input = next.input;
      p.ack = next.seq;
      p.starved = 0;
    } else if (++p.starved > STARVED_LIMIT) {
      p.input = { ...IDLE };
    }
  }

  #boomBeside(p: Player) {
    const angle = this.#random() * Math.PI * 2;
    this.#effects.push(explode(this.world, {
      id: nextShotId(p),
      x: p.car.x + Math.sin(angle) * 2,
      y: 0,
      z: p.car.z + Math.cos(angle) * 2,
    }));
  }

  /** One snapshot per player, covering everything since the last call. */
  snapshots(): [Player, Snapshot][] {
    const world: World = {
      ...this.world,
      racers: this.players.map(publicState),
    };
    const effects = this.#effects;
    this.#effects = [];
    const { round, pickups } = this;
    return this.players.map((p) => [
      p,
      { type: "snapshot", ack: p.ack, world, round, pickups, effects },
    ]);
  }
}

/** Leaves out the server's own data about a player. */
function publicState(p: Player): Racer {
  const { id, car, input, health, distance, wins } = p;
  const { weapon, ammo, reload, shots, oiled, blind } = p;
  return {
    id,
    car,
    input,
    health,
    distance,
    wins,
    weapon,
    ammo,
    reload,
    shots,
    oiled,
    blind,
  };
}
