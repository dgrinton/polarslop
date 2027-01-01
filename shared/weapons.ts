/** What each weapon does. Tune them here. */
import {
  applyExplosion,
  backfire,
  BUMPER_OFFSET,
  BUMPER_RADIUS,
  bumpersOf,
  type Car,
  CAR_HEIGHT,
  DT,
  GRAVITY,
  hasFallen,
  isAirborne,
  isStranded,
  sameHeight,
  stepCar,
  thrust,
  topple,
} from "./sim.ts";
import { type Orientation, type Sized, spotOn } from "./body.ts";
import {
  heightAbove,
  heightNear,
  isOverRoad,
  MAX_PLAYERS,
  onRoad,
  SEA_LEVEL,
  surfaceAt,
  wallAlong,
} from "./track.ts";
import { canDropBall, dropBall } from "./ball.ts";
import { blink } from "./blink.ts";
import { lightFuse } from "./bomb.ts";
import { launchFave } from "./fave.ts";
import {
  blastFragile,
  fragileAt,
  type Part,
  touchesFragile,
} from "./fragile.ts";
import { launchSnake } from "./snake.ts";
import { isLaunched, launch } from "./quadcopter.ts";
import {
  type Effect,
  isAlive,
  MAX_HEALTH,
  MIN_HEALTH,
  type Mine,
  type Racer,
  type Shell,
  type World,
} from "./world.ts";

/** ammo: shots, or ticks of fuel or battery. reload: ticks between shots. */
export const WEAPONS = {
  mortar: { ammo: 1, reload: 0 },
  machinegun: { ammo: 30, reload: 5 },
  flamethrower: { ammo: 100, reload: 0 },
  oil: { ammo: 1, reload: 0 },
  flashbang: { ammo: 1, reload: 0 },
  shotgun: { ammo: 3, reload: 20 },
  mine: { ammo: 1, reload: 0 },
  laser: { ammo: 1, reload: 0 },
  quadcopter: { ammo: 200, reload: 0 },
  fave: { ammo: 1, reload: 0 },
  blink: { ammo: 1, reload: 0 },
  snake: { ammo: 1, reload: 0 },
  // Nobody ever holds this one: it turns their car into a bomb instead.
  bomb: { ammo: 0, reload: 0 },
  ball: { ammo: 1, reload: 0 },
} as const;
export type Weapon = keyof typeof WEAPONS;
export const WEAPON_NAMES = Object.keys(WEAPONS) as Weapon[];

/** Of mortar shells and missiles. */
export const PROJECTILE_RADIUS = 0.3;
/** Height of guns above the ground. */
export const MUZZLE_HEIGHT = 0.7;
const MUZZLE_OFFSET = 2.2;

/**
 * Where things come out of the weapons on a car's roof, for spotOn. These have
 * to match weapon_models.ts.
 */
export const MOUTHS = {
  mortar: { y: 2.34, z: 0.34 },
  machinegun: { y: 1.64, z: 1.45 },
  flamethrower: { y: 1.6, z: -1.98 },
  shotgun: { y: 1.6, z: -0.3 },
  laser: { y: 1.68, z: 1.3 },
};
/** The same for the middles of a quadcopter's rotors. */
export const ROTORS = [-0.78, 0.78].flatMap((x) =>
  [-1.02, 0.42].map((z) => ({ x, y: 1.8, z }))
);

const SHELL_SPEED = 28; // forwards, on top of the car's own forward speed
const SHELL_LOB = 13.2; // upwards; with the above, lands about 34 m ahead
/** They start at least this high, even from a car on its roof. */
const SHELL_MIN_HEIGHT = 1.2;
/**
 * Seconds until a shell comes down to the road, however far it goes, if that's
 * this much higher up than the car.
 */
const shellFlight = ({ size }: Sized, rise = 0) =>
  (SHELL_LOB + Math.sqrt(Math.max(
    0,
    SHELL_LOB ** 2 + 2 * GRAVITY * (MOUTHS.mortar.y * size - rise),
  ))) / GRAVITY;
/** Where a mortar lands without a target, if the car keeps its speed. */
export const mortarDistance = (car: Sized) =>
  SHELL_SPEED * shellFlight(car) + MOUTHS.mortar.z * car.size;
