/** Panels and broken glass that come off cars. Only for show. */
// @ts-types="@types/three"
import * as THREE from "three";
import { GRAVITY } from "../shared/body.ts";
import type { Car } from "../shared/sim.ts";
import {
  ALL_WALLS,
  isDrivable,
  type Standing,
  wallAlong,
  waterLevel,
} from "../shared/track.ts";
import { groundAt, groundBelow } from "../shared/wharf.ts";
import { looseCoat } from "./car_model.ts";
import { LOOSE, type Panel } from "./car_parts.ts";
import { onLeave } from "./leftovers.ts";
import type { Prediction } from "./prediction.ts";

/** Everything in here. It's scene.ts that puts it in the scene. */
export const debris = new THREE.Group();

const PANEL_SECONDS = 15;
const SHARD_SECONDS = 4;
/** They shrink away at the end of that. */
const SHRINK_SECONDS = 0.4;
/** After this many, the oldest go early. */
const MOST_PANELS = 80;
const MOST_SHARDS = 300;
const SHARDS_PER_WINDOW = 22;

/** Pieces keep this much of the car's speed. */
const KEPT_SPEED = 0.75;
/** In metres per second: away from the car, and upwards. */
const OUTWARDS = 3.5;
const UPWARDS = 4;
/** In radians per second. */
const SPIN = 9;

const BOUNCE = 0.35;
/** Landing slower than this, they don't bounce. */
const MIN_BOUNCE_SPEED = 2;
/** How quickly sliding and spinning slow down on the ice, per second. */
const FRICTION = 8;
const SPIN_FRICTION = 5;
/**
 * Being thrown, kicked or bounced also sends pieces towards the nearest edge of
 * the road, at this much of the speed of the hit. So the road clears in time.
 */
const EDGE_BIAS = 0.035;
/** Which ways to look for the edge, how far, and in what steps. */
const EDGE_WAYS = 16;
const EDGE_REACH = 14;
const EDGE_STEP = 1;
/** How quickly they fall over flat, per second. */
const FLATTENING = 9;
/** Further below the road than this, they're past the edge. */
const MAX_DEPTH = 0.6;

/** Cars this close kick panels along, if they're going faster than this. */
const KICK_DISTANCE = 1.7;
const KICK_SPEED = 4;
/** But not again right away. */
const KICK_PAUSE = 0.4;

export interface Piece {
  position: THREE.Vector3;
  turn: THREE.Quaternion;
  velocity: THREE.Vector3;
  /** The axis it spins about, as long as how fast. */
  spin: THREE.Vector3;
  /** Half its size each way. */
  half: THREE.Vector3;
  /** Of the car it came off. */
  size: number;
  age: number;
}
let panels: (Piece & { object: THREE.Group; kickedAt: number })[] = [];
let shards: Piece[] = [];

const shardMesh = new THREE.InstancedMesh(
  new THREE.CircleGeometry(0.11, 3),
  new THREE.MeshStandardMaterial({
    color: 0xb4d4e2,
    roughness: 0.1,
    side: THREE.DoubleSide,
  }),
  MOST_SHARDS,
);
shardMesh.count = 0;
shardMesh.frustumCulled = false;
debris.add(shardMesh);
const SHARD_HALF = new THREE.Vector3(0.11, 0.11, 0.01);

onLeave(() => {
  // What they're made of is shared.
  for (const { object } of panels) debris.remove(object);
  panels = [];
  shards = [];
});

const spread = (width: number) => (Math.random() - 0.5) * width;
export const anyWay = (most: number) =>
  new THREE.Vector3(spread(2 * most), spread(2 * most), spread(2 * most));

