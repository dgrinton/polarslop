/**
 * A simple driver: follows the line round the track, picks up a weapon when it
 * has none, and fires when an opponent is in the way of it. It doesn't steer for
 * other cars, except to pass on a bomb. Off the screen it has to guess where it
 * is, as people do. Spun round, it goes on backwards. Once it's knocked out, it
 * fires missiles at opponents.
 */
import { BLINK_DISTANCE, blinkTo } from "../shared/blink.ts";
import { isStandingStill } from "../shared/fave.ts";
import { LOCK_TICKS } from "../shared/missiles.ts";
import { type Difficulty, USUAL_DIFFICULTY } from "../shared/protocol.ts";
import {
  DT,
  IDLE,
  type Input,
  isAirborne,
  isStranded,
  topSpeed,
} from "../shared/sim.ts";
import { rightOf } from "../shared/guide.ts";
import {
  besideTrack,
  centreline,
  distanceToBend,
  headingAt,
  isIcy,
  isOn,
  isOverRoad,
  LAP_LENGTH,
  progressAt,
  TRACK_HALF_WIDTH,
  trackInUse,
  type TrackName,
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
import { Lookout } from "./edge.ts";
import { judgeShot } from "./gunner.ts";
import { besideLine, lanesInUse, lineAt } from "./line.ts";
import type { Pickup } from "./pickups.ts";

/** How hard to steer for where it's going, and to turn as the line does. */
const STEER_PULL = 3;
const STEER_DAMP = 0.8;
/** How far ahead to steer for: this many metres, and this many seconds. */
const LOOK_METRES = 4;
const LOOK_SECONDS = 0.4;
/** And to look for what to slow down for, in seconds. */
const LIMIT_SECONDS = 0.1;
/**
 * When it's about to run wide of the line, this many seconds from now, slow down
 * by this much for each metre beyond the first.
 */
const WIDE_SECONDS = 0.3;
const WIDE_EASE = 0.08;
const MAX_EASE = 0.5;
/** The part of its usual speed it keeps to while it can't see where it is. */
const BLIND_SPEED = 0.8;
/** Anything that bends less than this, per metre, is as good as straight. */
const BEND = 1 / 60;
/** While pointing well away from where it should be going. */
const TURNING_SPEED = 4;
const TURNING_ERROR = 0.6;
const STUCK_SPEED = 1;
const STUCK_TICKS = 60;
const REVERSE_TICKS = 45;
/** Gently, or it would back off the road. */
const REVERSE_THROTTLE = 0.36;
/**
 * Spun round further than this from the way the road goes, in radians, it drives
 * on backwards, as there's rarely time to turn. It goes forwards again once it's
 * back to less than the other.
 */
const SPUN_ROUND = 1.9;
const BACK_ROUND = 1.2;
/** Where it's turning to counts this many seconds from now. */
const SPIN_SECONDS = 0.15;
/** Backwards, cars spin more easily, so it steers harder against that. */
const BACKWARDS_PULL = 6;
const BACKWARDS_DAMP = 1.4;
/** It takes bends at this part of the usual speed, and never goes faster than this. */
const BACKWARDS_PART = 0.95;
const BACKWARDS_MOST = 50;
/** Only the engine slows it down then, so by this much at most, in m/s². */
const BACKWARDS_BRAKING = 6;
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
 * This far behind the leader, as a part of MAX_IN_VIEW, blink or use the push of a flamethrower to catch
 * up, before they're off the screen.
 */
const CATCH_UP_BEHIND = 0.5;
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
/** Only fire flashbangs with this much straight road left... */
const FLASH_ROOM = 250;
/** ...or this part of the longest straight, where there's none like that. */
const FLASH_PART = 0.6;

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

/** Where there are lanes, move across to another this fast, in m/s. */
const LANE_SPEED = 5;
/** Usually it keeps to one for this many seconds, at least and at most. */
const LANE_SECONDS = [4, 10] as const;
/** With someone this close in front of it, it looks for a better one... */
const BLOCKED_AHEAD = 14;
/** ...but not more often than this, in seconds. */
const LANE_RETHINK = 1;
/** Anyone this close in front of or behind it is beside it. */
const BESIDE = 6;
/** Closer than this to the middle of a lane, a car is in it. */
const IN_LANE = 2;

/**
 * From the grid, they don't all go for the line at once, as there isn't room on
 * it. Each moves over this fast, in m/s, once nobody is in the way: that's anyone
 * this far ahead or behind, in metres, and this close on that side.
 */
const MERGE_SPEED = 1.5;
const MERGE_ALONG = 9;
const MERGE_ACROSS = 4.5;
/** But they only do so if there are others within this many metres at first. */
const CROWD = 12;

/** Bots get bored: from this many seconds into a round, and by then, fully. */
const BORED_FROM = 12;
const BORED_BY = 50;
/** Some get there sooner than others, by up to this part. */
const BORED_LUCK = 0.35;
/** Then they notice whom to fire at this many times as quickly... */
const BORED_NOTICE = 4;
/** ...and wait only this part as long for a good moment. */
const BORED_PATIENCE = 0.25;
/** And about this often, in seconds, they ram someone... */
const RAM_EVERY = 4;
/** ...who is no further off than this. */
const RAM_SIGHT = 14;
/** They give up after this long. */
const RAM_TICKS = 90;
/** Steer for where they'll be this much later, in seconds. */
const RAM_LEAD = 0.25;
/** And this far in front of that, or it would fall behind. */
const RAM_AHEAD = 3;

/** How often it times its start well enough for a boost. */
export const GOOD_START_CHANCE = 0.8;

/** What makes bots better or worse than usual, by the difficulty of the room. */
interface Skill {
  /** The part of the usual speed they drive at. */
  pace: number;
  /** How quickly they notice whom to fire at, and aim missiles. */
  aim: number;
  /** How often they get a good start. */
  starts: number;
  /** Whether they look where they're going, so as not to drive off. */
  isCareful: boolean;
}
const SKILLS: Record<Difficulty, Skill> = {
  1: { pace: 0.7, aim: 0.25, starts: 0.2, isCareful: false },
  2: { pace: 0.85, aim: 0.5, starts: 0.5, isCareful: false },
  3: { pace: 1, aim: 1, starts: GOOD_START_CHANCE, isCareful: false },
  4: { pace: 1.1, aim: 1.5, starts: 0.95, isCareful: true },
};

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

type Spot = { x: number; z: number };
const isRoadBetween = (a: Spot, b: Spot) =>
  [0.2, 0.4, 0.6, 0.8].every((t) =>
    isOverRoad(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)
  );

const longest = new Map<TrackName, number>();
function flashRoom() {
  const track = trackInUse();
  let straight = longest.get(track);
  if (straight === undefined) {
    straight = 0;
    for (let p = 0; p < LAP_LENGTH; p += 5) {
      straight = Math.max(straight, distanceToBend(p));
    }
    longest.set(track, straight);
  }
  return Math.min(FLASH_ROOM, FLASH_PART * straight);
}

/** How fast it can go backwards, and still slow down for what's ahead. */
function backwardsLimit(progress: number, which: Parameters<typeof lineAt>[1]) {
  let limit = BACKWARDS_MOST;
  const farthest = BACKWARDS_MOST ** 2 / (2 * BACKWARDS_BRAKING);
  for (let ahead = 0; ahead < farthest; ahead += 4) {
    const there = lineAt(progress + ahead, which).limit * BACKWARDS_PART;
    const slowing = 2 * BACKWARDS_BRAKING * ahead;
    limit = Math.min(limit, Math.sqrt(there ** 2 + slowing));
  }
  return limit;
}

export class Bot {
  #stuck = 0;
  #reversing = 0;
  /** Whether it goes round the track tail first, since it was spun round. */
  #isBackwards = false;
  #firing = 0;
  /** How long it has held this weapon. */
  #holding = 0;
  /** Only while knocked out. */
  #aim:
    | { rest: number; target: number | null; angle: number; far: number }
    | null = null;

  /** How wrong it is about where it is, while off the screen. */
  #lost = { across: 0, along: 0, nextAcross: 0, nextAlong: 0, ticks: 0 };

  /** Where it drives, and which lane it's on the way to, if there are any. */
  #lane: { now: number; to: number; ticks: number; since: number } | null =
    null;

  /** For how long it has been racing, and how quickly it gets bored. */
  #racing = 0;
  #temper: number | null = null;
  /** Whom it's ramming. */
  #ram: { id: number; ticks: number } | null = null;

  /** When in the countdown it will accelerate. */
  #startAt: number | null = null;

  #skill = SKILLS[USUAL_DIFFICULTY];
  /** Only the best have one. */
  #lookout: Lookout | null = null;
  /** How far to the right of the line it still is, since the start. */
  #shift: number | null = null;
  /** The line it's on. */
  #which: Parameters<typeof lineAt>[1] = "quick";

  constructor(readonly random: () => number) {}

  drive(
    racer: Racer,
    pickups: Pickup[],
    world: World,
    difficulty: Difficulty = USUAL_DIFFICULTY,
  ): Input {
    this.#skill = SKILLS[difficulty];
    const plan = this.#plan(racer, pickups, world);
    // The dry speedway has nothing to fall off.
    const isSafe = isOn("speedway") && !isIcy();
    if (
      !this.#skill.isCareful || isSafe || !isAlive(racer) || world.locked > 0
    ) return plan;
    this.#lookout ??= new Lookout(this.random);
    return this.#lookout.check(
      plan,
      racer,
      world,
      this.#which,
      this.#shift ?? 0,
    );
  }

  #plan(racer: Racer, pickups: Pickup[], world: World): Input {
    if (!isAlive(racer)) {
      return this.#haunt(racer, world);
    }
    this.#aim = null;
    if (world.locked > 0) {
      // Whatever it was doing when the last round ended, that's over.
      this.#stuck = this.#reversing = this.#racing = 0;
      this.#lane =
        this.#ram =
        this.#temper =
        this.#shift =
          null;
      this.#isBackwards = false;
      return this.#start(world.locked);
    }
    this.#startAt = null;
    this.#racing++;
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
    const off = Math.abs(
      wrap(car.heading + car.yawRate * SPIN_SECONDS - headingAt(progress)),
    );
    this.#isBackwards = off > (this.#isBackwards ? BACK_ROUND : SPUN_ROUND);
    // Everything below is about the end that goes first.
    const way = this.#isBackwards ? -1 : 1;
    const facing = this.#isBackwards ? car.heading + Math.PI : car.heading;
    const which = !isSeen
      ? "middle"
      : lanesInUse().length > 0
      ? this.#keepLane(racer, world)
      : "quick";
    this.#which = which;
    const shift = this.#merge(racer, world, which);
    // Flashbangs blind whoever fires them too, which is no way to take a turn.
    const isTurnNear = distanceToBend(progress) < flashRoom();
    // Off the screen they can't aim, but these may bring them back.
    const canFire = isSeen || racer.weapon === "blink" ||
      racer.weapon === "flamethrower";
    const fire = canFire && this.#trigger(racer, world, isSeen) &&
      !(racer.weapon === "flashbang" && isTurnNear);
    const wanted = (isSeen && (this.#victim(racer, world, progress) ||
      this.#rammed(racer, world) ||
      this.#wantedPickup(racer, pickups, progress))) ||
      besideLine(progress + LOOK_METRES + speed * LOOK_SECONDS, which, shift);
    const target = isSeen ? this.#around(car, wanted, world, progress) : wanted;
    const error = wrap(
      Math.atan2(target.x - car.x, target.z - car.z) - facing,
    );
    const turning = Math.abs(error) > TURNING_ERROR;

    this.#stuck = speed < STUCK_SPEED ? this.#stuck + 1 : 0;
    const noRoom = !isOverRoad(
      car.x + Math.sin(facing) * ROOM_TO_TURN,
      car.z + Math.cos(facing) * ROOM_TO_TURN,
    );
    // Back up when stuck, or for a three-point turn. Tail first, it's too late for
    // that at speed.
    const canBackUp = !this.#isBackwards || speed < TURNING_SPEED;
    if (this.#stuck > STUCK_TICKS || (turning && noRoom && canBackUp)) {
      this.#stuck = 0;
      this.#reversing = REVERSE_TICKS;
    }
    const forward = car.vx * Math.sin(facing) + car.vz * Math.cos(facing);
    if (this.#reversing > 0) {
      this.#reversing--;
      // Steering is mirrored in reverse, so this swings the nose to the target.
      const steer = -way * clamp(error * 3);
      const throttle = way * (forward > 0 ? -1 : -REVERSE_THROTTLE);
      return { throttle, steer, handbrake: false, fire, aim: null };
    }

    const line = besideLine(progress, which, shift);
    const right = rightOf(line.heading);
    const aside = (car.x - line.x) * right.x + (car.z - line.z) * right.z +
      (car.vx * right.x + car.vz * right.z) * WIDE_SECONDS;
    // The outside of a bend to the left is on the right.
    const wide = aside * Math.max(-1, Math.min(1, line.bend / BEND));
    const ease = Math.min(MAX_EASE, Math.max(0, wide - 1) * WIDE_EASE);
    const { limit } = lineAt(progress + speed * LIMIT_SECONDS, which);
    const most = (this.#isBackwards ? backwardsLimit(progress, which) : limit) *
      (1 - ease) * (isSeen ? 1 : BLIND_SPEED);
    const { pace } = this.#skill;
    const wantedSpeed = turning
      ? TURNING_SPEED
      : pace < 1
      ? Math.min(most, topSpeed()) * pace
      : most * pace;
    const [pull, damp] = this.#isBackwards
      ? [BACKWARDS_PULL, BACKWARDS_DAMP]
      : [STEER_PULL, STEER_DAMP];
    return {
      // Rolling the other way calls for more throttle.
      throttle: way * clamp(wantedSpeed - forward),
      steer: way * clamp(
        error * pull - (car.yawRate - line.bend * speed) * damp,
      ),
      handbrake: false,
      fire,
      aim: null,
    };
  }

  /** How far to the right of the line to drive for now. */
  #merge(
    { id, car }: Racer,
    world: World,
    which: Parameters<typeof lineAt>[1],
  ) {
    // Lanes keep them apart already.
    if (which !== "quick") return this.#shift = 0;
    if (this.#shift === 0) return 0;
    const { progress, aside } = besideTrack(car.x, car.z);
    const line = lineAt(progress);
    const onLine = besideTrack(line.x, line.z).aside;
    this.#shift ??= world.racers.some((r) =>
        r.id !== id && isAlive(r) &&
        Math.hypot(r.car.x - car.x, r.car.z - car.z) < CROWD
      )
      ? aside - onLine
      : 0;
    const way = -Math.sign(this.#shift);
    const side = rightOf(line.heading);
    const [sin, cos] = [Math.sin(line.heading), Math.cos(line.heading)];
    const isInTheWay = world.racers.some((r) => {
      if (r.id === id || !isAlive(r)) return false;
      const [dx, dz] = [r.car.x - car.x, r.car.z - car.z];
      const across = way * (dx * side.x + dz * side.z);
      return Math.abs(dx * sin + dz * cos) < MERGE_ALONG && across > 0 &&
        across < MERGE_ACROSS;
    });
    if (!isInTheWay) {
      const step = MERGE_SPEED * DT;
      this.#shift = Math.abs(this.#shift) < step ? 0 : this.#shift + way * step;
    }
    return this.#shift;
  }

  /** How bored it is, from 0 to 1: more and more as the round goes on. */
  #boredom() {
    this.#temper ??= 1 + (this.random() * 2 - 1) * BORED_LUCK;
    const seconds = this.#racing * DT * this.#temper;
    const part = (seconds - BORED_FROM) / (BORED_BY - BORED_FROM);
    return Math.max(0, Math.min(1, part));
  }

  /** How far to the right of the middle to drive, where there are lanes. */
  #keepLane(racer: Racer, world: World) {
    const { car } = racer;
    const here = besideTrack(car.x, car.z);
    const ahead = (r: Racer) => {
      const gap = besideTrack(r.car.x, r.car.z).progress - here.progress;
      return gap - Math.round(gap / LAP_LENGTH) * LAP_LENGTH;
    };
    const others = world.racers
      .filter((r) => r.id !== racer.id && isAlive(r))
      .map((r) => ({
        gap: ahead(r),
        aside: besideTrack(r.car.x, r.car.z).aside,
      }))
      .filter(({ gap }) => gap > -BESIDE && gap < 2 * BLOCKED_AHEAD);
    const lane = this.#lane ??= {
      ...{ now: here.aside, to: here.aside, ticks: 0, since: 0 },
    };
    const isBlocked = others.some(({ gap, aside }) =>
      gap > 0 && gap < BLOCKED_AHEAD && Math.abs(aside - lane.to) < IN_LANE
    );
    lane.since += DT;
    if (--lane.ticks <= 0 || isBlocked && lane.since > LANE_RETHINK) {
      const cost = (to: number) => {
        let sum = 2 * this.random() + Math.abs(to - here.aside) / 6;
        for (const { gap, aside } of others) {
          // Not into, nor through, whoever is beside it.
          const isBetween = (aside - here.aside) * (aside - to) < 0;
          const isThere = Math.abs(aside - to) < IN_LANE;
          if (Math.abs(gap) < BESIDE && (isBetween || isThere)) sum += 4;
          else if (gap > 0 && isThere) sum += 3 - gap / BLOCKED_AHEAD;
        }
        return sum;
      };
      const costs = lanesInUse().map((to) => ({ to, cost: cost(to) }));
      lane.to = costs.reduce((a, b) => b.cost < a.cost ? b : a).to;
      const [least, most] = LANE_SECONDS;
      const seconds = least + this.random() * (most - least);
      lane.ticks = seconds * (1 - this.#boredom() / 2) / DT;
      lane.since = 0;
    }
    const step = LANE_SPEED * DT;
    lane.now += Math.max(-step, Math.min(step, lane.to - lane.now));
    return lane.now;
  }

  /** Once it's bored: where to steer to shove someone close by. */
  #rammed(racer: Racer, world: World) {
    const { car } = racer;
    const away = (r: Racer) => Math.hypot(r.car.x - car.x, r.car.z - car.z);
    const canRam = (r: Racer) =>
      r.id !== racer.id && isAlive(r) && !areFriends(r, racer) &&
      // Touching a bomb would only make it one.
      r.fuse === 0 && away(r) < RAM_SIGHT && isRoadBetween(car, r.car);
    if (!this.#ram) {
      if (this.random() >= this.#boredom() * DT / RAM_EVERY) return null;
      const near = world.racers.filter(canRam);
      if (near.length === 0) return null;
      const { id } = near.reduce((a, b) => away(b) < away(a) ? b : a);
      this.#ram = { id, ticks: RAM_TICKS };
    }
    const ram = this.#ram;
    const other = world.racers.find((r) => r.id === ram.id);
    if (ram.ticks-- <= 0 || !other || !canRam(other)) {
      this.#ram = null;
      return null;
    }
    const { x, z, vx, vz } = other.car;
    const forwards = headingAt(progressAt(x, z));
    const to = {
      x: x + vx * RAM_LEAD + Math.sin(forwards) * RAM_AHEAD,
      z: z + vz * RAM_LEAD + Math.cos(forwards) * RAM_AHEAD,
    };
    return isOverRoad(to.x, to.z) ? to : null;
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

  /** Wait for the countdown, and perhaps earn a boost. */
  #start(locked: number): Input {
    if (this.#startAt === null) {
      const good = this.random() < this.#skill.starts;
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
    aim.far = Math.max(0, aim.far - AIM_SPEED * this.#skill.aim * DT);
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
    // These would take it back the way it came.
    const isPush = racer.weapon === "blink" || racer.weapon === "flamethrower";
    if (isPush && this.#isBackwards) return false;
    if (racer.weapon === "blink") {
      const { x, z } = blinkTo(world, racer.car);
      if (!isOverRoad(x, z)) return false;
    }
    this.#holding++;
    const patience = this.#patience();
    // On its roof, a mortar might get it back on its wheels.
    const shot = racer.weapon === "mortar" && isStranded(racer.car)
      ? "good"
      : racer.weapon === "blink"
      ? this.#judgeBlink(racer, world, isSeen)
      : racer.weapon === "flamethrower"
      ? this.#judgeFlames(racer, world, isSeen)
      : judgeShot(world, racer);
    if (shot === "bad") this.#firing = 0;
    else if (shot === "good" || this.#holding > PATIENCE_TICKS * patience) {
      if (this.#firing > 0 || this.random() < this.#noticeChance()) {
        this.#firing = FIRE_ON_TICKS;
      }
    } // Let go of a laser, and it would have to charge all over again.
    else if (this.#firing > 0 && racer.charge === 0) this.#firing--;
    return this.#firing > 0;
  }

  /** How much of its patience it has left, and how quick it is to fire. */
  #patience() {
    return 1 + (BORED_PATIENCE - 1) * this.#boredom();
  }
  #noticeChance() {
    return NOTICE_CHANCE * this.#skill.aim *
      (1 + (BORED_NOTICE - 1) * this.#boredom());
  }

  /** Whether it's time to use a weapon that also gets it further ahead. */
  #wantsGround(racer: Racer, world: World) {
    return fromLeader(world, racer) > CATCH_UP_BEHIND * MAX_IN_VIEW ||
      this.#holding >= GET_AHEAD_TICKS * this.#patience();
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
    // It still has to slow down for the next bend, from the speed that it gains.
    const then = lineAt(progress + ahead * FLAME_SECONDS);
    const faster = ahead + FLAME_THRUST * FLAME_SECONDS;
    return isStraight && faster < then.limit ? "good" : null;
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
    // It still has to slow down for the next bend after that.
    const speed = Math.hypot(car.vx, car.vz);
    return gained > BLINK_ALONG * BLINK_DISTANCE &&
        speed < lineAt(progress + BLINK_DISTANCE).limit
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