/** It aims by itself at cars this far away, and this far to either side. */
export const MORTAR_MIN_RANGE = 8;
export const MORTAR_MAX_RANGE = 55;
const MORTAR_AIM = 20 * Math.PI / 180;
export const BLAST_DAMAGE = 160; // at the centre

export const GUN_RANGE = 70; // also the length of the laser sight
const BULLET_DAMAGE = 5.6;
const BULLET_PUSH = 0.5;
const BULLET_SPREAD = 0.015; // radians either side
/** The gun turns this far by itself, either way, to aim at something. */
const AUTO_AIM = 4 * Math.PI / 180;

export const FLAME_RANGE = 9;
const FLAME_DAMAGE = 1.2; // per tick
/** How hard it pushes the car that fires it, in m/s². */
export const FLAME_THRUST = 5;
const FLAME_WIDENING = 0.3;

export const SLICK_RADIUS = 2.5;
/** Long enough to often still be there in the next round. */
const SLICK_TICKS = 60 * 60;
/** Cars can't slip on their own oil for this long, so they can get clear. */
export const SLICK_FRESH_TICKS = 60;
/** How long it lasts once a flamethrower has set it alight. */
const SLICK_BURN_TICKS = 3 * 60;
/** Oil comes out as this many spots, this many ticks apart, to alternate sides. */
const SLICK_SPOTS = 4;
const SLICK_DELAY = 8;
const SLICK_ASIDE = 0.8;
/** Wheels stay slippery for this long after leaving a slick. */
const OILED_TICKS = 120;

export const MINE_RADIUS = 0.6;
const MINE_TRIGGER_DISTANCE = 2;
/** Blasts set off mines, and take down Faves and snakes, from this far away. */
export const MINE_BLAST_DISTANCE = 5;
/** Bullets hit mines that they pass this close to, from the middle. */
const MINE_WIDTH = 1;
const MINE_ARMING_TICKS = 25;

/** How far behind the car oil and mines are dropped. */
const DROP_OFFSET = 2.5;

/**
 * How long everyone is blinded, and the last part of that, when the white fades.
 * Missiles lose track of their target for all of it, and bots let go of the
 * controls until it has faded halfway.
 */
export const BLIND_TICKS = 120;
export const BLIND_FADE_TICKS = 100;

export const SHOTGUN_RANGE = 7;
const SHOTGUN_DAMAGE = 36; // less with distance, down to half
const SHOTGUN_PUSH = 12;
const SHOTGUN_HOP = 5;
const SHOTGUN_SPIN = 2.5; // radians per second
const SHOTGUN_WIDENING = 0.35;

/** Hold fire for this long to charge a laser. Letting go starts it again. */
export const CHARGE_TICKS = 120;
export const LASER_RANGE = 150;
/** Half the width of the beam. */
export const LASER_RADIUS = 1.1;
const LASER_DAMAGE = 64;
const LASER_PUSH = 14;
const LASER_HOP = 6;
const LASER_SPIN = 3; // radians per second
/** It also throws aside cars that it misses by less than this, but unharmed. */
export const LASER_WAVE = 6;
/** How hard, for those it only just misses. It fades with distance. */
const WAVE_PUSH = 7;
const WAVE_HOP = 10;
const WAVE_SPIN = 2.5; // radians per second

export function giveWeapon(racer: Racer, weapon: Weapon) {
  if (weapon === "bomb") {
    lightFuse(racer);
    return;
  }
  racer.weapon = weapon;
  racer.ammo = WEAPONS[weapon].ammo;
  racer.charge = 0;
  racer.tipped = 0;
  // A moment to see what it is, if the trigger is already held down.
  racer.reload = 30;
}