/** Push a piece towards the nearest edge, after a hit at some speed. */
export function pushToEdge({ position, velocity }: Piece, speed: number) {
  const { x, z } = position;
  const ways = Array.from({ length: EDGE_WAYS }, (_, i) => {
    const angle = i / EDGE_WAYS * 2 * Math.PI;
    return [Math.sin(angle), Math.cos(angle)];
  });
  for (let far = 0; far <= EDGE_REACH; far += EDGE_STEP) {
    const open = ways.filter(([dx, dz]) =>
      !isDrivable(x + dx * far, z + dz * far)
    );
    if (open.length === 0) continue;
    // Straight to it, in between all the ways that reach it. If it's as near on
    // opposite sides, or already past it, those cancel out.
    for (const [dx, dz] of open) {
      velocity.x += dx * speed * EDGE_BIAS / open.length;
      velocity.z += dz * speed * EDGE_BIAS / open.length;
    }
    return;
  }
}

/** Throw a panel off a car, or shatter it if it's a window. */
export function throwOff(
  panel: Panel,
  root: THREE.Object3D,
  car: Car,
  color: number,
  soot: number,
  pivot: number,
) {
  const { parts, middle, half } = LOOSE[panel];
  root.updateMatrixWorld();
  const fromCar = (spot: THREE.Vector3) =>
    root.localToWorld(spot.setY(spot.y - pivot));
  const piece = (spot: THREE.Vector3, half: THREE.Vector3): Piece => {
    const position = fromCar(spot);
    const away = position.clone().sub(root.position).normalize();
    const velocity = new THREE.Vector3(car.vx, car.vy, car.vz)
      .multiplyScalar(KEPT_SPEED)
      .addScaledVector(away, OUTWARDS * (0.6 + Math.random() * 0.8))
      .add(anyWay(1.2));
    velocity.y += UPWARDS * (0.5 + Math.random() * 0.7);
    const turn = root.quaternion.clone();
    const thrown = {
      size: car.size,
      position,
      turn,
      velocity,
      spin: anyWay(SPIN),
      half: half.clone().multiplyScalar(car.size),
      age: 0,
    };
    pushToEdge(thrown, velocity.length());
    return thrown;
  };

  const glass = parts.find(({ kind }) => kind === "glass");
  if (glass) {
    const corners = glass.geometry.getAttribute("position");
    for (let i = 0; i < SHARDS_PER_WINDOW; i++) {
      // Anywhere on the window: between two opposite edges.
      const [a, b, c, d] = [0, 1, 2, 5].map((n) =>
        new THREE.Vector3().fromBufferAttribute(corners, n)
      );
      const along = Math.random();
      const spot = a.lerp(b, along).lerp(d.lerp(c, along), Math.random());
      const shard = piece(spot.add(middle), SHARD_HALF);
      shard.age = Math.random();
      shards.push(shard);
    }
    shards = shards.slice(-MOST_SHARDS);
    return;
  }

  const object = new THREE.Group();
  const coat = looseCoat(color, soot);
  for (const { kind, geometry } of parts) {
    const m = new THREE.Mesh(
      geometry,
      kind === "paint" ? coat.paint : coat.trim,
    );
    m.castShadow = true;
    object.add(m);
  }
  debris.add(object);
  panels.push({ ...piece(middle.clone(), half), object, kickedAt: 0 });
  while (panels.length > MOST_PANELS) debris.remove(panels.shift()!.object);
}

const AXES = ["x", "y", "z"] as const;
const UP = new THREE.Vector3(0, 1, 0);
const axis = new THREE.Vector3();
const step = new THREE.Quaternion();

/** How far each of its own axes points up in the world. */
const upwards = (turn: THREE.Quaternion) =>
  axis.copy(UP).applyQuaternion(step.copy(turn).invert());

/** Turn a piece so that its thinnest side is towards the ground. */
function flatten({ turn, half }: Piece, dt: number) {
  const thin = AXES.reduce((a, b) => half[b] < half[a] ? b : a);
  const facing = new THREE.Vector3();
  facing[thin] = 1;
  facing.applyQuaternion(turn);
  const goal = UP.clone().multiplyScalar(facing.y < 0 ? -1 : 1);
  const flat = new THREE.Quaternion().setFromUnitVectors(facing, goal)
    .multiply(turn);
  turn.slerp(flat, 1 - Math.exp(-FLATTENING * dt)).normalize();
}

