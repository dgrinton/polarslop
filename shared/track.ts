/**
 * The circuit: two long straights along z, open to the sea on both sides,
 * joined at each end by a walled yard with stepped corners. Halfway along each
 * straight, a side lane on the outside holds extra pickups. It ends in a jump
 * over a gap, onto a landing strip.
 * Traffic runs up the x < 0 straight, turns left, and comes back down x > 0.
 */

import type { MaterialName } from "./materials.ts";

/** Half the width of the straights. */
export const TRACK_HALF_WIDTH = 7;
/** Distance from the middle to each straight; also the ideal line's radius. */
export const TURN_RADIUS = 12.5;
/** The straights span z = -STRAIGHT_HALF to +STRAIGHT_HALF. */
export const STRAIGHT_HALF = 200;
/** How wide the side lanes are, and how far they reach either side of z = 0. */
export const LANE_WIDTH = 6;
export const LANE_HALF_LENGTH = 40;
/** The ramp takes up the last part of the side lane. */
export const RAMP_LENGTH = 12;
export const RAMP_HEIGHT = 2.4;
/** From the top of the ramp to the landing strip. */
const JUMP_GAP = 18;
const LANDING_LENGTH = 50;
/** The road is at 0. */
export const SEA_LEVEL = -6;
export const WALL_THICKNESS = 0.6;

export interface Rect {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}
/** Part of the road, and what it's made of. */
export interface RoadPart extends Rect {
  material: MaterialName;
}
/** A line from one point to another. */
export type Segment = Rect;

const INNER = TURN_RADIUS - TRACK_HALF_WIDTH;
const OUTER = TURN_RADIUS + TRACK_HALF_WIDTH;

// The yard at the +z end, with z measured from the end of the straights.
// Traffic arrives at x < 0, where the shallow corner juts into its lane.
const YARD: Rect[] = [
  { x1: -22.4, z1: 0, x2: -15.4, z2: 11 },
  { x1: -15.4, z1: 0, x2: 5.5, z2: 25 },
  { x1: 5.5, z1: 0, x2: 23, z2: 18 },
];
const YARD_OUTLINE: [x: number, z: number][] = [
  [-OUTER, 0],
  [-22.4, 0],
  [-22.4, 11],
  [-15.4, 11],
  [-15.4, 25],
  [5.5, 25],
  [5.5, 18],
  [23, 18],
  [23, 0],
  [OUTER, 0],
];
const YARD_WALLS: Segment[] = [
  ...YARD_OUTLINE.slice(1).map(([x2, z2], i) => {
    const [x1, z1] = YARD_OUTLINE[i];
    return { x1, z1, x2, z2 };
  }),
  { x1: -INNER, z1: 0, x2: INNER, z2: 0 },
];

/** Place part of the yard at both ends; the second is rotated 180 degrees. */
function atBothEnds(parts: Rect[]): Rect[] {
  return [1, -1].flatMap((end) =>
    parts.map(({ x1, z1, x2, z2 }) => ({
      x1: x1 * end,
      z1: (z1 + STRAIGHT_HALF) * end,
      x2: x2 * end,
      z2: (z2 + STRAIGHT_HALF) * end,
    }))
  );
}

/** By 180 degrees, like everything on the other side of the track. */
function rotated({ x1, z1, x2, z2 }: Rect): Rect {
  return { x1: -x1, z1: -z1, x2: -x2, z2: -z2 };
}

/** The landing strip on the x < 0 side, where traffic goes towards +z. */
export const LANDING: Rect = {
  x1: -OUTER - LANE_WIDTH,
  z1: LANE_HALF_LENGTH + JUMP_GAP,
  x2: -OUTER,
  z2: LANE_HALF_LENGTH + JUMP_GAP + LANDING_LENGTH,
};

/** Rectangles that make up the road surface. They touch but don't overlap. */
export const ROAD: readonly RoadPart[] = [
  ...[-TURN_RADIUS, TURN_RADIUS].map((x) => ({
    x1: x - TRACK_HALF_WIDTH,
    z1: -STRAIGHT_HALF,
    x2: x + TRACK_HALF_WIDTH,
    z2: STRAIGHT_HALF,
    material: "ice" as const,
  })),
  ...[-1, 1].map((side) => ({
    x1: side * OUTER,
    z1: -LANE_HALF_LENGTH,
    x2: side * (OUTER + LANE_WIDTH),
    z2: LANE_HALF_LENGTH,
    material: "snow" as const,
  })),
  { ...LANDING, material: "concrete" },
  { ...rotated(LANDING), material: "concrete" },
  ...atBothEnds(YARD).map((part) => ({ ...part, material: "ice" as const })),
];