/** Fire the current weapon, which must be loaded. */
export function fireWeapon(world: World, racer: Racer, effects: Effect[]) {
  const { weapon, car } = racer;
  if (!weapon) return;
  if (weapon === "quadcopter") {
    // It isn't gone until the car has landed: see quadcopter.ts.
    if (!isLaunched(racer)) launch(racer);
    return;
  }
  // These need ground to lie on.
  if ((weapon === "oil" || weapon === "mine") && !canDrop(world, car)) return;
  if (weapon === "ball" && !canDropBall(world, car)) return;
  if (weapon === "laser") {
    if (++racer.charge < CHARGE_TICKS) return;
    racer.charge = 0;
    fireLaser(world, racer, effects);
  } else if (weapon === "mortar") fireMortar(world, racer, effects);
  else if (weapon === "machinegun") fireBullet(world, racer, effects);
  else if (weapon === "flamethrower") burn(world, racer, effects);
  else if (weapon === "oil") racer.spilling = SLICK_SPOTS * SLICK_DELAY;
  else if (weapon === "mine") dropMine(world, racer);
  else if (weapon === "shotgun") fireShotgun(world, racer, effects);
  else if (weapon === "fave") launchFave(world, racer, effects);
  else if (weapon === "blink") blink(world, racer, effects);
  else if (weapon === "snake") launchSnake(world, racer, effects);
  else if (weapon === "ball") dropBall(world, racer);
  else {for (const r of [...world.racers, ...world.missiles]) {
      r.blind = BLIND_TICKS;
    }}

  racer.reload = WEAPONS[weapon].reload;
  if (--racer.ammo <= 0) racer.weapon = null;
}

/** An id no other shot has, that client and server agree on. */
export function nextShotId(racer: Pick<Racer, "id" | "shots">) {
  return racer.shots++ * MAX_PLAYERS + racer.id;
}

/** The id of whoever a shot is from. */
export const shooterOf = ({ id }: { id: number }) => id % MAX_PLAYERS;

/** Never knocks anyone out by itself. */
export function hurt({ rules }: World, racer: Racer, usual: number) {
  const damage = usual * rules.damage / 100;
  if (racer.health <= MIN_HEALTH) return;
  racer.health = Math.max(MIN_HEALTH, racer.health - damage);
}

/** How hard weapons throw cars about, compared to the usual. */
export const knockbackOf = ({ rules }: World) => rules.knockback / 100;

/** Throw a car upwards, unless it's in the air already. */
function hop(car: Car, speed: number) {
  if (!isAirborne(car)) car.vy = Math.max(car.vy, speed);
}

/**
 * Cars other than the shooter that can be hit: about as high above the road, as
 * shots follow the slope.
 */
function targets(world: World, shooter: Racer) {
  const above = ({ car }: Racer) => ({ y: heightAbove(car), size: car.size });
  return world.racers.filter((r) =>
    r !== shooter && !hasFallen(r.car) && sameHeight(above(r), above(shooter))
  );
}

function isWallBetween(
  { walls }: World,
  a: Car,
  b: Pick<Car, "x" | "y" | "z">,
) {
  const height = Math.min(a.y, b.y) + MUZZLE_HEIGHT;
  return wallAlong(walls, a.x, a.z, b.x - a.x, b.z - a.z, height) <= 1;
}

/**
 * Where a machinegun's shots should be drawn from. They really fly level, from
 * the middle of the car at MUZZLE_HEIGHT.
 */
export const barrelsOf = (
  car: Pick<Car, "x" | "y" | "z"> & Orientation & Sized,
) => spotOn(car, MOUTHS.machinegun);

/** How far something straight gets before there's a wall. */
function reach(
  { walls }: World,
  { x, y, z, heading }: Pick<Car, "x" | "y" | "z" | "heading">,
  range: number,
) {
  const dx = Math.sin(heading) * range;
  const dz = Math.cos(heading) * range;
  return range *
    Math.min(1, wallAlong(walls, x, z, dx, dz, y + MUZZLE_HEIGHT));
}

/**
 * Where a straight shot from a car ends up, and what it hits, if anything. Shots
 * from the road hit live mines too, and any hit a Fave or a snake.
 */