/** For a tick, or however long a frame takes. */
export function move(p: Piece, walls: Standing | undefined, dt: number) {
  const { position, velocity, spin, turn, half } = p;
  p.age += dt;
  velocity.y -= GRAVITY * dt;
  if (
    walls !== undefined && position.y > 0 &&
    wallAlong(
        walls,
        position.x,
        position.z,
        velocity.x * dt,
        velocity.z * dt,
        position.y,
      ) <= 1
  ) {
    velocity.x *= -BOUNCE;
    velocity.z *= -BOUNCE;
  }
  position.addScaledVector(velocity, dt);
  const rate = spin.length();
  if (rate > 0) {
    axis.copy(spin).divideScalar(rate);
    turn.premultiply(step.setFromAxisAngle(axis, rate * dt)).normalize();
  }

  const { x, y, z } = position;
  const road = groundAt(x, z, walls ?? ALL_WALLS);
  // Once it's below the edge of the road, that's no use to it.
  const ground = road && y >= road.y - MAX_DEPTH ? road : groundBelow(x, z, y);
  if (!ground) return;
  const up = upwards(turn);
  const reach = Math.abs(up.x) * half.x + Math.abs(up.y) * half.y +
    Math.abs(up.z) * half.z;
  const depth = ground.y + reach - position.y;
  if (depth < 0 || position.y < ground.y - MAX_DEPTH) return;
  position.y += depth;
  if (velocity.y < -MIN_BOUNCE_SPEED) {
    pushToEdge(p, -velocity.y);
    velocity.y *= -BOUNCE;
  } else velocity.y = 0;
  velocity.x *= Math.exp(-FRICTION * dt);
  velocity.z *= Math.exp(-FRICTION * dt);
  spin.multiplyScalar(Math.exp(-SPIN_FRICTION * dt));
  if (velocity.y === 0) flatten(p, dt);
}

const isOver = ({ age, position }: Piece, seconds: number) =>
  age >= seconds || position.y < (waterLevel() ?? -Infinity) - 1;
const sizeOf = ({ age }: Piece, seconds: number) =>
  Math.max(0.001, Math.min(1, (seconds - age) / SHRINK_SECONDS));

const matrix = new THREE.Matrix4();
const scale = new THREE.Vector3();

export function updateDebris(game: Prediction | null, dt: number) {
  const walls = game?.world.walls;
  for (const p of panels) {
    for (const { car } of game?.racers ?? []) {
      if (p.age - p.kickedAt < KICK_PAUSE) break;
      const speed = Math.hypot(car.vx, car.vz);
      const { x, y, z } = p.position;
      if (
        speed < KICK_SPEED || Math.abs(y - car.y) > 1 ||
        Math.hypot(x - car.x, z - car.z) > KICK_DISTANCE * car.size
      ) continue;
      p.kickedAt = p.age;
      p.velocity.set(car.vx, 0, car.vz).multiplyScalar(1 + Math.random() * 0.3)
        .add(anyWay(2));
      p.velocity.y = 2 + Math.random() * 3;
      p.spin = anyWay(SPIN);
      pushToEdge(p, speed);
    }
    move(p, walls, dt);
    p.object.position.copy(p.position);
    p.object.quaternion.copy(p.turn);
    p.object.scale.setScalar(p.size * sizeOf(p, PANEL_SECONDS));
    if (isOver(p, PANEL_SECONDS)) debris.remove(p.object);
  }
  panels = panels.filter((p) => !isOver(p, PANEL_SECONDS));

  for (const s of shards) move(s, walls, dt);
  shards = shards.filter((s) => !isOver(s, SHARD_SECONDS));
  shardMesh.count = shards.length;
  shards.forEach((s, i) => {
    scale.setScalar(s.size * sizeOf(s, SHARD_SECONDS));
    shardMesh.setMatrixAt(i, matrix.compose(s.position, s.turn, scale));
  });
  shardMesh.instanceMatrix.needsUpdate = true;
}
