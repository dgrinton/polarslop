/**
 * A simple driver for testing: laps the track, picks up a weapon when it has
 * none, and fires when an opponent is in the way of it. It doesn't steer for
 * other cars, except to pass on a bomb. Off the screen it has to guess where it is, as people do. Once
 * it's knocked out, it fires missiles at opponents.
 */
import { BLINK_DISTANCE, blinkTo } from "../shared/blink.ts";
import { isStandingStill } from "../shared/fave.ts";
import { LOCK_TICKS } from "../shared/missiles.ts";
import {
  brakingDistance,
  DT,
  IDLE,
  type Input,
  isAirborne,
  isStranded,
  spawnCar,
  stepCar,
} from "../shared/sim.ts";
import { rightOf } from "../shared/guide.ts";
import {
  besideTrack,
  centreline,
  distanceToBend,
  headingAt,
  isOverRoad,
  LAP_LENGTH,
  progressAt,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
} from "../shared/track.ts";
import { BLIND_FADE_TICKS, FLAME_THRUST } from "../shared/weapons.ts";
import {
  areFriends,
  BOOST_WINDOW_TICKS,
  COUNT_TICKS,
  fromLeader,
  isAlive,
  MAX_IN_VIEW,
  type Racer,
  type World,
} from "../shared/world.ts";
import { judgeShot } from "./gunner.ts";
import type { Pickup } from "./pickups.ts";

const HAIRPIN_SPEED = 14;
/** How hard to steer for where it's going, and against swinging round. */
const STEER_PULL = 3;
const STEER_DAMP = 0.8;
/** Finish slowing down this many metres before the hairpin. */
const BRAKING_MARGIN = 5;
/**
 * Healthy cars drift round the hairpin instead: they aim to slide this far past
 * the end of the straight, and let go of the handbrake after turning this far.
 */
const DRIFT_DEPTH = 18;
const DRIFT_TURN = 1.4;
/** Not full lock, or the front would slide wide. */
export const DRIFT_STEER = 0.7;
/**
 * Slower than this, there's nothing to slide with. For now they never drift, but
 * brake and steer: a drift would need new timing for how cars handle on ice.
 */
const MIN_DRIFT_SPEED = Infinity;
/** With less health than this, a car answers too late to drift. */
const MIN_DRIFT_HEALTH = 60;
/** It has to be going this straight, in radians. */
const DRIFT_ALIGNED = 0.2;
/** Give up on a drift after this long. */
const MAX_DRIFT_TICKS = 5 * 60;
/** Go this far towards the outside before the hairpin, from this far away. */
const WIDE = 2.5;
const WIDE_FROM = 200;
/** How hard to steer for the middle of the next straight, and against sliding. */
const EXIT_PULL = 0.06;
const EXIT_DAMP = 0.03;
const EXIT_STEER = 4;
/** While pointing well away from where it should be going. */
const TURNING_SPEED = 4;
const TURNING_ERROR = 0.6;
const STUCK_SPEED = 1;
const STUCK_TICKS = 60;
const REVERSE_TICKS = 45;
/** Gently, or it would back off the road. */
const REVERSE_THROTTLE = 0.36;
/** With no road this far ahead of the car, there's no room to turn. */
const ROOM_TO_TURN = 3.5;
/** How far ahead to spot a pickup. */
const PICKUP_SIGHT = 30;
/** How far ahead to look for someone to pass a bomb on to, or beside it. */
const VICTIM_SIGHT = 45;
/** How far ahead to look for things standing in the way... */
const OBSTACLE_SIGHT = 90;
/** ...and how far aside of the middle of them to pass. */
const OBSTACLE_ROOM = 3;
/** Chance per tick of noticing that there's someone to fire at. */
const NOTICE_CHANCE = 1 / 12;
/** Keep firing for this long after they're gone. */
const FIRE_ON_TICKS = 10;
/** With nobody to use it on for this long, get rid of a weapon. */
const PATIENCE_TICKS = 12 * 60;
/**
 * This far behind the leader, blink or use the push of a flamethrower to catch
 * up, before they're off the screen.
 */
