/**
 * The giant snake: coiled up on the roof of whoever picked it up until they
 * fire. Then it shoots off down the track after whoever is next in its way,
 * shoving cars aside as it slithers past. The same rules as in sim.ts apply: no
 * clocks and no randomness.
 *
 * It lives along the track: how far round it is, and how far to the right of
 * the middle of the road. So it never leaves the road, and takes any bend.
 */
import { CAR_WIDTH } from "./body.ts";
import { blastFaves, LEG_REACH } from "./fave.ts";
import {
  bumpersOf,
  type Car,
  DT,
  hasFallen,
  isAirborne,
  topSpeed,
} from "./sim.ts";
import { rightOf } from "./guide.ts";
import {
  bendsAhead,
  besideTrack,
  headingAt,
  heightAbove,
  heightNear,
  LAP_LENGTH,
  placeAt,
  progressAt,
  roomFrom,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
} from "./track.ts";
import {
  explode,
  hurt,
  knockbackOf,
  MINE_BLAST_DISTANCE,
  nextShotId,
  setOffMines,
  widthOf,
} from "./weapons.ts";
import { type Effect, isAlive, type Racer, type World } from "./world.ts";

/** Two thirds as wide as a normal car, whatever the size of the cars. */
export const SNAKE_RADIUS = 2 / 3 * CAR_WIDTH / 2;
/** From its head to the tip of its tail, in metres. */
export const SNAKE_LENGTH = 14;
/** The last part of it, which gets thinner and thinner. */
const TAIL = 7;
/**
 * It goes round and round until the round is over. With more than this many
 * about, which takes a long practice, the oldest one goes.
 */
export const MAX_SNAKES = 8;

/** It's this many times as fast as any car, so that it gets past those it hits. */
const LEAD = 1.25;
export const snakeSpeed = () => LEAD * topSpeed();
/** In bends as tight as the wharf's, where everyone is slower. */
const BEND_SPEED = 32;
/** So this is how hard it corners, in m/s²: the wider the bend, the faster. */
const CORNERING = BEND_SPEED ** 2 / TURN_RADIUS;
/** It leaves the roof this much faster than the car. */
const LAUNCH_SPEED = 38;
/** How hard it speeds up and slows down, in m/s². */
const SPEED_UP = 40;
const SLOW_DOWN = 60;
/** How fast it moves across the road to get in line with a car. */
const ASIDE_SPEED = 11;

/** How far it slithers to either side, how long a wave is, and how many a second. */
const WAVE = 1.1;
const WAVE_LENGTH = 7.5;
const WAVE_RATE = 2;
/** The head sways less than the rest, by this part. The body catches up by here. */
const HEAD_SWAY = 0.45;
const SWAY_FROM = 4;
/** Room to keep from the edge of the road, to clear the posts of arches. */
const EDGE_MARGIN = 0.8;
const MAX_ASIDE = TRACK_HALF_WIDTH - EDGE_MARGIN - WAVE - SNAKE_RADIUS;
/** It moves over this long before the road gets narrower. */
const NARROW_SIGHT = 30;

/** The part at the front that hurts cars, once each time it reaches them. */
const HEAD_LENGTH = 2;
const BITE_DAMAGE = 28;
/** How hard that throws them, in m/s, and how fast it turns them. */
const BITE_HOP = 4;
const BITE_SPIN = 3; // radians per second
/** Any part of it shoves cars to the side, at least this fast... */
const SHOVE_SPEED = 8;
/** ...and out of its way by at most this far per tick. */
const MAX_SHIFT = 0.35;
/** How finely to look for cars along its body, in metres. */
const STEP = 0.7;
/** Cars this far ahead of it can be hurt again. */
const CLEAR_AHEAD = 6;

export interface Snake {
  id: number;
  owner: number;
  /** Where its head is, without the slithering. */
  x: number;
  y: number;
  z: number;
  /** Of its head: metres along the lap. This keeps counting up. */
  progress: number;
  /** Metres to the right of the middle of the road. */
  aside: number;
  /** What that was at every whole metre behind the head, the nearest first. */
  trail: number[];
  speed: number;
  /** Ticks since it was fired, and metres. */
  age: number;
  travelled: number;
  /** It goes through whoever fired it, until it has got away from them. */
  isClear: boolean;
  /** For the effect when it's killed, which any hit does. */
  splatId: number;
  isHit: boolean;
  /** It takes the bomb off any car it touches: ticks until that goes off. */
  fuse: number;
  boomId: number;
  /** Cars it has hurt, that aren't ahead of it again yet. */
  bitten: number[];
}

/** From one place on the lap to another: the shorter way, so maybe negative. */
function gapTo(from: number, to: number) {
  const gap = to - from;
  return gap - Math.round(gap / LAP_LENGTH) * LAP_LENGTH;
}