export function castRay(
  world: World,
  shooter: Racer,
  from: Pick<Car, "x" | "y" | "z" | "heading"> = shooter.car,
) {
  const { x, z, heading } = from;
  const dx = Math.sin(heading);
  const dz = Math.cos(heading);
  let distance = reach(world, from, GUN_RANGE);
  let target: Racer | null = null;
  let mine: Mine | null = null;
  let fragile: Part["of"] | null = null;
  for (const r of targets(world, shooter)) {
    const radius = BUMPER_RADIUS * r.car.size;
    for (const o of bumpersOf(r.car)) {
      const cx = r.car.x + Math.sin(r.car.heading) * o - x;
      const cz = r.car.z + Math.cos(r.car.heading) * o - z;
      const along = cx * dx + cz * dz;
      const aside = cx * dz - cz * dx;
      if (along < 0 || Math.abs(aside) > radius) continue;
      const hit = along - Math.sqrt(radius ** 2 - aside ** 2);
      if (hit < distance) [distance, target] = [hit, r];
    }
  }
  for (const m of heightAbove(from) < MUZZLE_HEIGHT ? world.mines : []) {
    const along = (m.x - x) * dx + (m.z - z) * dz;
    const aside = (m.x - x) * dz - (m.z - z) * dx;
    if (m.arming > 0 || along < 0 || Math.abs(aside) > MINE_WIDTH) continue;
    if (along < distance) [distance, target, mine] = [along, null, m];
  }
  for (const p of fragileAt(world, heightAbove(from) + MUZZLE_HEIGHT)) {
    const along = (p.x - x) * dx + (p.z - z) * dz;
    const aside = (p.x - x) * dz - (p.z - z) * dx;
    if (along < 0 || Math.abs(aside) > p.radius) continue;
    if (along < distance) {
      [distance, target, mine, fragile] = [along, null, null, p.of];
    }
  }
  const end = { x: x + dx * distance, z: z + dz * distance };
  const y = heightNear(end.x, end.z) +
    (mine ? 0 : heightAbove(from) + MUZZLE_HEIGHT);
  return { ...{ distance, target, mine, fragile }, ...end, y };
}

/** How finely it looks for a snake to point at, along its body, in metres. */
const AIM_STEP = 2.8;

/**
 * Which way a machinegun points: at the car nearest to straight ahead, out of
 * those it could hit, or else at a mine, a Fave or a snake.
 */
export function aimGun(
  world: World,
  shooter: Racer,
  from: Pick<Car, "x" | "y" | "z" | "heading"> = shooter.car,
) {
  let best = from.heading;
  let least = AUTO_AIM;
  const consider = (
    { x, z }: { x: number; z: number },
    canHit: (hit: ReturnType<typeof castRay>) => boolean,
  ) => {
    const turn = Math.atan2(x - from.x, z - from.z) - from.heading;
    const error = Math.atan2(Math.sin(turn), Math.cos(turn));
    if (Math.abs(error) >= least) return;
    const heading = from.heading + error;
    if (!canHit(castRay(world, shooter, { ...from, heading }))) return;
    best = heading;
    least = Math.abs(error);
  };
  for (const r of world.racers) {
    if (r !== shooter && isAlive(r)) consider(r.car, (h) => h.target === r);
  }
  if (least < AUTO_AIM) return best;
  for (const m of world.mines) consider(m, (h) => h.mine === m);
  for (
    const p of fragileAt(
      world,
      heightAbove(from) + MUZZLE_HEIGHT,
      AIM_STEP,
    )
  ) {
    consider(p, (h) => h.fragile === p.of);
  }
  return best;
}

function fireBullet(world: World, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  const id = nextShotId(racer);
  // Scattered, but the same way on client and server.
  const spread = ((racer.shots * 7) % 11 / 5 - 1) * BULLET_SPREAD;
  const heading = aimGun(world, racer) + spread;
  const hit = castRay(world, racer, { ...car, heading });
  if (hit.target) {
    hurt(world, hit.target, BULLET_DAMAGE);
    const push = BULLET_PUSH * knockbackOf(world);
    hit.target.car.vx += Math.sin(heading) * push;
    hit.target.car.vz += Math.cos(heading) * push;
  } else if (hit.mine) blowUp(world, [hit.mine], effects);
  else if (hit.fragile) hit.fragile.isHit = true;
  effects.push({
    kind: "bullet",
    id,
    ...barrelsOf(car),
    toX: hit.x,
    toY: hit.y,
    toZ: hit.z,
  });
}

/** Whether a flame should be drawn behind this car. */
export function isFlaming(world: World, racer: Racer) {
  return racer.weapon === "flamethrower" && racer.input.fire &&
    racer.reload === 0 && world.locked === 0 && isAlive(racer);
}