const CATCH_UP_BEHIND = 0.5 * MAX_IN_VIEW;
/** Otherwise, do so just to get ahead after holding on to it for this long. */
const GET_AHEAD_TICKS = 3 * 60;
/** Only if at least this part of it is progress along the track. */
const BLINK_ALONG = 0.9;
/** Flames only push the right way if it's going this straight, in radians. */
const FLAME_ALIGNED = 0.2;
/** They're wasted with less time than this before it has to brake, in seconds. */
const FLAME_SECONDS = 1;

/** Bots can't see while the screen is at least this white, from 0 to 1. */
const BLINDING = 0.5;
/** Only fire flashbangs with this much straight road left. */
const FLASH_ROOM = 250;

/**
 * Off the screen, it misjudges where it is by up to this many metres across the
 * track and along it, and changes its mind this often.
 */
const LOST_ACROSS = 6.5;
const LOST_ALONG = 18;
const GUESS_TICKS = 45;
/** How fast its idea of where it is drifts to the next guess, per second. */
const GUESS_SPEED = 2;

/** Pause before aiming, once it has a missile ready. */
const MIN_REST_TICKS = 0;
const MAX_REST_TICKS = 120;
/** How far from a car its reticle starts, in half screen heights: off screen. */
export const AIM_FROM = 2.4;
/** How fast it closes in, in half screen heights per second. */
const AIM_SPEED = 0.6;
/**
 * It never holds still, but sways out this far and back, every so many seconds.
 * That's too far to lock on, so it may have to start again.
 */
const AIM_SWAY = 0.42;
const SWAY_SECONDS = 4;

/** How often it times its start well enough for a boost. */
export const GOOD_START_CHANCE = 0.8;

const DRIFT: Input = {
  ...IDLE,
  throttle: 1,
  steer: DRIFT_STEER,
  handbrake: true,
};
const SPEED_STEP = 5;
/** How far a car slides on in a drift, for every SPEED_STEP of speed. */
const slides: number[] = [];

/** How much further along the straight a car gets, once it starts to drift. */
function slideDistance(speed: number) {
  const slideFrom = (step: number) => {
    if (slides[step] !== undefined) return slides[step];
    // Try it out, far away from everything.
    const car = { ...spawnCar(), x: 1e4, z: 0, vz: step * SPEED_STEP };
    const flat = () => ({
      y: 0,
      normal: [0, 1, 0] as [number, number, number],
      material: "ice" as const,
    });
    let isTurning = true;
    for (let i = 0; i < MAX_DRIFT_TICKS && car.vz > 0; i++) {
      if (car.heading > DRIFT_TURN) isTurning = false;
      const steer = clamp((Math.PI - car.heading) * EXIT_STEER);
      const input = isTurning ? DRIFT : { ...DRIFT, steer, handbrake: false };
      stepCar(car, input, false, 1, 0, 0, flat);
    }
    return slides[step] = car.z;
  };
  const step = Math.floor(speed / SPEED_STEP);
  const part = speed / SPEED_STEP - step;
  return slideFrom(step) * (1 - part) + slideFrom(step + 1) * part;
}

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

type Spot = { x: number; z: number };
const isRoadBetween = (a: Spot, b: Spot) =>
  [0.2, 0.4, 0.6, 0.8].every((t) =>
    isOverRoad(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)
  );

export class Bot {
  #stuck = 0;
  #reversing = 0;
  #firing = 0;
  /** How long it has held this weapon. */
  #holding = 0;
  /** While drifting: which end of the track it's at, and for how long. */
  #drift: { end: number; ticks: number; isTurning: boolean } | null = null;
  /** Only while knocked out. */
  #aim:
    | { rest: number; target: number | null; angle: number; far: number }
    | null = null;

  /** How wrong it is about where it is, while off the screen. */
  #lost = { across: 0, along: 0, nextAcross: 0, nextAlong: 0, ticks: 0 };

  /** When in the countdown it will accelerate. */
  #startAt: number | null = null;

  constructor(readonly random: () => number) {}

