/** What each weapon does. Tune them here. */
import {
  applyExplosion,
  BUMPER_OFFSET,
  BUMPER_RADIUS,
  type Car,
  CAR_HEIGHT,
  DT,
  GRAVITY,
  isAirborne,
  isOut,
} from "./sim.ts";
import { isOverRoad, MAX_PLAYERS, WALL_HEIGHT, wallAlong } from "./track.ts";
import {
  type Effect,
  isAlive,
  type Racer,
  type Shell,
  type World,
} from "./world.ts";

/** ammo: shots, or ticks of fuel. reload: ticks between shots. */
export const WEAPONS = {
  mortar: { ammo: 1, reload: 60 },
  machinegun: { ammo: 30, reload: 5 },
  flamethrower: { ammo: 100, reload: 0 },
  oil: { ammo: 1, reload: 45 },
  flashbang: { ammo: 1, reload: 120 },
  shotgun: { ammo: 2, reload: 50 },
  mine: { ammo: 1, reload: 60 },
} as const;
export type Weapon = keyof typeof WEAPONS;
export const WEAPON_NAMES = Object.keys(WEAPONS) as Weapon[];

/** Of mortar shells and missiles. */
const PROJECTILE_RADIUS = 0.3;
/** Height of guns above the ground. */
export const MUZZLE_HEIGHT = 0.7;
const MUZZLE_OFFSET = 2.2;

const SHELL_SPEED = 28; // forwards, on top of the car's own forward speed
const SHELL_LOB = 14; // upwards; with the above, lands about 34 m ahead
const SHELL_START_HEIGHT = 1.2;
const SHELL_SINKS_AT = -12; // sea level, for shells that miss the road
const BLAST_DAMAGE = 45; // at the centre; a direct hit does about 35

export const GUN_RANGE = 70; // also the length of the laser sight
const BULLET_DAMAGE = 3;
const BULLET_PUSH = 0.5;
const BULLET_SPREAD = 0.015; // radians either side

export const FLAME_RANGE = 9;
const FLAME_DAMAGE = 0.7; // per tick
const FLAME_WIDENING = 0.3;

export const SLICK_RADIUS = 2.5;
const SLICK_TICKS = 20 * 60;
const OILED_TICKS = 60;
const OIL_SPIN = 5;
const OIL_SPIN_SPEED = 5; // drive slower than this and you won't spin

export const MINE_RADIUS = 0.6;
const MINE_TRIGGER_DISTANCE = 2;
const MINE_ARMING_TICKS = 45;

/** How far behind the car oil and mines are dropped. */
const DROP_OFFSET = 4.5;

/** Everyone sees white for a second, which then fades. */
export const BLIND_TICKS = 180;
export const BLIND_FADE_TICKS = 120;

export const SHOTGUN_RANGE = 7;
const SHOTGUN_DAMAGE = 45; // less with distance, down to half
const SHOTGUN_PUSH = 12;
const SHOTGUN_HOP = 5;
const SHOTGUN_WIDENING = 0.35;

export function giveWeapon(racer: Racer, weapon: Weapon) {
  racer.weapon = weapon;
  racer.ammo = WEAPONS[weapon].ammo;
  // A moment to see what it is, if the trigger is already held down.
  racer.reload = 30;
}

/** Fire the current weapon, which must be loaded. */
export function fireWeapon(world: World, racer: Racer, effects: Effect[]) {
  const { weapon, car } = racer;
  if (!weapon) return;
  // These need ground to lie on.
  if ((weapon === "oil" || weapon === "mine") && !canDrop(car)) return;
  if (weapon === "mortar") fireMortar(world, racer);
  else if (weapon === "machinegun") fireBullet(world, racer, effects);
  else if (weapon === "flamethrower") burn(world, racer);
  else if (weapon === "oil") dropOil(world, racer);
  else if (weapon === "mine") dropMine(world, racer);
  else if (weapon === "shotgun") fireShotgun(world, racer, effects);
  else for (const r of world.racers) r.blind = BLIND_TICKS;

  racer.reload = WEAPONS[weapon].reload;
  if (--racer.ammo <= 0) racer.weapon = null;
}

/** An id no other shot has, that client and server agree on. */
export function nextShotId(racer: Racer) {
  return racer.shots++ * MAX_PLAYERS + racer.id;
}

function hurt(racer: Racer, damage: number) {
  racer.health = Math.max(0, racer.health - damage);
}

/** Cars other than the shooter that can be hit, at about the same height. */
function targets(world: World, shooter: Racer) {
  return world.racers.filter((r) =>
    r !== shooter && !isOut(r.car) &&
    Math.abs(r.car.y - shooter.car.y) < CAR_HEIGHT
  );
}

