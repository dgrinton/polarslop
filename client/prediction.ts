/**
 * Hides network delay. The client runs the same simulation as the server, for
 * every car, slightly ahead of it. When a snapshot arrives we rewind to it and
 * replay our inputs the server hasn't used yet, assuming the other drivers
 * hold their controls still. Whatever changed as a result is blended in.
 */
// @ts-types="@types/three"
import { Euler, Quaternion } from "three";
import type { GuestInput, Snapshot } from "../shared/protocol.ts";
import type { Car, Input } from "../shared/sim.ts";
import { ALL_WALLS } from "../shared/track.ts";
import {
  type Effect,
  type Racer,
  stepWorld,
  USUAL_RULES,
  type World,
} from "../shared/world.ts";

type Place = { x: number; y: number; z: number };
/** Only missiles have a heading. */
type Shot = Place & { id: number; heading?: number };

export type Pose = Pick<
  Car,
  "x" | "y" | "z" | "heading" | "pitch" | "roll" | "size"
>;

const POSITIONS = ["x", "y", "z"] as const;

/** Corrections fade at this rate per second... */
const SMOOTHING = 10;
/** ...unless the car respawned or blinked, or is further off than this. */
const TELEPORT_DISTANCE = 10;
/** With this many ticks unanswered (2 s), stop and wait for the server. */
const MAX_PENDING = 120;

/** An effect this close to where we showed it needn't be shown again. */
const SAME_EFFECT_DISTANCE = 4;
const REMEMBERED_EFFECTS = 300;

/** Changes when a car is suddenly somewhere else, rather than driving there. */
const jumpsOf = ({ spawned, blinks }: Racer) => `${spawned} ${blinks}`;

/** What to add to a predicted pose. */
interface Correction {
  x: number;
  y: number;
  z: number;
  turn: Quaternion;
}

/** The shorter way round. */
const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Moves places back by as far as something went in its last tick. */
function stepBack(now: Place, last: Place, before: Place): Place {
  const [x, y, z] = POSITIONS.map((k) => now[k] - (last[k] - before[k]));
  return { x, y, z };
}

// Angles can't be blended one by one: they jump about when a car tumbles.
const facing = ({ heading, pitch, roll }: Pose) =>
  new Quaternion().setFromEuler(new Euler(pitch, heading, roll, "YXZ"));
const NO_TURN = new Quaternion();

export class Prediction {
  world: World = {
    racers: [],
    shells: [],
    slicks: [],
    mines: [],
    missiles: [],
    faves: [],
    snakes: [],
    balls: [],
    track: "wharf",
    icy: false,
    walls: ALL_WALLS,
    rules: USUAL_RULES,
    deathMissiles: true,
    locked: 0,
  };
  /** Our inputs that the server hasn't acknowledged. */
  pending: { seq: number; input: Input; guests?: GuestInput[] }[] = [];
  /** Cars that jumped to a new place. The camera clears this. */
  teleported = new Set<number>();

  #seq = 0;
  #previous = new Map<number, Car>();
  /** Shells, missiles, Faves, snakes and balls, a tick ago. */
  #previousShots = new Map<number, Shot>();
  /** Effects already handed out, and those still to be. */
  #seenEffects = new Map<number, Effect>();
  #newEffects: Effect[] = [];
  /** Shown minus predicted pose, on its way to zero. */
  #errors = new Map<number, Correction>();
  /** The same for shells and missiles. */
  #shotErrors = new Map<number, Required<Shot>>();

  constructor(readonly id: number) {}

  get racers() {
    return this.world.racers;
  }

  get me() {
    return this.racers.find((r) => r.id === this.id);
  }

  /** Everyone playing on this computer: us, and then any guests. */
  get locals() {
    const { me } = this;
    return me ? [me, ...this.racers.filter((r) => r.owner === this.id)] : [];
  }

  /**
   * Ticks left of being blinded by a flashbang. Those who are only watching see
   * what the cars do.
   */
  get blind() {
    return this.me?.blind ?? Math.max(0, ...this.racers.map((r) => r.blind));
  }