  drive(racer: Racer, pickups: Pickup[], world: World): Input {
    if (!isAlive(racer)) {
      this.#drift = null;
      return this.#haunt(racer, world);
    }
    this.#aim = null;
    if (world.locked > 0) {
      // Whatever it was doing when the last round ended, that's over.
      this.#drift = null;
      this.#stuck = this.#reversing = 0;
      return this.#start(world.locked);
    }
    this.#startAt = null;
    if (racer.blind > BLIND_FADE_TICKS * BLINDING) return { ...IDLE };
    const isSeen = fromLeader(world, racer) <= MAX_IN_VIEW;
    if (!isSeen) racer = this.#guess(racer);
    else {
      this.#lost = {
        across: 0,
        along: 0,
        nextAcross: 0,
        nextAlong: 0,
        ticks: 0,
      };
    }
    const { car } = racer;
    const speed = Math.hypot(car.vx, car.vz);
    const progress = progressAt(car.x, car.z);
    // Flashbangs blind whoever fires them too, which is no way to take a turn.
    const isTurnNear = !!this.#drift ||
      distanceToBend(progress) < FLASH_ROOM;
    // Off the screen they can't aim, but these may bring them back.
    const canFire = isSeen || racer.weapon === "blink" ||
      racer.weapon === "flamethrower";
    const fire = canFire && this.#trigger(racer, world, isSeen) &&
      !(racer.weapon === "flashbang" && isTurnNear);
    const wanted = (isSeen && (this.#victim(racer, world, progress) ||
      this.#wantedPickup(racer, pickups, progress))) ||
      this.#lineAt(progress + 4 + speed * 0.4, speed);
    const target = isSeen ? this.#around(car, wanted, world, progress) : wanted;
    const error = wrap(
      Math.atan2(target.x - car.x, target.z - car.z) - car.heading,
    );
    const turning = Math.abs(error) > TURNING_ERROR;

    const drift = this.#slide(racer, progress, speed);
    if (drift) return { ...drift, fire };

    this.#stuck = speed < STUCK_SPEED ? this.#stuck + 1 : 0;
    const noRoom = !isOverRoad(
      car.x + Math.sin(car.heading) * ROOM_TO_TURN,
      car.z + Math.cos(car.heading) * ROOM_TO_TURN,
    );
    // Back up when stuck, or for a three-point turn.
    if (this.#stuck > STUCK_TICKS || (turning && noRoom)) {
      this.#stuck = 0;
      this.#reversing = REVERSE_TICKS;
    }
    if (this.#reversing > 0) {
      this.#reversing--;
      // Steering is mirrored in reverse, so this swings the nose to the target.
      const steer = -clamp(error * 3);
      const forward = car.vx * Math.sin(car.heading) +
        car.vz * Math.cos(car.heading);
      const throttle = forward > 0 ? -1 : -REVERSE_THROTTLE;
      return { throttle, steer, handbrake: false, fire, aim: null };
    }

    // Flat out, until it's time to brake for the hairpin.
    const room = distanceToBend(progress) - BRAKING_MARGIN;
    const braking = speed > HAIRPIN_SPEED && !this.#canDrift(racer, speed) &&
      brakingDistance(speed, HAIRPIN_SPEED) > room;
    const limit = turning
      ? TURNING_SPEED
      : braking || room < 0
      ? HAIRPIN_SPEED
      : Infinity;
    return {
      // Forward speed, so that rolling backwards calls for more throttle.
      throttle: clamp(
        limit - car.vx * Math.sin(car.heading) - car.vz * Math.cos(car.heading),
      ),
      steer: clamp(error * STEER_PULL - car.yawRate * STEER_DAMP),
      handbrake: false,
      fire,
      aim: null,
    };
  }

  /** The racer, but where it thinks it is when it can't see itself. */
  #guess(racer: Racer): Racer {
    const lost = this.#lost;
    if (lost.ticks-- <= 0) {
      lost.ticks = GUESS_TICKS;
      lost.nextAcross = (this.random() * 2 - 1) * LOST_ACROSS;
      lost.nextAlong = (this.random() * 2 - 1) * LOST_ALONG;
    }
    const part = 1 - Math.exp(-GUESS_SPEED * DT);
    lost.across += (lost.nextAcross - lost.across) * part;
    lost.along += (lost.nextAlong - lost.along) * part;
    const { car } = racer;
    const heading = headingAt(progressAt(car.x, car.z));
    const right = rightOf(heading);
    const x = car.x + right.x * lost.across + Math.sin(heading) * lost.along;
    const z = car.z + right.z * lost.across + Math.cos(heading) * lost.along;
    return { ...racer, car: { ...car, x, z } };
  }