export const WALLS: readonly Segment[] = atBothEnds(YARD_WALLS);

/** The height of a shipping container, and how wide it is. */
export const CONTAINER_HEIGHT = 2.6;
export const CONTAINER_WIDTH = 2.44;
/** What walls are made of. Stacks are of containers, this many high. */
export type WallKind = "stack" | "end-on" | "warehouse" | "boat";
export interface WallThing {
  kind: WallKind;
  height: number;
  /** How far it reaches, away from the road. */
  depth: number;
  /** How far it sticks out past both ends of the wall. */
  overhang?: number;
}
const stack = (high: number): WallThing => ({
  kind: "stack",
  height: high * CONTAINER_HEIGHT,
  depth: CONTAINER_WIDTH,
});
const endOn: WallThing = {
  kind: "end-on",
  height: CONTAINER_HEIGHT,
  depth: 6,
};
/** In the same order as WALLS. */
export const WALL_THINGS: readonly WallThing[] = [
  { kind: "warehouse", height: 6, depth: 9 } as const,
  { kind: "boat", height: 2.2, depth: 7.5, overhang: 7 } as const,
].flatMap((far) => [
  endOn,
  stack(2),
  stack(1),
  stack(2),
  far,
  stack(1),
  stack(2),
  stack(1),
  endOn,
  stack(1),
]);

/** Posts and beams are square, and this thick. */
export const POST_WIDTH = 1.1;
/** From the road to the bottom of the beam. */
export const ARCH_HEIGHT = 7.5;
/** How far in from the edge of the road the posts reach. */
const POST_INSET = 0.7;
/** The middles of the arches over the road: one on each straight. */
export const ARCHES = [1, -1].map((way) => ({
  x: -TURN_RADIUS * way,
  z: -105 * way,
}));
/** From the middle of an arch to the middle of each post. */
export const POST_OFFSET = TRACK_HALF_WIDTH - POST_INSET + POST_WIDTH / 2;
/** Where the posts stand. Unlike walls, they're always there. */
export const POSTS: readonly Rect[] = ARCHES.flatMap(({ x, z }) =>
  [-POST_OFFSET, POST_OFFSET].map((aside) => ({
    x1: x + aside - POST_WIDTH / 2,
    z1: z - POST_WIDTH / 2,
    x2: x + aside + POST_WIDTH / 2,
    z2: z + POST_WIDTH / 2,
  }))
);
const sidesOf = ({ x1, z1, x2, z2 }: Rect): Segment[] => [
  { x1, z1, x2, z2: z1 },
  { x1, z1: z2, x2, z2 },
  { x1, z1, x2: x1, z2 },
  { x1: x2, z1, x2, z2 },
];
const POST_SIDES: readonly Segment[] = POSTS.flatMap(sidesOf);

/** What a wall takes up, just outside the road. */
function wallBox({ x1, z1, x2, z2 }: Segment, wall: number): Rect {
  const { depth, overhang = 0 } = WALL_THINGS[wall];
  const isAlongX = z1 === z2;
  const [x, z] = [(x1 + x2) / 2, (z1 + z2) / 2];
  const way = isOverRoad(x + (isAlongX ? 0 : 0.1), z + (isAlongX ? 0.1 : 0))
    ? -1
    : 1;
  const [dx, dz] = isAlongX ? [0, way * depth] : [way * depth, 0];
  const [ox, oz] = isAlongX ? [overhang, 0] : [0, overhang];
  return {
    x1: Math.min(x1, x2, x1 + dx) - ox,
    z1: Math.min(z1, z2, z1 + dz) - oz,
    x2: Math.max(x1, x2, x1 + dx) + ox,
    z2: Math.max(z1, z2, z1 + dz) + oz,
  };
}
/**
 * In the same order as WALLS. When the walls beside it are missing, cars and
 * shots can reach every side of one.
 */