function burn(world: World, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  thrust(car, FLAME_THRUST);
  for (const target of targets(world, racer)) {
    if (isInFlame(world, car, target.car, widthOf(target.car))) {
      hurt(world, target, FLAME_DAMAGE);
    }
  }
  for (const p of fragileAt(world, heightAbove(car) + MUZZLE_HEIGHT)) {
    if (isInFlame(world, car, { ...p, y: car.y }, p.radius)) p.of.isHit = true;
  }
  if (isAirborne(car)) return;
  for (const s of world.slicks) {
    if (s.burning || !isInFlame(world, car, onRoad(s), SLICK_RADIUS)) {
      continue;
    }
    s.burning = true;
    s.ticks = Math.min(s.ticks, SLICK_BURN_TICKS);
  }
  const mines = world.mines.filter((m) =>
    m.arming === 0 && isInFlame(world, car, onRoad(m), MINE_RADIUS)
  );
  blowUp(world, mines, effects);
}

/** Half of what flames and shots have to hit. */
export const widthOf = ({ size }: Sized) => BUMPER_RADIUS * size;

/** Whether a flame from the back of a car reaches something this wide. */
export function isInFlame(
  world: World,
  car: Car,
  to: Pick<Car, "x" | "y" | "z">,
  radius: number,
) {
  const bx = -Math.sin(car.heading);
  const bz = -Math.cos(car.heading);
  const dx = to.x - car.x;
  const dz = to.z - car.z;
  const along = dx * bx + dz * bz;
  const aside = Math.abs(dx * bz - dz * bx);
  return along >= 0 && along <= FLAME_RANGE + MUZZLE_OFFSET * car.size &&
    aside <= radius + along * FLAME_WIDENING && !isWallBetween(world, car, to);
}

/**
 * Whether a shotgun, which fires to all four sides, reaches another car: which
 * way that shot goes, and how strong it still is.
 */
export const shotgunHit = (world: World, car: Car, to: Car) =>
  // It counts from bumper to bumper.
  shotgunReach(
    world,
    car,
    to,
    widthOf(to),
    SHOTGUN_RANGE +
      (BUMPER_OFFSET + BUMPER_RADIUS) * (car.size + to.size - 2),
  );

/** The same for anything this wide, within some range. */
function shotgunReach(
  world: World,
  car: Car,
  to: Pick<Car, "x" | "y" | "z">,
  radius: number,
  range: number,
) {
  const dx = to.x - car.x;
  const dz = to.z - car.z;
  for (let quarter = 0; quarter < 4; quarter++) {
    const angle = car.heading + quarter * Math.PI / 2;
    const ax = Math.sin(angle);
    const az = Math.cos(angle);
    const along = dx * ax + dz * az;
    const aside = Math.abs(dx * az - dz * ax);
    if (along < 0 || along > range) continue;
    if (aside > radius + along * SHOTGUN_WIDENING) continue;
    if (isWallBetween(world, car, to)) return null;
    return { ax, az, strength: 1 - along / range / 2 };
  }
  return null;
}

function fireShotgun(world: World, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  for (const target of targets(world, racer)) {
    const hit = shotgunHit(world, car, target.car);
    if (!hit) continue;
    const { ax, az, strength } = hit;
    hurt(world, target, SHOTGUN_DAMAGE * strength);
    const knockback = knockbackOf(world);
    const push = SHOTGUN_PUSH * strength * knockback;
    target.car.vx += ax * push;
    target.car.vz += az * push;
    hop(target.car, SHOTGUN_HOP * knockback);
    topple(target.car, ax, az, SHOTGUN_SPIN * strength * knockback);
  }
  for (const p of fragileAt(world, heightAbove(car) + MUZZLE_HEIGHT)) {
    const at = { ...p, y: car.y };
    if (shotgunReach(world, car, at, p.radius, SHOTGUN_RANGE)) {
      p.of.isHit = true;
    }
  }
  const { heading, pitch, roll } = car;
  effects.push({
    kind: "shotgun",
    id: nextShotId(racer),
    ...spotOn(car, MOUTHS.shotgun),
    heading,
    pitch,
    roll,
  });
  if (isAirborne(car)) return;
  const mines = world.mines.filter((m) =>
    m.arming === 0 &&
    shotgunReach(world, car, onRoad(m), MINE_RADIUS, SHOTGUN_RANGE)
  );
  blowUp(world, mines, effects);
}

/** Where a laser fired from here would end. Cars don't stop it. */
export function laserEnd(
  world: World,
  from: Pick<Car, "x" | "y" | "z" | "heading">,
) {
  const distance = reach(world, from, LASER_RANGE);
  const x = from.x + Math.sin(from.heading) * distance;
  const z = from.z + Math.cos(from.heading) * distance;
  const y = heightNear(x, z) + heightAbove(from) + MUZZLE_HEIGHT;
  return { x, y, z, distance };
}