function isWallBetween(a: Car, b: Car) {
  return Math.min(a.y, b.y) + MUZZLE_HEIGHT < WALL_HEIGHT &&
    wallAlong(a.x, a.z, b.x - a.x, b.z - a.z) <= 1;
}

/** Where a straight shot from a car ends up, and what it hits, if anything. */
export function castRay(
  world: World,
  shooter: Racer,
  { x, y, z, heading }: Pick<Car, "x" | "y" | "z" | "heading"> = shooter.car,
) {
  const dx = Math.sin(heading);
  const dz = Math.cos(heading);
  let distance = GUN_RANGE;
  if (y + MUZZLE_HEIGHT < WALL_HEIGHT) {
    distance *= Math.min(1, wallAlong(x, z, dx * GUN_RANGE, dz * GUN_RANGE));
  }
  let target: Racer | null = null;
  for (const r of targets(world, shooter)) {
    for (const o of [-BUMPER_OFFSET, BUMPER_OFFSET]) {
      const cx = r.car.x + Math.sin(r.car.heading) * o - x;
      const cz = r.car.z + Math.cos(r.car.heading) * o - z;
      const along = cx * dx + cz * dz;
      const aside = cx * dz - cz * dx;
      if (along < 0 || Math.abs(aside) > BUMPER_RADIUS) continue;
      const hit = along - Math.sqrt(BUMPER_RADIUS ** 2 - aside ** 2);
      if (hit < distance) [distance, target] = [hit, r];
    }
  }
  return { distance, target, x: x + dx * distance, z: z + dz * distance };
}

function fireBullet(world: World, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  const id = nextShotId(racer);
  // Scattered, but the same way on client and server.
  const spread = ((racer.shots * 7) % 11 / 5 - 1) * BULLET_SPREAD;
  const heading = car.heading + spread;
  const hit = castRay(world, racer, { ...car, heading });
  if (hit.target) {
    hurt(hit.target, BULLET_DAMAGE);
    hit.target.car.vx += Math.sin(heading) * BULLET_PUSH;
    hit.target.car.vz += Math.cos(heading) * BULLET_PUSH;
  }
  effects.push({
    kind: "bullet",
    id,
    x: car.x + Math.sin(heading) * MUZZLE_OFFSET,
    y: car.y + MUZZLE_HEIGHT,
    z: car.z + Math.cos(heading) * MUZZLE_OFFSET,
    toX: hit.x,
    toZ: hit.z,
  });
}

/** Whether a flame should be drawn behind this car. */
export function isFlaming(world: World, racer: Racer) {
  return racer.weapon === "flamethrower" && racer.input.fire &&
    racer.reload === 0 && world.locked === 0 && isAlive(racer);
}

function burn(world: World, racer: Racer) {
  const { car } = racer;
  const bx = -Math.sin(car.heading);
  const bz = -Math.cos(car.heading);
  for (const target of targets(world, racer)) {
    const dx = target.car.x - car.x;
    const dz = target.car.z - car.z;
    const along = dx * bx + dz * bz;
    const aside = Math.abs(dx * bz - dz * bx);
    if (along < 0 || along > FLAME_RANGE + MUZZLE_OFFSET) continue;
    if (aside > BUMPER_RADIUS + along * FLAME_WIDENING) continue;
    if (!isWallBetween(car, target.car)) hurt(target, FLAME_DAMAGE);
  }
}

function fireShotgun(world: World, racer: Racer, effects: Effect[]) {
  const { car } = racer;
  for (const target of targets(world, racer)) {
    const dx = target.car.x - car.x;
    const dz = target.car.z - car.z;
    for (let quarter = 0; quarter < 4; quarter++) {
      const angle = car.heading + quarter * Math.PI / 2;
      const ax = Math.sin(angle);
      const az = Math.cos(angle);
      const along = dx * ax + dz * az;
      const aside = Math.abs(dx * az - dz * ax);
      if (along < 0 || along > SHOTGUN_RANGE) continue;
      if (aside > BUMPER_RADIUS + along * SHOTGUN_WIDENING) continue;
      if (isWallBetween(car, target.car)) break;
      const strength = 1 - along / SHOTGUN_RANGE / 2;
      hurt(target, SHOTGUN_DAMAGE * strength);
      target.car.vx += ax * SHOTGUN_PUSH * strength;
      target.car.vz += az * SHOTGUN_PUSH * strength;
      // Not in mid-air: that would upset the timing of its landing.
      if (!isAirborne(target.car)) target.car.vy = SHOTGUN_HOP;
      break;
    }
  }
  const { x, y, z, heading } = car;
  effects.push({ kind: "shotgun", id: nextShotId(racer), x, y, z, heading });
}