export const WALL_BOXES: readonly Rect[] = WALLS.map(wallBox);
const WALL_SIDES = WALL_BOXES.map(sidesOf);

/** Which of the WALLS are standing, as one bit for each. */
export type Standing = number;
export const ALL_WALLS: Standing = 2 ** WALLS.length - 1;

export const isStanding = (walls: Standing, index: number) =>
  (walls >> index & 1) === 1;

/** Each wall has an even chance of standing. */
export const randomWalls = (random: () => number): Standing =>
  WALLS.reduce((walls, _, i) => random() < 0.5 ? walls | 1 << i : walls, 0);

/** The nearest point of the road surface, and what it's made of. */
export function nearestRoad(x: number, z: number) {
  let best = { x, z, distance: Infinity, material: ROAD[0].material };
  for (const { x1, z1, x2, z2, material } of ROAD) {
    const nx = Math.max(Math.min(x1, x2), Math.min(Math.max(x1, x2), x));
    const nz = Math.max(Math.min(z1, z2), Math.min(Math.max(z1, z2), z));
    const distance = Math.hypot(x - nx, z - nz);
    if (distance < best.distance) {
      best = { x: nx, z: nz, distance, material };
    }
  }
  return best;
}

export function isOverRoad(x: number, z: number) {
  return nearestRoad(x, z).distance === 0;
}

/**
 * Whether a car can be there without falling. That's forgiving: it reaches
 * past the visible road by as much as the walls do.
 */
export function isDrivable(x: number, z: number) {
  // Usually it's well inside, which is much quicker to check.
  return ROAD.some((r) =>
    (x - r.x1) * (x - r.x2) <= 0 && (z - r.z1) * (z - r.z2) <= 0
  ) || nearestRoad(x, z).distance <= WALL_THICKNESS;
}

type Direction = [x: number, y: number, z: number];
const UP: Direction = [0, 1, 0];
const RAMP_SLOPE = Math.hypot(RAMP_LENGTH, RAMP_HEIGHT);
/** Straight out of the ramp on each side of the track. */
const [LEFT_RAMP, RIGHT_RAMP] = [1, -1].map((way): Direction => [
  0,
  RAMP_LENGTH / RAMP_SLOPE,
  -way * RAMP_HEIGHT / RAMP_SLOPE,
]);

/** Height of the ramp at some place, or 0 if there isn't one. */
function rampHeight(x: number, z: number) {
  // The ramp is at the end of the lane, in the direction of travel.
  const along = (x < 0 ? z : -z) - LANE_HALF_LENGTH + RAMP_LENGTH;
  if (Math.abs(x) < OUTER || along <= 0) return 0;
  if (along > RAMP_LENGTH + WALL_THICKNESS) return 0;
  return Math.min(1, along / RAMP_LENGTH) * RAMP_HEIGHT;
}

/**
 * The surface cars drive on, or null beyond the edge: how high it is, and the
 * direction pointing straight out of it. On a ramp, also how far in it is from
 * the side that faces the road, and the way out of there.
 */
export function surfaceAt(x: number, z: number) {
  if (!isDrivable(x, z)) return null;
  const y = rampHeight(x, z);
  const { material } = nearestRoad(x, z);
  if (y === 0) return { y, normal: UP, material };
  const side = {
    depth: Math.abs(x) - OUTER,
    normal: [-Math.sign(x), 0, 0] as Direction,
  };
  return { y, normal: x < 0 ? LEFT_RAMP : RIGHT_RAMP, material, side };
}

/** The nearest point of a box or a wall. */
export function nearestOn({ x1, z1, x2, z2 }: Rect, x: number, z: number) {
  return {
    x: Math.max(Math.min(x1, x2), Math.min(Math.max(x1, x2), x)),
    z: Math.max(Math.min(z1, z2), Math.min(Math.max(z1, z2), z)),
  };
}

/**
 * How far something gets along a move of (dx, dz) at some height, before
 * crossing a wall or the side of a post, as a fraction of the move. Infinity if
 * it doesn't.
 */