/** Whether a laser as long as this touches something this wide. */
function isInBeam(
  { x, z, heading }: Car,
  length: number,
  to: { x: number; z: number },
  radius: number,
) {
  const dx = to.x - x;
  const dz = to.z - z;
  const along = dx * Math.sin(heading) + dz * Math.cos(heading);
  const aside = Math.abs(dx * Math.cos(heading) - dz * Math.sin(heading));
  return along > 0 && along < length + radius && aside < LASER_RADIUS + radius;
}

/** Everyone that a laser would go through. */
export function laserHits(world: World, shooter: Racer) {
  const { car } = shooter;
  const { distance } = laserEnd(world, car);
  return targets(world, shooter).filter((r) =>
    bumpersOf(r.car).some((o) => {
      const end = {
        x: r.car.x + Math.sin(r.car.heading) * o,
        z: r.car.z + Math.cos(r.car.heading) * o,
      };
      return isInBeam(car, distance, end, widthOf(r.car));
    })
  );
}

/** Throw cars beside a laser's beam up and away from it. */
function pushAside(world: World, shooter: Racer, length: number) {
  const { car } = shooter;
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  const hits = laserHits(world, shooter);
  for (const r of targets(world, shooter)) {
    if (hits.includes(r)) continue;
    const dx = r.car.x - car.x;
    const dz = r.car.z - car.z;
    const along = dx * sin + dz * cos;
    if (along < 0 || along > length) continue;
    const aside = dx * cos - dz * sin;
    const miss = Math.abs(aside) - LASER_RADIUS - widthOf(r.car);
    if (miss >= LASER_WAVE) continue;
    const nearest = {
      x: car.x + sin * along,
      y: car.y,
      z: car.z + cos * along,
    };
    if (isWallBetween(world, r.car, nearest)) continue;
    const strength = knockbackOf(world) *
      (1 - Math.max(0, miss) / LASER_WAVE);
    const side = Math.sign(aside);
    const [ax, az] = [cos * side, -sin * side];
    r.car.vx += ax * WAVE_PUSH * strength;
    r.car.vz += az * WAVE_PUSH * strength;
    hop(r.car, WAVE_HOP * strength);
    topple(r.car, ax, az, WAVE_SPIN * strength);
  }
}

function fireLaser(world: World, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  const id = nextShotId(racer);
  const end = laserEnd(world, car);
  const ax = Math.sin(car.heading);
  const az = Math.cos(car.heading);
  // First, as being hit moves cars.
  pushAside(world, racer, end.distance);
  for (const target of laserHits(world, racer)) {
    hurt(world, target, LASER_DAMAGE);
    const knockback = knockbackOf(world);
    target.car.vx += ax * LASER_PUSH * knockback;
    target.car.vz += az * LASER_PUSH * knockback;
    hop(target.car, LASER_HOP * knockback);
    topple(target.car, ax, az, LASER_SPIN * knockback);
  }
  for (const p of fragileAt(world, heightAbove(car) + MUZZLE_HEIGHT)) {
    if (isInBeam(car, end.distance, p, p.radius)) p.of.isHit = true;
  }
  effects.push({
    kind: "laser",
    id,
    ...spotOn(car, MOUTHS.laser),
    toX: end.x,
    toY: end.y,
    toZ: end.z,
  });
  if (isAirborne(car)) return;
  // It's wide enough to reach the road.
  const mines = world.mines.filter((m) =>
    m.arming === 0 && isInBeam(car, end.distance, m, MINE_RADIUS)
  );
  blowUp(world, mines, effects);
}

/** A place on the ground behind a car, and to one side of its path. */
function dropSpot(car: Car, aside = 0) {
  const behind = DROP_OFFSET * car.size;
  const sin = Math.sin(car.heading);
  const cos = Math.cos(car.heading);
  return {
    x: car.x - sin * behind + cos * aside,
    z: car.z - cos * behind - sin * aside,
  };
}

/** Whether there's road there, with no wall in between. */
function isWithinReach(
  { walls }: World,
  car: Car,
  { x, z }: { x: number; z: number },
) {
  // Mines and oil only lie on level road, not on ramps.
  return isOverRoad(x, z) && surfaceAt(x, z)?.y === heightNear(x, z) &&
    wallAlong(walls, car.x, car.z, x - car.x, z - car.z) > 1;
}