/** Whoever is next along the track, from some place on the lap. */
export function nextAhead(world: World, progress: number, except?: number) {
  let found: Racer | null = null;
  let nearest = Infinity;
  for (const r of world.racers) {
    if (r.id === except || !isAlive(r) || hasFallen(r.car)) continue;
    const gap = gapTo(progress, progressAt(r.car.x, r.car.z));
    if (gap > 0 && gap < nearest) [found, nearest] = [r, gap];
  }
  return found && { racer: found, gap: nearest };
}

/** How fast a car goes along the track. */
function paceOf({ x, z, vx, vz }: Car) {
  const heading = headingAt(progressAt(x, z));
  return vx * Math.sin(heading) + vz * Math.cos(heading);
}

export function launchSnake(world: World, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  const { progress, aside } = besideTrack(car.x, car.z);
  const { x, y, z } = car;
  const snake: Snake = {
    id: nextShotId(racer),
    owner: racer.id,
    x,
    y: heightNear(x, z),
    z,
    progress,
    aside,
    trail: Array(SNAKE_LENGTH + 2).fill(aside),
    speed: Math.max(0, paceOf(car)) + LAUNCH_SPEED,
    age: 0,
    travelled: 0,
    isClear: false,
    splatId: nextShotId(racer),
    isHit: false,
    fuse: 0,
    boomId: nextShotId(racer),
    bitten: [],
  };
  world.snakes.push(snake);
  if (world.snakes.length > MAX_SNAKES) world.snakes.shift();
  effects.push({ kind: "hiss", id: snake.id, x, y, z });
}

/** How thick it is this far behind its head, from the middle to the outside. */
export const thicknessAt = (behind: number) =>
  SNAKE_RADIUS *
  Math.sqrt(Math.max(0, Math.min(1, (SNAKE_LENGTH - behind) / TAIL)));

/** How far to the right of the line it was, this far behind its head. */
function asideAt({ progress, aside, trail }: Snake, behind: number) {
  const past = progress - Math.floor(progress);
  if (behind < past) return aside + (trail[0] - aside) * behind / past;
  const i = Math.min(trail.length - 1, Math.floor(behind - past));
  const next = trail[Math.min(trail.length - 1, i + 1)];
  return trail[i] + (next - trail[i]) * Math.min(1, behind - past - i);
}

/**
 * Where the middle of its body is, this far behind its head, and which way
 * is right there. Give an age to see it slither in between
 * ticks.
 */
export function bodyAt(snake: Snake, behind: number, age = snake.age) {
  const progress = snake.progress - behind;
  const right = rightOf(headingAt(progress));
  const sway = HEAD_SWAY + (1 - HEAD_SWAY) * Math.min(1, behind / SWAY_FROM);
  const phase = 2 * Math.PI *
    (WAVE_RATE * age * DT - behind / WAVE_LENGTH);
  const aside = asideAt(snake, behind) + WAVE * sway * Math.sin(phase);
  return {
    ...placeAt({ progress, aside }),
    rightX: right.x,
    rightZ: right.z,
  };
}

/** How fast it would like to go, here and now. */
function wantedSpeed(world: World, { owner, progress }: Snake) {
  // Cars that catch up have a boost, and mustn't catch their own snake.
  const racer = world.racers.find((r) => r.id === owner);
  const pace = racer && isAlive(racer) ? paceOf(racer.car) : 0;
  let wanted = Math.max(snakeSpeed(), LEAD * pace);
  // Slow down in time for the bends.
  const sight = wanted ** 2 / (2 * SLOW_DOWN);
  for (const { room, radius } of bendsAhead(progress, sight)) {
    const limit = Math.sqrt(CORNERING * radius + 2 * SLOW_DOWN * room);
    wanted = Math.min(wanted, limit);
  }
  return wanted;
}

function move(world: World, snake: Snake) {
  const wanted = wantedSpeed(world, snake);
  snake.speed += Math.max(
    -SLOW_DOWN * DT,
    Math.min(SPEED_UP * DT, wanted - snake.speed),
  );
  const before = Math.floor(snake.progress);
  snake.progress += snake.speed * DT;
  snake.travelled += snake.speed * DT;

  const prey = nextAhead(
    world,
    snake.progress,
    snake.isClear ? undefined : snake.owner,
  );
  const to = prey ? besideTrack(prey.racer.car.x, prey.racer.car.z).aside : 0;
  const most = Math.max(
    0,
    MAX_ASIDE - TRACK_HALF_WIDTH + roomFrom(snake.progress, NARROW_SIGHT),
  );
  const change = Math.max(-most, Math.min(most, to)) - snake.aside;
  const step = ASIDE_SPEED * DT;
  snake.aside += Math.max(-step, Math.min(step, change));
  for (let i = before; i < Math.floor(snake.progress); i++) {
    snake.trail.unshift(snake.aside);
    snake.trail.pop();
  }

  Object.assign(snake, placeAt(snake));
}