export function wallAlong(
  walls: Standing,
  x: number,
  z: number,
  dx: number,
  dz: number,
  y = 0,
) {
  let nearest = Infinity;
  const standing = WALL_SIDES.filter((_, i) =>
    isStanding(walls, i) && y < WALL_THINGS[i].height
  ).flat();
  for (const w of [...standing, ...y < ARCH_HEIGHT ? POST_SIDES : []]) {
    const ex = w.x2 - w.x1;
    const ez = w.z2 - w.z1;
    const ax = w.x1 - x;
    const az = w.z1 - z;
    const cross = dx * ez - dz * ex;
    if (cross === 0) continue;
    const t = (ax * ez - az * ex) / cross;
    const u = (ax * dz - az * dx) / cross;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) nearest = Math.min(nearest, t);
  }
  return nearest;
}

export const MAX_PLAYERS = 8;
const STRAIGHT = 2 * STRAIGHT_HALF;
const HAIRPIN = Math.PI * TURN_RADIUS;
export const LAP_LENGTH = 2 * (STRAIGHT + HAIRPIN);

/** Metres along the centreline, in the direction of travel, from 0 to LAP_LENGTH. */
export function progressAt(x: number, z: number) {
  if (z > STRAIGHT_HALF) {
    return STRAIGHT + Math.atan2(z - STRAIGHT_HALF, -x) * TURN_RADIUS;
  }
  if (z < -STRAIGHT_HALF) {
    return LAP_LENGTH - HAIRPIN +
      Math.atan2(-STRAIGHT_HALF - z, x) * TURN_RADIUS;
  }
  return x < 0 ? z + STRAIGHT_HALF : STRAIGHT + HAIRPIN + STRAIGHT_HALF - z;
}

/** The point on the centreline at some progress. Inverse of progressAt. */
export function centreline(progress: number) {
  const half = LAP_LENGTH / 2;
  const p = ((progress % LAP_LENGTH) + LAP_LENGTH) % LAP_LENGTH;
  // The second half of the lap is the first, rotated by 180 degrees.
  const flip = p < half ? 1 : -1;
  const along = p % half;
  if (along <= STRAIGHT) {
    return { x: -TURN_RADIUS * flip, z: (along - STRAIGHT_HALF) * flip };
  }
  const angle = (along - STRAIGHT) / TURN_RADIUS;
  return {
    x: -Math.cos(angle) * TURN_RADIUS * flip,
    z: (STRAIGHT_HALF + Math.sin(angle) * TURN_RADIUS) * flip,
  };
}

/** Metres to the end of this straight, or 0 when turning. */
export function distanceToHairpin(progress: number) {
  return Math.max(0, STRAIGHT - progress % (LAP_LENGTH / 2));
}

/**
 * Where rounds can start: the progress of each start line. They're all on the
 * straights, with room for the whole grid behind them, clear of the pickups.
 */
export const STARTS: readonly number[] = [
  ...spread(28, STRAIGHT - 28),
  ...spread(44, STRAIGHT - 28).map((along) => LAP_LENGTH / 2 + along),
];

/** Evenly spaced places, about 50 metres apart. */
function spread(first: number, last: number) {
  const gaps = Math.round((last - first) / 50);
  return Array.from(
    { length: gaps + 1 },
    (_, i) => first + (last - first) * i / gaps,
  );
}

/** The start line nearest to some progress, ahead or behind. */
export function nearestStart(progress: number) {
  const gap = (start: number) => {
    const ahead = Math.abs(start - progress) % LAP_LENGTH;
    return Math.min(ahead, LAP_LENGTH - ahead);
  };
  return STARTS.reduce((a, b) => gap(b) < gap(a) ? b : a);
}

/** From one row of the grid to the next: at least this, and more for big cars. */
const ROW_GAP = 6;
const CAR_GAP = 3.7;

/** Grid position for a player: two columns, front row first. */
export function gridSlot(id: number, start = STARTS[0], size = 1) {
  const gap = Math.max(ROW_GAP, CAR_GAP * size);
  const { x, z } = centreline(start - 4 - Math.floor(id / 2) * gap);
  const forwards = x < 0;
  const aside = id % 2 === 0 ? -2.5 : 2.5;
  return {
    x: x + (forwards ? aside : -aside),
    z,
    heading: forwards ? 0 : Math.PI,
  };
}