function canDrop(world: World, car: Car) {
  return !isAirborne(car) && isWithinReach(world, car, dropSpot(car));
}

/** Leave spots in a zigzag behind a moving car, except where there's no road. */
function spillOil(world: World, racer: Racer) {
  if (racer.spilling === 0) return;
  const { car, spilling } = racer;
  racer.spilling = isAlive(racer) ? spilling - 1 : 0;
  if (!isAlive(racer) || isAirborne(car) || spilling % SLICK_DELAY !== 0) {
    return;
  }
  const side = spilling / SLICK_DELAY % 2 === 0 ? 1 : -1;
  const spot = dropSpot(car, side * SLICK_ASIDE);
  if (!isWithinReach(world, car, spot)) return;
  world.slicks.push({
    id: nextShotId(racer),
    ...spot,
    ticks: SLICK_TICKS,
    fresh: SLICK_FRESH_TICKS,
    burning: false,
  });
}

function dropMine(world: World, racer: Racer) {
  world.mines.push({
    id: nextShotId(racer),
    ...dropSpot(racer.car),
    arming: MINE_ARMING_TICKS,
  });
}

/** Set off live mines that are close to where a shot lands. */
export function setOffMines(
  world: World,
  { x, y, z }: { x: number; y: number; z: number },
  distance: number,
  effects: Effect[],
) {
  blowUp(
    world,
    world.mines.filter((m) =>
      m.arming === 0 &&
      Math.hypot(m.x - x, heightNear(m.x, m.z) - y, m.z - z) < distance
    ),
    effects,
  );
}

function blowUp(world: World, exploding: Mine[], effects: Effect[]) {
  world.mines = world.mines.filter((m) => !exploding.includes(m));
  for (const m of exploding) effects.push(explode(world, onRoad(m)));
}

/** Set off live mines under any car, including whoever dropped them. */
export function stepMines(world: World, effects: Effect[]) {
  for (const m of world.mines) if (m.arming > 0) m.arming--;
  const exploding = world.mines.filter((m) =>
    m.arming === 0 && world.racers.some(({ car }) =>
      !isAirborne(car) &&
      Math.hypot(m.x - car.x, m.z - car.z) <
        MINE_TRIGGER_DISTANCE * car.size
    )
  );
  blowUp(world, exploding, effects);
}

/** Age the slicks, and make the wheels slippery on cars that drive onto one. */
export function stepSlicks(world: World) {
  for (const r of world.racers) spillOil(world, r);
  // They keep for the next round during its countdown, unless they're alight.
  for (const s of world.slicks) if (world.locked === 0 || s.burning) s.ticks--;
  world.slicks = world.slicks.filter((s) => s.ticks > 0);
  for (const s of world.slicks) if (s.fresh > 0) s.fresh--;
  for (const r of world.racers) {
    const { car } = r;
    if (isAirborne(car)) continue;
    const onOil = world.slicks.some((s) =>
      (s.fresh === 0 || shooterOf(s) !== r.id) &&
      Math.hypot(s.x - car.x, s.z - car.z) < SLICK_RADIUS
    );
    if (onOil) r.oiled = OILED_TICKS;
  }
}

/** The car a mortar would be fired at: the one nearest to straight ahead. */
export function aimMortar(world: World, shooter: Racer) {
  const { x, z, heading } = shooter.car;
  let best: Racer | null = null;
  let least = MORTAR_AIM;
  for (const r of world.racers) {
    if (r === shooter || !isAlive(r) || hasFallen(r.car)) continue;
    const dx = r.car.x - x;
    const dz = r.car.z - z;
    const distance = Math.hypot(dx, dz);
    if (distance < MORTAR_MIN_RANGE || distance > MORTAR_MAX_RANGE) continue;
    const turn = Math.atan2(dx, dz) - heading;
    const error = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
    if (error < least) [best, least] = [r, error];
  }
  return best;
}

/** Where a car will be when a shell lands, if its driver changes nothing. */
function whenShellLands(
  { walls }: World,
  { car, input, oiled, health }: Racer,
  flight: number,
) {
  const later = { ...car };
  const damage = 1 - health / MAX_HEALTH;
  for (let t = 0; t < flight / DT; t++) {
    stepCar(later, input, oiled > t, 1, walls, damage);
  }
  return later;
}