/** How much of it has left the roof, from the head, in metres. */
export const looseLength = ({ travelled }: Snake) =>
  Math.min(SNAKE_LENGTH, travelled);

/** Where a car is deepest inside its body, if it is. */
function findTouch(snake: Snake, car: Car) {
  let deepest = 0;
  let touch: ReturnType<typeof bodyAt> & { behind: number } | null = null;
  const length = looseLength(snake);
  for (let behind = 0; behind <= length; behind += STEP) {
    const at = bodyAt(snake, behind);
    const reach = thicknessAt(behind) + widthOf(car);
    for (const o of bumpersOf(car)) {
      const overlap = reach - Math.hypot(
        car.x + Math.sin(car.heading) * o - at.x,
        car.z + Math.cos(car.heading) * o - at.z,
      );
      if (overlap > deepest) [deepest, touch] = [overlap, { ...at, behind }];
    }
  }
  return touch && { ...touch, overlap: deepest };
}

/** Shove a car to one side, and hurt it if that's what the head ran into. */
function shove(world: World, snake: Snake, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  if (hasFallen(car) || heightAbove(car) > 2 * SNAKE_RADIUS) return;
  const gap = gapTo(snake.progress, progressAt(car.x, car.z));
  if (gap > CLEAR_AHEAD) {
    snake.bitten = snake.bitten.filter((id) => id !== racer.id);
  }
  const reach = 4 * car.size;
  if (gap > reach || gap < -SNAKE_LENGTH - reach) return;
  const touch = findTouch(snake, car);
  if (!touch) return;
  if (racer.fuse > 0 && snake.fuse === 0) {
    snake.fuse = racer.fuse;
    racer.fuse = 0;
  }
  const { rightX, rightZ, behind, overlap } = touch;
  // Never forwards, or it would push them along in front of it.
  const side = (car.x - touch.x) * rightX + (car.z - touch.z) * rightZ < 0
    ? -1
    : 1;
  const [ax, az] = [rightX * side, rightZ * side];
  const shift = Math.min(overlap, MAX_SHIFT);
  car.x += ax * shift;
  car.z += az * shift;
  const knockback = knockbackOf(world);
  const more = SHOVE_SPEED * knockback - car.vx * ax - car.vz * az;
  if (more > 0) {
    car.vx += ax * more;
    car.vz += az * more;
  }
  if (behind > HEAD_LENGTH || snake.bitten.includes(racer.id)) return;
  snake.bitten.push(racer.id);
  hurt(world, racer, BITE_DAMAGE);
  if (!isAirborne(car)) car.vy = Math.max(car.vy, BITE_HOP * knockback);
  car.yawRate += side * BITE_SPIN * knockback;
  const { x, y, z } = car;
  effects.push({ kind: "bite", id: nextShotId(racer), x, y, z });
}

/** Whether it's well past whoever fired it, or they got ahead of it. */
function hasLeft(world: World, snake: Snake) {
  const car = world.racers.find((r) => r.id === snake.owner)?.car;
  if (!car) return true;
  const gap = gapTo(snake.progress, progressAt(car.x, car.z));
  return gap > CLEAR_AHEAD || gap < -SNAKE_LENGTH - 2 * car.size;
}

/** Metres between the pieces it falls into. */
const PIECE = 1.4;

function splat(snake: Snake): Effect {
  const body = [];
  for (let behind = 0; behind <= looseLength(snake); behind += PIECE) {
    const { x, y, z } = bodyAt(snake, behind);
    body.push({ x, y, z });
  }
  return { kind: "splat", id: snake.splatId, ...body[0], body };
}

export function stepSnakes(world: World, effects: Effect[]) {
  const dying = world.snakes.filter((s) => s.isHit || s.fuse === 1);
  world.snakes = world.snakes.filter((s) => !dying.includes(s));
  for (const snake of dying) {
    effects.push(splat(snake));
    if (snake.fuse === 0) continue;
    const { x, y, z } = bodyAt(snake, 0);
    effects.push(explode(world, { id: snake.boomId, x, y, z }));
    setOffMines(world, { x, y, z }, MINE_BLAST_DISTANCE, effects);
  }
  for (const snake of world.snakes) {
    snake.age++;
    if (snake.fuse > 0) snake.fuse--;
    move(world, snake);
    snake.isClear ||= hasLeft(world, snake);
    // It goes right through a Fave.
    const head = bodyAt(snake, 0);
    if (snake.travelled > 1) blastFaves(world, head, SNAKE_RADIUS + LEG_REACH);
    for (const r of world.racers) {
      if (r.id === snake.owner && !snake.isClear) continue;
      shove(world, snake, r, effects);
    }
  }
}
