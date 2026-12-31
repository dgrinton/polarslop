/** The authoritative game. Knows nothing about sockets or clocks. */
import type { ClientMessage, Round, Snapshot } from "../shared/protocol.ts";
import {
  hasFallen,
  IDLE,
  type Input,
  isStranded,
  spawnCar,
  SUNK_Y,
} from "../shared/sim.ts";
import {
  isSuddenDeath,
  minPoints,
  pointsFor,
  type Rounds,
} from "../shared/scoring.ts";
import {
  ALL_WALLS,
  MAX_PLAYERS,
  nearestStart,
  progressAt,
  randomWalls,
  STARTS,
} from "../shared/track.ts";
import { explode, giveWeapon, nextShotId } from "../shared/weapons.ts";
import {
  COUNTDOWN_TICKS,
  type Effect,
  fromLeader,
  isAlive,
  leaderOf,
  MAX_BEHIND,
  MAX_HEALTH,
  MAX_IN_VIEW,
  type Racer,
  stepWorld,
  USUAL_RULES,
  type World,
} from "../shared/world.ts";
import { type Fave, spawnFave } from "../shared/fave.ts";
import { Bot } from "./bot.ts";
import { Pickups } from "./pickups.ts";

/** For players without a name. */
const DEFAULT_NAMES = [
  "Penguin",
  "Walrus",
  "Seal",
  "Moose",
  "Fox",
  "Owl",
  "Bear",
  "Yeti",
];

const ROUND_OVER_TICKS = 240;
/**
 * The last side left has to last this much longer to win. Otherwise everyone
 * went out more or less at once, and nobody wins.
 */
export const DRAW_TICKS = 60;
/** While waiting for a round, fallen and flipped cars come back after this. */
const RESPAWN_TICKS = 90;
/** With everyone left upside down for this long, nobody wins. */
export const STALEMATE_TICKS = 5 * 60;

/** Fave changes its mind about where to run after this many ticks, or so. */
const WANDER_TICKS: [least: number, most: number] = [30, 90];
/** How far from the leader it runs, at most. Nearer than it jumps from. */
const WANDER_RANGE = 14;

/** Mines and oil this close to a car's starting place are removed. */
const CLEAR_AROUND_START = 5;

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
  /** Place on the starting grid, from 0. Drawn at random for each round. */
  slot: number;
  wantsKill: boolean;
  wantsBoom: boolean;
  /** Drives instead of the network, if set. */
  bot?: Bot;
}

interface Options {
  /** Wait for the host to start the game, instead of starting by itself. */
  lobby?: boolean;
  goal?: number;
  suddenDeath?: number;
  /** Play on without any people, for a demo. */
  botsOnly?: boolean;
  /** Rounds need this many cars, at least one of them driven by a person. */
  minPlayers?: number;
  pickups?: boolean;
  /** Put up a random selection of the walls each round, instead of them all. */
  changeWalls?: boolean;
  random?: () => number;
  /** Let players use the controls that are meant for testing. */
  debug?: boolean;
  /** Let Fave loose each round, to begin with. The host can change that. */
  fave?: boolean;
}

export class Game {
  world: World<Player> = {
    racers: [],
    shells: [],
    slicks: [],
    mines: [],
    missiles: [],
    fave: null,
    walls: ALL_WALLS,
    rules: USUAL_RULES,
    locked: 0,
  };
  round: Round;
  /** Points needed to win the game, by winning a round. 0 if it never ends. */
  goal: number;
  /** Players see the track with left and right swapped. */
  mirror = false;
  /** Fave comes out each round. */
  hasFave: boolean;
  rounds: Rounds;
  /** Everyone who started the round. */
  #field: Player[] = [];
  /** Those of them who went out, in order. */
  #outs: Player[] = [];
  /** Points of each team. Empty when there are none. */
  teams: number[] = [];
  /** The start line in use. */
  start = STARTS[0];
  /** Where on the lap the leader is, or was when the last car went out. */
  #front = STARTS[0];
  #overTicks = 0;
  /** How long there has only been one side left. */
  #outlasted = 0;
  /** How long everyone left has been upside down. */
  #stalemate = 0;
  #wantsReset = false;
  /** Ticks until Fave next changes where it runs. */
  #wander = 0;
  /** Someone used the kill button, so let the round run on with one car. */
  #testing = false;
  #tick = 0;
  #effects: Effect[] = [];
  readonly debug: boolean;
  readonly #botsOnly: boolean;
  readonly #minPlayers: number;
  readonly #changeWalls: boolean;
  readonly #random: () => number;
  readonly #pickups: Pickups | null;