function dropSpot(car: Car) {
  return {
    x: car.x - Math.sin(car.heading) * DROP_OFFSET,
    z: car.z - Math.cos(car.heading) * DROP_OFFSET,
  };
}

function canDrop(car: Car) {
  const { x, z } = dropSpot(car);
  return !isAirborne(car) && isOverRoad(x, z);
}

function dropOil(world: World, racer: Racer) {
  world.slicks.push({
    id: nextShotId(racer),
    ...dropSpot(racer.car),
    ticks: SLICK_TICKS,
  });
}

function dropMine(world: World, racer: Racer) {
  world.mines.push({
    id: nextShotId(racer),
    ...dropSpot(racer.car),
    arming: MINE_ARMING_TICKS,
  });
}

/** Set off live mines under any car, including whoever dropped them. */
export function stepMines(world: World, effects: Effect[]) {
  for (const m of world.mines) if (m.arming > 0) m.arming--;
  const exploding = world.mines.filter((m) =>
    m.arming === 0 && world.racers.some(({ car }) =>
      !isAirborne(car) &&
      Math.hypot(m.x - car.x, m.z - car.z) < MINE_TRIGGER_DISTANCE
    )
  );
  world.mines = world.mines.filter((m) => !exploding.includes(m));
  for (const m of exploding) effects.push(explode(world, { ...m, y: 0 }));
}

/** Age the slicks, and spin any cars that drive onto one. */
export function stepSlicks(world: World) {
  // They keep for the next round during its countdown.
  if (world.locked === 0) { for (const s of world.slicks) s.ticks--; }
  world.slicks = world.slicks.filter((s) => s.ticks > 0);
  for (const r of world.racers) {
    const { car } = r;
    if (isAirborne(car)) continue;
    const onOil = world.slicks.some((s) =>
      Math.hypot(s.x - car.x, s.z - car.z) < SLICK_RADIUS
    );
    if (!onOil) continue;
    if (r.oiled === 0 && Math.hypot(car.vx, car.vz) > OIL_SPIN_SPEED) {
      car.yawRate = car.yawRate < 0 ? -OIL_SPIN : OIL_SPIN;
    }
    r.oiled = OILED_TICKS;
  }
}

function fireMortar(world: World, racer: Racer) {
  const { car } = racer;
  const fx = Math.sin(car.heading);
  const fz = Math.cos(car.heading);
  const speed = SHELL_SPEED + Math.max(0, car.vx * fx + car.vz * fz);
  world.shells.push({
    id: nextShotId(racer),
    owner: racer.id,
    x: car.x,
    y: car.y + SHELL_START_HEIGHT,
    z: car.z,
    vx: fx * speed,
    vy: SHELL_LOB,
    vz: fz * speed,
  });
}

export function stepShells(world: World, effects: Effect[]) {
  const exploding = world.shells.filter((s) => stepShell(s, world.racers));
  world.shells = world.shells.filter((s) => !exploding.includes(s));
  for (const s of exploding) effects.push(explode(world, s));
}

/** Advance a shell by one tick. Returns whether it goes off. */
function stepShell(shell: Shell, racers: Racer[]) {
  const wasAbove = shell.y > 0;
  shell.vy -= GRAVITY * DT;
  shell.y += shell.vy * DT;
  const dx = shell.vx * DT;
  const dz = shell.vz * DT;
  const wall = shell.y > 0 && shell.y < WALL_HEIGHT
    ? wallAlong(shell.x, shell.z, dx, dz)
    : Infinity;
  shell.x += dx * Math.min(1, wall);
  shell.z += dz * Math.min(1, wall);
  if (wall <= 1 || shell.y < SHELL_SINKS_AT) return true;
  if (wasAbove && shell.y <= 0 && isOverRoad(shell.x, shell.z)) {
    shell.y = 0;
    return true;
  }
  return racers.some(({ id, car }) =>
    id !== shell.owner && !isOut(car) && touchesCar(shell, car)
  );
}

export function touchesCar(
  { x, y, z }: { x: number; y: number; z: number },
  car: Car,
) {
  if (Math.abs(y - MUZZLE_HEIGHT - car.y) > CAR_HEIGHT) return false;
  return [-BUMPER_OFFSET, BUMPER_OFFSET].some((o) =>
    Math.hypot(
      car.x + Math.sin(car.heading) * o - x,
      car.z + Math.cos(car.heading) * o - z,
    ) < BUMPER_RADIUS + PROJECTILE_RADIUS
  );
}

/** Throw and damage every car near a point. */
export function explode(
  world: World,
  { id, x, y, z }: { id: number; x: number; y: number; z: number },
): Effect {
  for (const r of world.racers) {
    hurt(r, applyExplosion(r.car, x, y, z) * BLAST_DAMAGE);
  }
  return { kind: "boom", id, x, y, z };
}