  /** Advance one tick. Returns what to send, or null if we have to wait. */
  tick(input: Input, guests: GuestInput[] = []) {
    if (!this.me || this.pending.length >= MAX_PENDING) return null;
    const entry = {
      seq: ++this.#seq,
      input,
      ...(guests.length > 0 ? { guests } : {}),
    };
    this.pending.push(entry);
    // Not in replays, or it would count again in every one.
    for (const id of this.#step(entry)) this.teleported.add(id);
    return entry;
  }

  /** Returns the cars that jumped. */
  #step({ input, guests = [] }: Prediction["pending"][number]) {
    this.#rememberPlaces();
    const jumps = this.#jumps();
    this.me!.input = input;
    for (const guest of guests) {
      const racer = this.racers.find((r) => r.id === guest.id);
      if (racer?.owner === this.id) racer.input = guest.input;
    }
    this.#addEffects(stepWorld(this.world));
    return this.#cutJumps(jumps);
  }

  #jumps() {
    return new Map(this.racers.map((r) => [r.id, jumpsOf(r)]));
  }

  /** Don't slide cars that jumped since then to their new places. */
  #cutJumps(before: Map<number, string>) {
    const jumped = this.racers.filter((r) => jumpsOf(r) !== before.get(r.id))
      .map((r) => r.id);
    for (const id of jumped) this.#previous.delete(id);
    return jumped;
  }

  /** Call before a tick, to draw what's in between. */
  #rememberPlaces() {
    this.#previous = new Map(this.racers.map((r) => [r.id, { ...r.car }]));
    this.#previousShots = new Map(this.#shots.map((s) => [s.id, { ...s }]));
  }

  /** Faves, snakes and balls move like them too, as far as drawing them goes. */
  get #shots(): Shot[] {
    const { shells, missiles, faves, snakes, balls } = this.world;
    return [...shells, ...missiles, ...faves, ...snakes, ...balls];
  }

  /**
   * When a snapshot answers all our inputs, there's nothing to replay, and so no
   * tick before it to draw things from. Without one they'd be shown up to a tick
   * too early, and then stop until the next. So go by how they moved until now.
   */
  #guessPlaces(before: World, shots: Shot[]) {
    const cars = new Map<number, Car>();
    for (const racer of this.racers) {
      const { id, car } = racer;
      const last = before.racers.find((r) => r.id === id);
      const previous = this.#previous.get(id);
      if (!last || !previous || jumpsOf(last) !== jumpsOf(racer)) continue;
      cars.set(id, { ...previous, ...stepBack(car, last.car, previous) });
    }
    const places = new Map<number, Shot>();
    for (const shot of this.#shots) {
      const last = shots.find((s) => s.id === shot.id);
      const previous = this.#previousShots.get(shot.id);
      if (!last || !previous) continue;
      places.set(shot.id, { ...previous, ...stepBack(shot, last, previous) });
    }
    this.#previous = cars;
    this.#previousShots = places;
  }

  /**
   * We predict effects, meet them again in every replay, and finally hear
   * about them from the server. Show each one once, unless we were wrong.
   */
  #addEffects(effects: Effect[]) {
    for (const effect of effects) {
      const seen = this.#seenEffects.get(effect.id);
      if (
        seen &&
        Math.hypot(seen.x - effect.x, seen.z - effect.z) < SAME_EFFECT_DISTANCE
      ) continue;
      this.#seenEffects.set(effect.id, effect);
      this.#newEffects.push(effect);
      if (this.#seenEffects.size > REMEMBERED_EFFECTS) {
        this.#seenEffects.delete(this.#seenEffects.keys().next().value!);
      }
    }
  }

  /** Effects to show, each returned once. */
  takeEffects() {
    const effects = this.#newEffects;
    this.#newEffects = [];
    return effects;
  }

  /** alpha: how far the display is between the last two ticks, 0 to 1. */
  receive(snapshot: Snapshot, alpha: number) {
    const shown = new Map(
      this.racers.map((r) => [r.id, this.pose(r.id, alpha)]),
    );
    const jumps = this.#jumps();
    const lastWorld = this.world;
    const lastShots = this.#shots;
    const shownShots = this.inFlight(lastShots, alpha);
    this.world = snapshot.world;
    this.#addEffects(snapshot.effects);
    this.#errors.clear();
    this.#shotErrors.clear();
    this.pending = this.pending.filter((p) => p.seq > snapshot.ack);
    if (!this.me || this.pending.length === 0) {
      this.#guessPlaces(lastWorld, lastShots);
    } else for (const entry of this.pending) this.#step(entry);

    for (const racer of this.racers) {
      const { id } = racer;
      const before = shown.get(id);
      if (!before) continue;
      const after = this.pose(id, alpha);
      const error = {
        x: before.x - after.x,
        y: before.y - after.y,
        z: before.z - after.z,
        turn: facing(before).multiply(facing(after).invert()),
      };
      if (
        jumpsOf(racer) === jumps.get(id) &&
        Math.hypot(error.x, error.y, error.z) < TELEPORT_DISTANCE
      ) {
        this.#errors.set(id, error);
      } else this.teleported.add(id);
    }
    for (const after of this.inFlight(this.#shots, alpha)) {
      const before = shownShots.find((s) => s.id === after.id);
      if (!before) continue;
      const [x, y, z] = POSITIONS.map((k) => before[k] - after[k]);
      if (Math.hypot(x, y, z) >= TELEPORT_DISTANCE) continue;
      const heading = wrap((before.heading ?? 0) - (after.heading ?? 0));
      this.#shotErrors.set(after.id, { id: after.id, x, y, z, heading });
    }
  }

  /**
   * Show a game that runs right here, instead of predicting one. Takes a
   * function that moves it on by a tick.
   */
  watch(advance: () => Snapshot) {
    this.#rememberPlaces();
    const jumps = this.#jumps();
    const snapshot = advance();
    this.world = snapshot.world;
    this.#addEffects(snapshot.effects);
    for (const id of this.#cutJumps(jumps)) this.teleported.add(id);
    return snapshot;
  }

  /** Fade out corrections. Call once per displayed frame. */
  smooth(dt: number) {
    const keep = Math.exp(-SMOOTHING * dt);
    for (const error of this.#errors.values()) {
      for (const k of POSITIONS) error[k] *= keep;
      error.turn.slerp(NO_TURN, 1 - keep);
    }
    for (const error of this.#shotErrors.values()) {
      for (const k of POSITIONS) error[k] *= keep;
      error.heading *= keep;
    }
  }

  /** Shells or missiles, moved to where they should be drawn. */
  inFlight<T extends Shot>(shots: T[], alpha: number): T[] {
    return shots.map((now) => {
      const before = this.#previousShots.get(now.id) ?? now;
      const error = this.#shotErrors.get(now.id);
      const shown = { ...now };
      for (const k of POSITIONS) {
        shown[k] = before[k] + (now[k] - before[k]) * alpha + (error?.[k] ?? 0);
      }
      if (now.heading !== undefined && before.heading !== undefined) {
        shown.heading = before.heading +
          wrap(now.heading - before.heading) * alpha + (error?.heading ?? 0);
      }
      return shown;
    });
  }

  /** Where to draw a car. */
  pose(id: number, alpha: number): Pose {
    const now = this.racers.find((r) => r.id === id)!.car;
    const before = this.#previous.get(id) ?? now;
    const error = this.#errors.get(id);
    const pose = { size: now.size } as Pose;
    for (const k of POSITIONS) {
      pose[k] = before[k] + (now[k] - before[k]) * alpha + (error?.[k] ?? 0);
    }
    const turned = facing(before).slerp(facing(now), alpha);
    if (error) turned.premultiply(error.turn);
    const { x, y, z } = new Euler().setFromQuaternion(turned, "YXZ");
    return Object.assign(pose, { pitch: x, heading: y, roll: z });
  }
}