  /** Where to drive: down the middle, but going wide before a drift. */
  #lineAt(progress: number, speed: number) {
    const { x, z } = centreline(progress);
    const room = distanceToBend(progress);
    const isWide = speed > MIN_DRIFT_SPEED && room > 0 && room < WIDE_FROM;
    return { x: isWide ? x + Math.sign(x) * WIDE : x, z };
  }

  #canDrift({ car, health, oiled }: Racer, speed: number) {
    const forwards = car.x < 0 ? 0 : Math.PI;
    return health >= MIN_DRIFT_HEALTH && oiled === 0 &&
      speed >= MIN_DRIFT_SPEED &&
      Math.abs(wrap(car.heading - forwards)) < DRIFT_ALIGNED &&
      Math.abs(wrap(Math.atan2(car.vx, car.vz) - forwards)) < DRIFT_ALIGNED;
  }

  /** Swing the car round at speed, then straighten up along the other straight. */
  #slide(racer: Racer, progress: number, speed: number): Input | null {
    const { car } = racer;
    if (!this.#drift) {
      const room = distanceToBend(progress);
      if (
        room === 0 || !this.#canDrift(racer, speed) ||
        slideDistance(speed) < room + DRIFT_DEPTH
      ) return null;
      this.#drift = { end: car.x < 0 ? 1 : -1, ticks: 0, isTurning: true };
    }
    const drift = this.#drift;
    const { end } = drift;
    // As if it were at the +z end, going from x < 0 to x > 0.
    const x = car.x * end;
    const turned = wrap(car.heading - (end > 0 ? 0 : Math.PI) - Math.PI / 2) +
      Math.PI / 2;
    if (turned > DRIFT_TURN) drift.isTurning = false;
    if (drift.isTurning && ++drift.ticks < MAX_DRIFT_TICKS) {
      return DRIFT;
    }
    // Onto the middle of the other straight.
    const aim = (TURN_RADIUS - x) * EXIT_PULL - car.vx * end * EXIT_DAMP;
    const error = wrap(Math.PI - Math.max(-0.6, Math.min(0.6, aim)) - turned);
    const isDone = car.z * end < STRAIGHT_HALF - 5 && Math.abs(error) < 0.2 &&
      Math.abs(car.vx) < 3;
    if (isDone || ++drift.ticks > MAX_DRIFT_TICKS) {
      this.#drift = null;
      return null;
    }
    return { ...IDLE, throttle: 1, steer: clamp(error * EXIT_STEER) };
  }

  /** Wait for the countdown, and perhaps earn a boost. */
  #start(locked: number): Input {
    if (this.#startAt === null) {
      const good = this.random() < GOOD_START_CHANCE;
      // Comfortably inside the window, or well before it.
      const early = 1 + this.random() * (BOOST_WINDOW_TICKS - 3);
      this.#startAt = (good ? 0 : COUNT_TICKS) + early;
    }
    return { ...IDLE, throttle: locked <= this.#startAt ? 1 : 0 };
  }

  /** Aim at an opponent who's on the screen, and fire once locked on. */
  #haunt(racer: Racer, world: World): Input {
    this.#aim ??= this.#rest();
    if (racer.launching > 0 || racer.cooldown > 0) {
      this.#aim = this.#rest();
      return { ...IDLE };
    }
    const aim = this.#aim;
    if (aim.rest > 0) {
      aim.rest--;
      return { ...IDLE };
    }
    const targets = world.racers.filter((r) =>
      isAlive(r) && !areFriends(r, racer) &&
      fromLeader(world, r) <= MAX_IN_VIEW
    );
    if (targets.length === 0) return { ...IDLE };
    if (!targets.some((t) => t.id === aim.target)) {
      aim.target = targets[Math.floor(this.random() * targets.length)].id;
      aim.angle = this.random() * Math.PI * 2;
      aim.far = AIM_FROM;
    }
    aim.far = Math.max(0, aim.far - AIM_SPEED * DT);
    // Drift round while closing in.
    aim.angle += DT;
    const sway = Math.sin(aim.angle * Math.PI / SWAY_SECONDS) ** 2;
    const far = aim.far + AIM_SWAY * sway;
    return {
      ...IDLE,
      fire: racer.lock === LOCK_TICKS,
      aim: {
        car: aim.target!,
        right: Math.cos(aim.angle) * far,
        up: Math.sin(aim.angle) * far,
      },
    };
  }

  #rest() {
    const rest = MIN_REST_TICKS +
      this.random() * (MAX_REST_TICKS - MIN_REST_TICKS);
    return { rest, target: null, angle: 0, far: 0 };
  }

  /** Fire at opponents, after a moment to notice them, but not at friends. */
  #trigger(racer: Racer, world: World, isSeen: boolean) {
    if (!racer.weapon) {
      this.#firing = this.#holding = 0;
      return false;
    }
    // It works by itself, and firing it would use it up.
    if (racer.weapon === "quadcopter") return false;
    if (racer.weapon === "blink") {
      const { x, z } = blinkTo(world, racer.car);
      if (!isOverRoad(x, z)) return false;
    }
    this.#holding++;
    // On its roof, a mortar might get it back on its wheels.
    const shot = racer.weapon === "mortar" && isStranded(racer.car)
      ? "good"
      : racer.weapon === "blink"
      ? this.#judgeBlink(racer, world, isSeen)
      : racer.weapon === "flamethrower"
      ? this.#judgeFlames(racer, world, isSeen)
      : judgeShot(world, racer);
    if (shot === "bad") this.#firing = 0;
    else if (shot === "good" || this.#holding > PATIENCE_TICKS) {
      if (this.#firing > 0 || this.random() < NOTICE_CHANCE) {
        this.#firing = FIRE_ON_TICKS;
      }
    } // Let go of a laser, and it would have to charge all over again.
    else if (this.#firing > 0 && racer.charge === 0) this.#firing--;
    return this.#firing > 0;
  }

  /** Whether it's time to use a weapon that also gets it further ahead. */
  #wantsGround(racer: Racer, world: World) {
    return fromLeader(world, racer) > CATCH_UP_BEHIND ||
      this.#holding >= GET_AHEAD_TICKS;
  }

  /** Whether to burn someone, or else to let the flames push it along. */
  #judgeFlames(racer: Racer, world: World, isSeen: boolean) {
    // Without seeing itself, it can't tell who is behind it.
    const shot = isSeen ? judgeShot(world, racer) : null;
    if (shot) return shot;
    if (!this.#wantsGround(racer, world)) return null;
    const { car } = racer;
    if (isAirborne(car) || isStranded(car) || racer.oiled > 0) return null;
    const progress = progressAt(car.x, car.z);
    const forwards = headingAt(progress);
    const right = rightOf(forwards);
    const ahead = car.vx * Math.sin(forwards) + car.vz * Math.cos(forwards);
    const across = car.vx * right.x + car.vz * right.z;
    const isStraight = Math.abs(wrap(car.heading - forwards)) < FLAME_ALIGNED &&
      ahead > 0 &&
      Math.abs(across) < ahead * FLAME_ALIGNED;
    // It still has to slow down for the hairpin, from the speed that it gains.
    const room = distanceToBend(progress) - BRAKING_MARGIN -
      ahead * FLAME_SECONDS;
    const faster = ahead + FLAME_THRUST * FLAME_SECONDS;
    return isStraight && room > brakingDistance(faster, HAIRPIN_SPEED)
      ? "good"
      : null;
  }

  /** Whether to blink onto someone, or else to gain some ground. */
  #judgeBlink(racer: Racer, world: World, isSeen: boolean) {
    // Without seeing itself, it can't tell who it would land on.
    const shot = isSeen ? judgeShot(world, racer) : null;
    if (shot) return shot;
    if (!this.#wantsGround(racer, world)) return null;
    const { car } = racer;
    const progress = progressAt(car.x, car.z);
    const to = blinkTo(world, car);
    const gained = progressAt(to.x, to.z) - progress;
    // It still has to slow down for the hairpin after that.
    const speed = Math.hypot(car.vx, car.vz);
    const room = distanceToBend(progress) - BLINK_DISTANCE - BRAKING_MARGIN;
    return gained > BLINK_ALONG * BLINK_DISTANCE &&
        room > brakingDistance(speed, HAIRPIN_SPEED)
      ? "good"
      : null;
  }

  /** Where to go instead, if there's a Fave standing on the way there. */
  #around(car: Spot, to: Spot, { faves }: World, progress: number) {
    // Along the road, as going by where it's headed would have it dither.
    const [here, next] = [centreline(progress), centreline(progress + 1)];
    const length = Math.hypot(next.x - here.x, next.z - here.z);
    const dx = (next.x - here.x) / length;
    const dz = (next.z - here.z) / length;
    let best = to, nearest = OBSTACLE_SIGHT;
    for (const { x, z } of faves.filter(isStandingStill)) {
      const along = (x - car.x) * dx + (z - car.z) * dz;
      if (along <= 0 || along >= nearest) continue;
      const asideOf = (p: Spot) => (p.x - x) * dz - (p.z - z) * dx;
      const [from, until] = [asideOf(car), asideOf(to)];
      // Those further off than this are round a bend.
      if (Math.abs(from) > 2 * TRACK_HALF_WIDTH) continue;
      const isClear = from * until > 0 &&
        Math.min(Math.abs(from), Math.abs(until)) >= OBSTACLE_ROOM;
      if (isClear) continue;
      // Past the side it's on already, if there's road there.
      const side = from < 0 ? -1 : 1;
      const room = [side, -side].map((s) => s * OBSTACLE_ROOM)
        .find((r) => isOverRoad(x + dz * r, z - dx * r));
      if (room === undefined) continue;
      // Move over well before it gets there.
      const over = room - until;
      best = { x: to.x + dz * over, z: to.z - dx * over };
      nearest = along;
    }
    return best;
  }

  /** While it's a bomb: the closest car ahead that it could pass that on to. */
  #victim(racer: Racer, { racers }: World, progress: number) {
    if (racer.fuse === 0) return null;
    let best = null, nearest = VICTIM_SIGHT;
    for (const r of racers) {
      if (r === racer || r.id === racer.id || !isAlive(r)) continue;
      if (r.fuse > 0 || r.passed > 0 || areFriends(r, racer)) continue;
      const { x, z } = r.car;
      const gap = progressAt(x, z) - progress;
      if ((gap + LAP_LENGTH) % LAP_LENGTH > VICTIM_SIGHT) continue;
      const distance = Math.hypot(x - racer.car.x, z - racer.car.z);
      if (distance >= nearest || !isRoadBetween(racer.car, r.car)) continue;
      [best, nearest] = [{ x, z }, distance];
    }
    return best;
  }

  /**
   * The closest pickup ahead, if one is needed and the road leads there. Not
   * those in the side lanes: it can't turn off and back on without falling.
   */
  #wantedPickup({ weapon, car }: Racer, pickups: Pickup[], progress: number) {
    if (weapon) return null;
    let best = null, nearest = PICKUP_SIGHT;
    for (const p of pickups) {
      // Not down the side lanes, nor into the corners of the yards.
      const { progress: at, aside } = besideTrack(p.x, p.z);
      if (Math.abs(aside) > TRACK_HALF_WIDTH) continue;
      const gap = at - progress;
      if ((gap + LAP_LENGTH) % LAP_LENGTH > PICKUP_SIGHT || gap === 0) continue;
      const distance = Math.hypot(p.x - car.x, p.z - car.z);
      if (distance < nearest && isRoadBetween(car, p)) {
        [best, nearest] = [p, distance];
      }
    }
    return best;
  }
}