/** How fast a shell goes to land on its target, or else straight ahead. */
/** For a shell that starts here. */
function shellVelocity(
  world: World,
  racer: Racer,
  from: { x: number; z: number },
) {
  const { car } = racer;
  const target = aimMortar(world, racer);
  if (target) {
    const level = shellFlight(car);
    const there = whenShellLands(world, target, level);
    const rise = heightNear(there.x, there.z) - heightNear(car.x, car.z);
    // Uphill it comes down sooner, so they won't have got as far.
    const flight = rise === 0 ? level : shellFlight(car, rise);
    const { x, z } = rise === 0 ? there : whenShellLands(world, target, flight);
    return {
      vx: (x - from.x) / flight,
      vz: (z - from.z) / flight,
    };
  }
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  const speed = SHELL_SPEED + Math.max(0, car.vx * fx + car.vz * fz);
  return { vx: fx * speed, vz: fz * speed };
}

function fireMortar(world: World, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  const { x, y, z } = spotOn(car, MOUTHS.mortar);
  if (isStranded(car)) {
    // The ground is in the way. It goes off right there, under the car.
    const id = nextShotId(racer);
    const { vx, vz, pitchRate, rollRate } = car;
    effects.push(explode(world, { id, x, y: Math.max(y, car.y), z }));
    // Unlike other blasts, it throws the car that fired it mostly upwards.
    Object.assign(car, { vx, vz, pitchRate, rollRate });
    // Varied, but the same way on client and server.
    backfire(car, (racer.shots * 7) % 11 / 5 - 1);
    return;
  }
  world.shells.push({
    id: nextShotId(racer),
    owner: racer.id,
    x,
    y: Math.max(y, car.y + SHELL_MIN_HEIGHT),
    z,
    vy: SHELL_LOB,
    ...shellVelocity(world, racer, { x, z }),
  });
}

export function stepShells(world: World, effects: Effect[]) {
  const exploding = world.shells.filter((s) => stepShell(s, world));
  world.shells = world.shells.filter((s) => !exploding.includes(s));
  for (const s of exploding) {
    effects.push(explode(world, s));
    setOffMines(world, s, MINE_BLAST_DISTANCE, effects);
  }
}

/** Advance a shell by one tick. Returns whether it goes off. */
function stepShell(shell: Shell, world: World) {
  const { racers, walls } = world;
  const wasAbove = heightAbove(shell) > 0;
  shell.vy -= GRAVITY * DT;
  shell.y += shell.vy * DT;
  const dx = shell.vx * DT;
  const dz = shell.vz * DT;
  const wall = heightAbove(shell) > 0
    ? wallAlong(walls, shell.x, shell.z, dx, dz, shell.y)
    : Infinity;
  shell.x += dx * Math.min(1, wall);
  shell.z += dz * Math.min(1, wall);
  if (wall <= 1 || heightAbove(shell) < SEA_LEVEL) return true;
  if (
    wasAbove && heightAbove(shell) <= 0 && isOverRoad(shell.x, shell.z)
  ) {
    shell.y = heightNear(shell.x, shell.z);
    return true;
  }
  return touchesFragile(world, shell, PROJECTILE_RADIUS) || racers.some((
    { id, car },
  ) => id !== shell.owner && !hasFallen(car) && touchesCar(shell, car));
}

export function touchesCar(
  { x, y, z }: { x: number; y: number; z: number },
  car: Car,
) {
  if (Math.abs(y - MUZZLE_HEIGHT - car.y) > CAR_HEIGHT * car.size) return false;
  return bumpersOf(car).some((o) =>
    Math.hypot(
      car.x + Math.sin(car.heading) * o - x,
      car.z + Math.cos(car.heading) * o - z,
    ) < widthOf(car) + PROJECTILE_RADIUS
  );
}

/** Throw and damage every car near a point, and take down any Fave or snake. */
export function explode(
  world: World,
  { id, x, y, z }: { id: number; x: number; y: number; z: number },
): Effect {
  for (const r of world.racers) {
    const strength = applyExplosion(r.car, x, y, z, knockbackOf(world));
    hurt(world, r, strength * BLAST_DAMAGE);
  }
  blastFragile(world, { x, y, z }, MINE_BLAST_DISTANCE);
  return { kind: "boom", id, x, y, z };
}