  constructor(
    {
      lobby = false,
      goal = 0,
      suddenDeath = 0,
      botsOnly = false,
      minPlayers = 2,
      pickups = true,
      changeWalls = true,
      random = Math.random,
      debug = false,
      fave = false,
    }: Options = {},
  ) {
    this.round = { phase: lobby ? "lobby" : "waiting", winner: null };
    this.goal = goal;
    this.rounds = { number: 0, suddenDeath };
    this.debug = debug;
    this.hasFave = fave;
    this.#botsOnly = botsOnly;
    this.#minPlayers = minPlayers;
    this.#changeWalls = changeWalls;
    this.#random = random;
    this.#pickups = pickups ? new Pickups(random) : null;
  }

  get pickups() {
    return this.#pickups?.available ?? [];
  }

  get players() {
    return this.world.racers;
  }

  /** The person who has been here longest. */
  get host(): Player | undefined {
    return this.players.find((p) => !p.isBot);
  }

  /** Takes a bot's place if need be. Returns null when full of people. */
  join(name = ""): Player | null {
    const bot = this.players.findLast((p) => p.isBot);
    if (bot && this.players.length >= MAX_PLAYERS) this.leave(bot);
    return this.#enter(name);
  }

  #enter(name: string): Player | null {
    let id = 0;
    while (this.players.some((p) => p.id === id)) id++;
    if (id >= MAX_PLAYERS) return null;
    let slot = 0;
    while (this.players.some((p) => p.slot === slot)) slot++;
    const player: Player = {
      id,
      name: name || DEFAULT_NAMES[id],
      isBot: false,
      team: this.#smallestTeam(),
      slot,
      car: this.#newCar(slot),
      input: { ...IDLE },
      health: MAX_HEALTH,
      weapon: null,
      ammo: 0,
      reload: 0,
      charge: 0,
      // Never repeats the ids of whoever had this place before.
      shots: this.#tick,
      oiled: 0,
      spilling: 0,
      tipped: 0,
      blind: 0,
      target: null,
      lock: 0,
      launching: 0,
      revving: 0,
      boost: 0,
      distance: 0,
      spawned: this.#tick,
      points: 0,
      gained: 0,
      queue: [],
      received: 0,
      ack: 0,
      starved: 0,
      shortestQueue: Infinity,
      deadTicks: 0,
      wantsKill: false,
      wantsBoom: false,
    };
    player.distance = progressAt(player.car.x, player.car.z);
    if (["playing", "over", "finished"].includes(this.round.phase)) {
      // Watch until the next round.
      player.health = 0;
      player.car.y = SUNK_Y;
    }
    this.players.push(player);
    return player;
  }

  /** The first of those with the fewest players, if there are teams. */
  #smallestTeam() {
    if (this.teams.length === 0) return null;
    const sizes = this.teams.map((_, team) =>
      this.players.filter((p) => p.team === team).length
    );
    return sizes.indexOf(Math.min(...sizes));
  }

  /** Split everyone evenly. */
  #setTeams(count: number) {
    this.teams = Array(count).fill(0);
    this.players.forEach((p, i) => p.team = count > 0 ? i % count : null);
  }

  addBot() {
    const player = this.#enter("");
    if (player) {
      player.bot = new Bot(this.#random);
      player.isBot = true;
      player.name += " bot";
    }
    return player;
  }

  leave(player: Player) {
    this.world.racers = this.players.filter((p) => p !== player);
  }

  receive(player: Player, message: ClientMessage) {
    if (message.type === "input") {
      if (message.seq <= player.received) return;
      player.received = message.seq;
      player.queue.push({ seq: message.seq, input: message.input });
      if (player.queue.length > MAX_QUEUE) player.queue.shift();
    } else if (message.type === "join") return;
    else if (message.type === "addBot") {
      if (player === this.host) this.addBot();
    } else if (message.type === "removeBot") {
      const bot = this.players.find((p) => p.isBot && p.id === message.id);
      if (bot && player === this.host) this.leave(bot);
    } else if (message.type === "goal") {
      if (player === this.host && this.round.phase === "lobby") {
        this.goal = message.points;
      }
    } else if (message.type === "suddenDeath") {
      if (player === this.host && this.round.phase === "lobby") {
        this.rounds.suddenDeath = message.rounds;
      }
    } else if (message.type === "rule") {
      if (player === this.host && this.round.phase === "lobby") {
        const { rule, percent } = message;
        this.world.rules = { ...this.world.rules, [rule]: percent };
        if (rule === "size") this.#lineUp();
      }
    } else if (message.type === "mirror") {
      if (player === this.host && this.round.phase === "lobby") {
        this.mirror = message.on;
      }
    } else if (message.type === "fave") {
      if (player === this.host && this.round.phase === "lobby") {
        this.hasFave = message.on;
      }
    } else if (message.type === "teams") {
      if (player === this.host && this.round.phase === "lobby") {
        this.#setTeams(message.count);
      }
    } else if (message.type === "team") {
      const { id, team } = message;
      const member = this.players.find((p) => p.id === id);
      const allowed = member === player ||
        member?.isBot && player === this.host;
      if (member && allowed && this.round.phase === "lobby") {
        if (team >= 0 && team < this.teams.length) member.team = team;
      }
    } else if (message.type === "lobby") {
      if (player === this.host) this.#openLobby();
    } else if (message.type === "start") {
      if (player === this.host) this.play();
    } else if (!this.debug || this.#isStopped) return;
    else if (message.type === "reset") this.#wantsReset = true;
    else if (message.type === "kill") player.wantsKill = true;
    else if (message.type === "missile") {
      if (isAlive(player) && this.world.locked === 0) {
        // As if they had fired at themselves, with the countdown nearly done.
        player.target = player.id;
        player.launching = 1;
      }
    } else if (message.type === "weapon") {
      if (!isAlive(player)) return;
      giveWeapon(player, message.weapon);
      player.reload = 0;
    } else player.wantsBoom = true;
  }

  /** Start the game, or another one after it's finished. */
  play() {
    if (this.#isStopped) this.#reset();
  }

  /** Before and after the game, nobody can drive. */
  get #isStopped() {
    return this.round.phase === "lobby" || this.round.phase === "finished";
  }

  tick() {
    this.#tick++;
    if (this.#wantsReset) this.#reset();
    this.#updateRound();
    for (const p of this.players) {
      if (this.#isStopped) {
        this.#takeInput(p);
        p.input = { ...IDLE };
      } else if (p.bot) p.input = p.bot.drive(p, this.pickups, this.world);
      else this.#takeInput(p);
    }
    if (this.world.fave) this.#wanderFave(this.world.fave);
    this.#effects.push(...stepWorld(this.world));
    if (this.round.phase === "playing") this.#dropStragglers();
    this.#pickups?.tick(this.players);
    // The camera follows the leader too, so this is where everyone's looking.
    const first = leaderOf(this.world);
    if (first) this.#front = progressAt(first.car.x, first.car.z);
  }

  #openLobby() {
    this.round = { phase: "lobby", winner: null };
    this.#clear();
    this.#lineUp();
  }

  /** Nothing left on the track, and back to the first round and start line. */
  #clear() {
    this.rounds.number = 0;
    this.#wantsReset = false;
    this.world.slicks = [];
    this.world.mines = [];
    this.#front = STARTS[0];
  }

  /** Start again from the beginning. */
  #reset() {
    this.#clear();
    for (const p of this.players) p.points = p.gained = 0;
    this.teams.fill(0);
    if (this.#canStart()) this.#startRound();
    else {
      this.round = { phase: "waiting", winner: null };
      this.#lineUp();
    }
  }

  /**
   * Everyone onto the grid nearest to the action, unarmed, and nothing in the
   * air. Mines and oil stay.
   */
  #lineUp() {
    this.start = nearestStart(this.#front);
    Object.assign(this.world, {
      shells: [],
      missiles: [],
      fave: null,
      locked: 0,
    });
    this.#pickups?.reset();
    this.#testing = false;
    this.#stalemate = 0;
    this.#drawSlots();
    for (const p of this.players) this.#respawn(p);
  }

  /** Give out the front places on the grid in a random order. */
  #drawSlots() {
    const slots = this.players.map((_, i) => i);
    for (const p of this.players) {
      const pick = Math.floor(this.#random() * slots.length);
      [p.slot] = slots.splice(pick, 1);
    }
  }

  #updateRound() {
    if (this.#isStopped) return;
    if (this.round.phase === "waiting") {
      if (this.#canStart()) this.#startRound();
      else this.#runSandbox();
    } else if (this.round.phase === "playing") {
      for (const p of this.players) {
        if (p.wantsKill && isAlive(p)) {
          p.health = 0;
          this.#testing = true;
        }
        p.wantsKill = p.wantsBoom = false;
      }
      this.#noteOuts();
      const alive = this.players.filter(isAlive);
      const enough = this.#testing ? 1 : 2;
      const sides = countSides(alive);
      const isStalemate = sides > 1 && this.#stalemate >= STALEMATE_TICKS;
      if (sides >= enough && this.#hasAudience && !isStalemate) return;
      if (sides === 1 && this.#hasAudience) {
        // On their way down to the sea, they haven't made it yet.
        const isFalling = alive.every((p) => hasFallen(p.car));
        if (++this.#outlasted < DRAW_TICKS || isFalling) return;
      }
      this.#finishRound(sides === 1 ? alive[0] : null);
      this.#overTicks = ROUND_OVER_TICKS;
    } else if (--this.#overTicks <= 0) {
      if (this.round.isFinal) this.round = { ...this.round, phase: "finished" };
      else if (this.#canStart()) this.#startRound();
      else {
        this.round = { phase: "waiting", winner: null };
        this.#lineUp();
      }
    }
  }

  /**
   * Blow up any car that is too far from the leader. On its roof
   * there's no catching up, so then it's as soon as it's off the screen.
   * But when that's all of them, nobody should win by being the last to go.
   */
  #dropStragglers() {
    const alive = this.players.filter(isAlive);
    const stuck = alive.length > 1 && alive.every((p) => isStranded(p.car));
    this.#stalemate = stuck ? this.#stalemate + 1 : 0;
    if (stuck) return;
    const stragglers = alive.filter((p) =>
      fromLeader(this.world, p) >
        (isStranded(p.car) ? MAX_IN_VIEW : MAX_BEHIND)
    );
    for (const p of stragglers) {
      const { x, z } = p.car;
      this.#effects.push(
        explode(this.world, { id: nextShotId(p), x, y: 0, z }),
      );
      p.health = 0;
    }
  }

  /** Given one of the survivors, if they're all on the same side. */
  #finishRound(winner: Player | null) {
    this.round = { phase: "over", winner: null };
    for (const p of this.players) p.gained = 0;
    // When nobody wins, nobody loses either.
    if (!winner) return;
    this.#givePoints();
    const { team } = winner;
    if (team === null) {
      this.round.winner = winner.id;
    } else this.round.winningTeam = team;
    // Having enough points isn't enough: it takes winning a round.
    const points = team === null ? winner.points : this.teams[team];
    if (this.goal > 0 && points >= this.goal) this.round.isFinal = true;
  }

  /** Remember who went out. If it was at once, those behind went first. */
  #noteOuts() {
    const outs = this.#field.filter((p) =>
      !this.#outs.includes(p) && !(isAlive(p) && this.players.includes(p))
    );
    this.#outs.push(...outs.sort((a, b) => a.distance - b.distance));
  }

  /** For everyone's place in the round, and to their team as well. */
  #givePoints() {
    const left = this.#field.filter((p) => !this.#outs.includes(p))
      .sort((a, b) => a.distance - b.distance);
    const places = [...this.#outs, ...left].reverse();
    const isSudden = isSuddenDeath(this.rounds);
    pointsFor(places.length).forEach((points, place) => {
      const p = places[place];
      const least = isSudden ? 0 : minPoints(this.goal) - p.points;
      p.gained = Math.max(points, least);
      p.points += p.gained;
      if (p.team !== null) this.teams[p.team] += p.gained;
    });
  }

  #canStart() {
    return this.players.length >= this.#minPlayers &&
      (this.teams.length === 0 || countSides(this.players) > 1) &&
      this.#hasAudience;
  }

  /** Bots don't play for nobody, unless they've been told to. */
  get #hasAudience() {
    return this.#botsOnly || this.players.some((p) => !p.bot);
  }

  #startRound() {
    this.round = { phase: "playing", winner: null };
    this.rounds.number++;
    this.#field = [...this.players];
    this.#outs = [];
    this.#outlasted = 0;
    this.#lineUp();
    if (this.#changeWalls) this.world.walls = randomWalls(this.#random);
    this.world.locked = COUNTDOWN_TICKS;
    this.world.fave = this.hasFave ? spawnFave(this.start) : null;
    this.#wander = 0;
  }

  /** Now and then, pick somewhere else near the leader for Fave to run to. */
  #wanderFave(fave: Fave) {
    if (--this.#wander > 0) return;
    const [least, most] = WANDER_TICKS;
    this.#wander = least + Math.floor(this.#random() * (most - least));
    const angle = this.#random() * 2 * Math.PI;
    const out = this.#random() * WANDER_RANGE;
    fave.aside = { x: Math.sin(angle) * out, z: Math.cos(angle) * out };
  }

  #runSandbox() {
    for (const p of this.players) {
      const stuck = !isAlive(p) || isStranded(p.car);
      p.deadTicks = stuck ? p.deadTicks + 1 : 0;
      if (p.wantsKill) p.health = 0;
      if (p.deadTicks > RESPAWN_TICKS) this.#respawn(p);
      if (p.wantsBoom) this.#boomBeside(p);
      p.wantsKill = p.wantsBoom = false;
    }
  }

  #newCar(slot: number) {
    return spawnCar(slot, this.start, this.world.rules.size / 100);
  }

  #respawn(p: Player) {
    p.car = this.#newCar(p.slot);
    p.spawned = this.#tick;
    const { x, z } = p.car;
    const clear = (hazard: { x: number; z: number }) =>
      Math.hypot(hazard.x - x, hazard.z - z) > CLEAR_AROUND_START;
    this.world.slicks = this.world.slicks.filter(clear);
    this.world.mines = this.world.mines.filter(clear);
    p.health = MAX_HEALTH;
    p.weapon = null;
    p.ammo =
      p.reload =
      p.charge =
      p.oiled =
      p.blind =
        0;
    p.deadTicks = 0;
    p.distance = progressAt(p.car.x, p.car.z);
    p.wantsKill = p.wantsBoom = false;
    p.target = null;
    p.lock = 0;
    p.launching = 0;
    p.spilling = 0;
    p.tipped = 0;
    p.revving = 0;
    p.boost = 0;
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
    const { round, goal, rounds, mirror, hasFave, teams, start, pickups } =
      this;
    const host = this.host?.id ?? -1;
    return this.players.map((p) => [
      p,
      {
        type: "snapshot",
        ack: p.ack,
        world,
        round,
        host,
        goal,
        rounds: { ...rounds },
        mirror,
        hasFave,
        teams,
        start,
        pickups,
        effects,
      },
    ]);
  }
}

/** Teams, and people who are on their own. */
const countSides = (players: Player[]) =>
  new Set(players.map((p) => p.team === null ? `car ${p.id}` : p.team)).size;

/** Leaves out the server's own data about a player. */
function publicState(p: Player): Racer {
  const { id, name, isBot, team, car, input, health, distance } = p;
  const { points, gained } = p;
  const {
    weapon,
    ammo,
    reload,
    charge,
    shots,
    oiled,
    spilling,
    tipped,
    blind,
  } = p;
  const { target, lock, launching, revving, boost, spawned } = p;
  return {
    id,
    name,
    isBot,
    team,
    car,
    input,
    health,
    distance,
    points,
    gained,
    weapon,
    ammo,
    reload,
    charge,
    shots,
    oiled,
    spilling,
    tipped,
    blind,
    target,
    lock,
    launching,
    revving,
    boost,
    spawned,
  };
}
