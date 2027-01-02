/**
 * The tracks. Everything asks here where the road is, and gets answers about the
 * one in use: see useTrack. The mountain is in mountain.ts, the speedway in
 * speedway.ts, and the freeway in freeway.ts. This is the wharf:
 * two long straights along z, open to the sea on both sides,
 * joined at each end by a walled yard with stepped corners. Halfway along each
 * straight, a side lane on the outside holds extra pickups. It ends in a jump
 * over a gap, onto a landing strip.
 * Traffic runs up the x < 0 straight, turns left, and comes back down x > 0.
 */

import type { Surface } from "./body.ts";
import {
  belowFreeway,
  canJumpFrom,
  clearAt,
  FREEWAY,
  FREEWAY_PICKUPS,
  FREEWAY_STARTS,
  freewayDepth,
  freewayHeight,
  freewaySurface,
  isOnFreeway,
  nearestOnFreeway,
  nearestParapet,
  PARAPET_LINES,
  willClear,
} from "./freeway.ts";
import { type Beside, createGuide, rightOf } from "./guide.ts";
import type { MaterialName } from "./materials.ts";
import {
  belowPass,
  BOULDER_SIDES,
  BUILDING_SIDES,
  isByRock,
  isOnPass,
  LAKE,
  nearestBoulder,
  nearestOnPass,
  nearestRock,
  PASS,
  PASS_PICKUPS,
  PASS_STARTS,
  passHeight,
  passPlace,
  passSurface,
  PLOUGH_SIDES,
  rockFace,
  ROCKS,
  roomAt,
  shoulder,
} from "./mountain.ts";
import {
  FENCES,
  HALF_WIDTH,
  ICY_PICKUPS,
  isOnOval,
  isOutwards,
  nearestFence,
  nearestOnOval,
  OVAL,
  OVAL_PICKUPS,
  OVAL_STARTS,
  ovalHeight,
  ovalPlace,
  ovalSurface,
} from "./speedway.ts";

export const TRACK_NAMES = [
  "wharf",
  "speedway",
  "freeway",
  "mountain",
] as const;
export type TrackName = typeof TRACK_NAMES[number];
let inUse: TrackName = "wharf";
/** Whether that's the track in use. */
export const isOn = (track: TrackName) => inUse === track;
export const trackInUse = () => inUse;
let icy = false;
/** Whether it's the speedway, frozen over. */
export const isIcy = () => icy;
/** Whether there's sea beside the road, for things to fall into. */
export const hasSea = () => inUse === "wharf" || icy;
/** How high the sea is, or the lake below the mountain road, if there is any. */
export const waterLevel = () =>
  hasSea() ? SEA_LEVEL : isOn("mountain") ? LAKE : null;

/** Half the width of the straights, and of the mountain road, more or less. */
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
/** How far down its edges go. */
export const ROAD_THICKNESS = 1.5;
export const WALL_THICKNESS = 0.6;

export interface Rect {
  x1: number;
  z1: number;
  x2: number;
  z2: number;
}
/** Part of the road, and what it's made of, except for the bends in the yards. */
export interface RoadPart extends Rect {
  material: MaterialName;
}
/** A line from one point to another. */
export type Segment = Rect;

const INNER = TURN_RADIUS - TRACK_HALF_WIDTH;
const OUTER = TURN_RADIUS + TRACK_HALF_WIDTH;
/**
 * In the yards, the ice goes on round the bend, as wide as the straights: up to
 * this far from the middle of their ends. Outside it there's more grip, to help
 * cars that ran wide to get going again.
 */
export const BEND_RADIUS = OUTER;
const BEND_MATERIAL: MaterialName = "ice";
const RUN_OFF_MATERIAL: MaterialName = "concrete";

// The yard at the +z end, with z measured from the end of the straights.
// Traffic arrives at x < 0, where the shallow corner juts into its lane.
/** How far the yards reach past the straights. */
export const YARD_DEPTH = 27.4;
const YARD: Rect[] = [
  { x1: -24.8, z1: 0, x2: -17.8, z2: 13.4 },
  { x1: -17.8, z1: 0, x2: 7.9, z2: YARD_DEPTH },
  { x1: 7.9, z1: 0, x2: 25.4, z2: 20.4 },
];
const YARD_OUTLINE: [x: number, z: number][] = [
  [-OUTER, 0],
  [-24.8, 0],
  [-24.8, 13.4],
  [-17.8, 13.4],
  [-17.8, YARD_DEPTH],
  [7.9, YARD_DEPTH],
  [7.9, 20.4],
  [25.4, 20.4],
  [25.4, 0],
  [OUTER, 0],
];
const YARD_WALLS: Segment[] = [
  ...YARD_OUTLINE.slice(1).map(([x2, z2], i) => {
    const [x1, z1] = YARD_OUTLINE[i];
    return { x1, z1, x2, z2 };
  }),
  { x1: -INNER, z1: 0, x2: INNER, z2: 0 },
];

/** How many straight lines to draw half a circle with. */
const BEND_STEPS = 96;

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
  ...atBothEnds(YARD).map((part) => ({ ...part, material: RUN_OFF_MATERIAL })),
];

/** Whether it's in a yard, and no further out than the bend. */
const isInBend = (x: number, z: number) => {
  const beyond = Math.abs(z) - STRAIGHT_HALF;
  return beyond >= 0 && Math.hypot(x, beyond) <= BEND_RADIUS;
};

/** The outlines of the bends: one for each part of the yards. */
export const BENDS: readonly [x: number, z: number][][] = [1, -1].flatMap(
  (end) =>
    YARD.map(({ x1, x2, z2 }) => {
      const from = Math.max(x1, -BEND_RADIUS);
      const to = Math.min(x2, BEND_RADIUS);
      const steps = Array.from(
        { length: BEND_STEPS + 1 },
        (_, i) => -Math.cos(i / BEND_STEPS * Math.PI) * BEND_RADIUS,
      );
      const across = [from, ...steps.filter((x) => x > from && x < to), to];
      const far = across.map((x): [number, number] => [
        x,
        Math.min(z2, Math.sqrt(Math.max(0, BEND_RADIUS ** 2 - x ** 2))),
      ]);
      const outline: [number, number][] = [[from, 0], ...far, [to, 0]];
      return outline.map(([x, z]): [number, number] => [
        x * end,
        (z + STRAIGHT_HALF) * end,
      ]);
    }),
);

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
  (walls >> index & 1) === 1 && isOn("wharf");

/** The walls round the far side of the yards: all that don't join a straight. */
export const END_WALLS: Standing = WALLS.reduce(
  (walls, { z1, z2 }, i) =>
    Math.abs(z1) === STRAIGHT_HALF && z1 === z2 ? walls : walls | 1 << i,
  0,
);

/** Each wall has an even chance of standing, besides those that always do. */
export const randomWalls = (random: () => number, always: Standing = 0) =>
  WALLS.reduce(
    (walls, _, i): Standing => random() < 0.5 ? walls | 1 << i : walls,
    always,
  );

/** The nearest point of the road surface, and what it's made of. */
export function nearestRoad(x: number, z: number): {
  x: number;
  z: number;
  distance: number;
  material: MaterialName;
} {
  if (isOn("mountain")) return nearestOnPass(x, z);
  if (isOn("speedway")) return nearestOnOval(x, z, icy);
  if (isOn("freeway")) return nearestOnFreeway(x, z);
  let best = { x, z, distance: Infinity, material: ROAD[0].material };
  for (const { x1, z1, x2, z2, material } of ROAD) {
    const nx = Math.max(Math.min(x1, x2), Math.min(Math.max(x1, x2), x));
    const nz = Math.max(Math.min(z1, z2), Math.min(Math.max(z1, z2), z));
    const distance = Math.hypot(x - nx, z - nz);
    if (distance < best.distance) {
      best = { x: nx, z: nz, distance, material };
    }
  }
  if (isInBend(best.x, best.z)) best.material = BEND_MATERIAL;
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
  if (isOn("mountain")) return isOnPass(x, z);
  if (isOn("speedway")) return !icy || isOnOval(x, z);
  if (isOn("freeway")) return isOnFreeway(x, z);
  // Usually it's well inside, which is much quicker to check.
  return ROAD.some((r) =>
    (x - r.x1) * (x - r.x2) <= 0 && (z - r.z1) * (z - r.z2) <= 0
  ) || nearestRoad(x, z).distance <= WALL_THICKNESS;
}

/**
 * How high the road is, or the nearest bit of it. Ramps don't count, so on the
 * wharf that's always 0.
 */
export const heightNear = (x: number, z: number) =>
  isOn("mountain")
    ? passHeight(x, z)
    : isOn("speedway")
    ? ovalHeight(x, z)
    : isOn("freeway")
    ? freewayHeight(x, z)
    : 0;

/** How high something is above that. */
export const heightAbove = (
  { x, y, z }: { x: number; y: number; z: number },
) => y - heightNear(x, z);

/** A place on the road there. */
export const onRoad = <T extends { x: number; z: number }>(place: T) => ({
  ...place,
  y: heightNear(place.x, place.z),
});

/**
 * What's under the edge of the mountain road or the freeway, for cars that went
 * over it. Under the freeway, that depends on how far down they are.
 */
export const groundUnder = (x: number, z: number, y: number) =>
  isOn("mountain")
    ? belowPass(x, z)
    : isOn("freeway")
    ? belowFreeway(x, y, z)
    : null;

/** Whether it's over a gap in the freeway, and fast enough to get across. */
export const isJumping = (x: number, z: number, vx: number, vz: number) =>
  isOn("freeway") && willClear(x, z, vx, vz);

/** How far below the road cars are out. That's in the sea, if there is one. */
export const depthOut = (x: number, z: number) =>
  isOn("freeway") ? freewayDepth(x, z) : -SEA_LEVEL;

/** The rock beside the mountain road, where cars can ride up it. */
export const rockFaceAt = (x: number, z: number) =>
  isOn("mountain") ? rockFace(x, z) : null;

/** The top of the slope on the other side of it, which starts at its edge. */
export const shoulderAt = (x: number, z: number) =>
  isOn("mountain") ? shoulder(x, z) : null;

/** Whether a place is on that, or this close to it. */
export const isNearRockFace = (x: number, z: number, margin: number) =>
  isOn("mountain") && isByRock(x, z, margin);

/** Those also stop cars that are tumbling down the mountain. */
export const boulderNear = (x: number, y: number, z: number, reach: number) =>
  isOn("mountain") ? nearestBoulder(x, y, z, reach) : null;

/** The rock, the fence or the parapet that cars can't get past, if that's within reach. */
export const rockNear = (x: number, y: number, z: number, reach: number) =>
  isOn("mountain")
    ? nearestRock(x, y, z, reach)
    : isOn("speedway") && !icy
    ? nearestFence(x, z, reach)
    : isOn("freeway")
    ? nearestParapet(x, y, z, reach)
    : null;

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
export function surfaceAt(x: number, z: number): Surface | null {
  if (isOn("mountain")) return passSurface(x, z);
  if (isOn("speedway")) return ovalSurface(x, z, icy);
  if (isOn("freeway")) return freewaySurface(x, z);
  if (!isDrivable(x, z)) return null;
  const y = rampHeight(x, z);
  const { material } = nearestRoad(x, z);
  if (y === 0) return { y, normal: UP, material, edge: edgeAt };
  const side = {
    depth: Math.abs(x) - OUTER,
    normal: [-Math.sign(x), 0, 0] as Direction,
  };
  return {
    y,
    normal: x < 0 ? LEFT_RAMP : RIGHT_RAMP,
    material,
    side,
    edge: edgeAt,
  };
}

/**
 * For a place inside the road, below its surface: the nearest way out through
 * its outer edges, and how far that is. Null if it isn't inside.
 */
function edgeAt(x: number, y: number, z: number) {
  if (y < -ROAD_THICKNESS) return null;
  let nearest: { depth: number; normal: Direction } | null = null;
  for (const r of ROAD) {
    if ((x - r.x1) * (x - r.x2) > 0 || (z - r.z1) * (z - r.z2) > 0) continue;
    const ways: [depth: number, normal: Direction][] = [
      [x - Math.min(r.x1, r.x2), [-1, 0, 0]],
      [Math.max(r.x1, r.x2) - x, [1, 0, 0]],
      [z - Math.min(r.z1, r.z2), [0, 0, -1]],
      [Math.max(r.z1, r.z2) - z, [0, 0, 1]],
    ];
    for (const [depth, normal] of ways) {
      if (nearest && depth >= nearest.depth) continue;
      // Not where another part of the road goes on.
      const past = depth + 0.01;
      if (isOverRoad(x + normal[0] * past, z + normal[2] * past)) continue;
      nearest = { depth, normal };
    }
  }
  return nearest;
}

/** The nearest point of a box or a wall. */
export function nearestOn({ x1, z1, x2, z2 }: Rect, x: number, z: number) {
  return {
    x: Math.max(Math.min(x1, x2), Math.min(Math.max(x1, x2), x)),
    z: Math.max(Math.min(z1, z2), Math.min(Math.max(z1, z2), z)),
  };
}

/** To look up what's near, the map is split into squares this wide. */
const SQUARE = 16;
/** A move over more of them than this is quicker to check against everything. */
const MOST_SQUARES = 16;
const keyOf = (i: number, j: number) => i * 1e5 + j;
/** A bit extra, as rounding mustn't make a difference. */
const SLACK = 0.01;

/** Finds those that might be crossed on the way, out of the hundreds there are. */
function createFinder<T extends Rect>(all: readonly T[]) {
  const squares = new Map<number, T[]>();
  const squareOf = (v: number) => Math.floor(v / SQUARE);
  /** The squares that go from one corner to another, and some slack. */
  const range = (x1: number, z1: number, x2: number, z2: number) =>
    [
      squareOf(Math.min(x1, x2) - SLACK),
      squareOf(Math.max(x1, x2) + SLACK),
      squareOf(Math.min(z1, z2) - SLACK),
      squareOf(Math.max(z1, z2) + SLACK),
    ] as const;
  for (const one of all) {
    const [i1, i2, j1, j2] = range(one.x1, one.z1, one.x2, one.z2);
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        const key = keyOf(i, j);
        const inside = squares.get(key);
        if (inside) inside.push(one);
        else squares.set(key, [one]);
      }
    }
  }

  /** Something in several squares can be in there more than once. */
  return (x: number, z: number, dx: number, dz: number): T[] => {
    const middleX = x + dx / 2, middleZ = z + dz / 2;
    const reachX = Math.abs(dx) / 2 + SLACK, reachZ = Math.abs(dz) / 2 + SLACK;
    const isOnTheWay = ({ x1, z1, x2, z2 }: T) =>
      Math.abs((x1 + x2) / 2 - middleX) <= reachX + Math.abs(x2 - x1) / 2 &&
      Math.abs((z1 + z2) / 2 - middleZ) <= reachZ + Math.abs(z2 - z1) / 2;
    const [i1, i2, j1, j2] = range(x, z, x + dx, z + dz);
    if (!((i2 - i1 + 1) * (j2 - j1 + 1) <= MOST_SQUARES)) {
      return all.filter(isOnTheWay);
    }
    const found: T[] = [];
    for (let i = i1; i <= i2; i++) {
      for (let j = j1; j <= j2; j++) {
        for (const one of squares.get(keyOf(i, j)) ?? []) {
          if (isOnTheWay(one)) found.push(one);
        }
      }
    }
    return found;
  };
}
const rocksOnTheWay = createFinder(ROCKS);
const fencesOnTheWay = createFinder(FENCES);
const parapetsOnTheWay = createFinder(PARAPET_LINES);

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
  const standing: Rect[] = isOn("mountain")
    ? [
      ...rocksOnTheWay(x, z, dx, dz),
      ...BUILDING_SIDES.filter(({ top }) => y < top),
      ...[...PLOUGH_SIDES, ...BOULDER_SIDES].filter(({ top }) => y < top),
    ]
    : !isOn("wharf")
    // Missiles come in from outside of it.
    ? (isOn("freeway")
      ? parapetsOnTheWay(x, z, dx, dz)
      : icy
      ? []
      : fencesOnTheWay(x, z, dx, dz)).filter((f) =>
        y < f.top && isOutwards(f, dx, dz)
      )
    : [
      ...WALL_SIDES.filter((_, i) =>
        isStanding(walls, i) && y < WALL_THINGS[i].height
      ).flat(),
      ...y < ARCH_HEIGHT ? POST_SIDES : [],
    ];
  for (const w of standing) {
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
/** The way round: up one straight, left at the end, and back down the other. */
const WHARF = createGuide([
  { x: -TURN_RADIUS, z: STRAIGHT_HALF + TURN_RADIUS, radius: TURN_RADIUS },
  { x: TURN_RADIUS, z: STRAIGHT_HALF + TURN_RADIUS, radius: TURN_RADIUS },
  { x: TURN_RADIUS, z: -STRAIGHT_HALF - TURN_RADIUS, radius: TURN_RADIUS },
  { x: -TURN_RADIUS, z: -STRAIGHT_HALF - TURN_RADIUS, radius: TURN_RADIUS },
]);
let guide = WHARF;
export let LAP_LENGTH = WHARF.length;

/** How far round the lap something is, and how far to the right of the line. */
export const besideTrack = (x: number, z: number) => guide.beside(x, z);

/** Metres along the centreline, in the direction of travel, from 0 to LAP_LENGTH. */
export const progressAt = (x: number, z: number) => besideTrack(x, z).progress;

/** The point on the centreline at some progress. Inverse of progressAt. */
export function centreline(progress: number) {
  const { x, y, z } = guide.at(progress);
  return { x, y, z };
}

/** Which way is forward at some progress. */
export const headingAt = (progress: number) => guide.at(progress).heading;

/** The place this far to the right of the centreline. Inverse of besideTrack. */
export function placeAt({ progress, aside }: Beside) {
  if (isOn("speedway")) return ovalPlace({ progress, aside });
  if (isOn("mountain")) return passPlace({ progress, aside });
  const { x, y, z, heading } = guide.at(progress);
  const right = rightOf(heading);
  return { x: x + right.x * aside, y, z: z + right.z * aside };
}

/**
 * How much road there is on both sides of the centreline, at most as much as
 * usual, from here until this much further on.
 */
export function roomFrom(progress: number, ahead = 0) {
  if (isOn("wharf") || isOn("speedway")) return TRACK_HALF_WIDTH;
  let room = TRACK_HALF_WIDTH;
  for (let on = 0; on <= ahead; on += 3) {
    const { left, right } = roadEdges(progress + on);
    room = Math.min(room, left, right);
  }
  return room;
}

/** From the middle of the road to its edges, for driving on. */
export function roadEdges(progress: number) {
  if (isOn("freeway")) return clearAt(progress);
  if (!isOn("mountain")) {
    const half = isOn("speedway") ? HALF_WIDTH : TRACK_HALF_WIDTH;
    return { left: half, right: half };
  }
  return roomAt(progress);
}

/** Metres to the end of this straight, or 0 when turning. */
export const distanceToBend = (progress: number) => guide.toBend(progress);

/** The bends within this many metres, with the one it's in, if any. */
export const bendsAhead = (progress: number, ahead: number) =>
  guide.bendsAhead(progress, ahead);

const STRAIGHT = 2 * STRAIGHT_HALF;
/**
 * Where rounds can start: the progress of each start line. They're all on the
 * straights, with room for the whole grid behind them, clear of the pickups.
 */
const WHARF_STARTS: readonly number[] = [
  ...spread(28, STRAIGHT - 28),
  ...spread(44, STRAIGHT - 28).map((along) => WHARF.length / 2 + along),
];

/** Evenly spaced places, about 50 metres apart. */
function spread(first: number, last: number) {
  const gaps = Math.round((last - first) / 50);
  return Array.from(
    { length: gaps + 1 },
    (_, i) => first + (last - first) * i / gaps,
  );
}

export let STARTS = WHARF_STARTS;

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

/** Grid position for a player: two columns, front row first. Uphill, nose up. */
export function gridSlot(id: number, start = STARTS[0], size = 1) {
  const gap = Math.max(ROW_GAP, CAR_GAP * size);
  const progress = start - 4 - Math.floor(id / 2) * gap;
  return facingOn({ progress, aside: id % 2 === 0 ? 2.5 : -2.5 });
}

/** Where a car stands that's there, and faces the way round. */
function facingOn(at: Beside) {
  const { heading, slope } = guide.at(at.progress);
  return { ...placeAt(at), heading, pitch: 0 - Math.atan(slope) };
}

/** Cars come back this far before the place where they went off the road. */
const COME_BACK = 10;
/** They need this much road on both sides, from here to this far ahead. */
const COME_BACK_ROOM = 3.5;
const COME_BACK_AHEAD = 12;

/**
 * Where to put a car back on the road, after it went off at some progress. It's
 * in the middle, a little before that, or further if there's no room there.
 */
export function comeBackAt(
  progress: number,
  isFree: (place: { x: number; z: number }) => boolean,
) {
  for (let back = COME_BACK; back < LAP_LENGTH; back += 2) {
    const at = ((progress - back) % LAP_LENGTH + LAP_LENGTH) % LAP_LENGTH;
    if (roomFrom(at, COME_BACK_AHEAD) < COME_BACK_ROOM) continue;
    if (isOn("freeway") && !canJumpFrom(at)) continue;
    const spot = facingOn({ progress: at, aside: 0 });
    if (isFree(spot)) return spot;
  }
  return gridSlot(0, nearestStart(progress));
}

/** Distance from the pickups to the turn before or after them. */
const TURN_GAP = 15;
/** Where on the lap there are pickups, in the order cars reach them. */
const PICKUP_ROWS = [
  // Further from the turn than the others, to leave room for a starting grid.
  34,
  STRAIGHT - TURN_GAP,
  WHARF.length / 2 + TURN_GAP,
  WHARF.length / 2 + STRAIGHT - TURN_GAP,
];
/** Each row is four boxes side by side across the road. */
const PICKUPS_ACROSS = [-5.25, -1.75, 1.75, 5.25];
/**
 * Down the middle of each side lane: before the ramp, in the air after it, and
 * on the landing strip, beyond where the fastest cars come down. Out of reach
 * from the main road, so they're only for those who turn off.
 */
const LANE_X = OUTER + LANE_WIDTH / 2;
const LANE_PICKUPS = [
  { y: 0, z: 0 },
  { y: RAMP_HEIGHT + 0.7, z: LANE_HALF_LENGTH + 8 },
  { y: 0, z: LANDING.z2 - 18 },
];
/**
 * On their own in the outside corners of each yard, well off the line round the
 * turn: straight on past the first straight, and beside the way out. z is from
 * the end of the straights.
 */
const YARD_PICKUPS = [
  { x: -14.9, z: 23.9 },
  { x: 21.9, z: 16.9 },
];
export interface PickupSpot {
  x: number;
  y: number;
  z: number;
  /** Only cars in the air reach it. */
  isHigh: boolean;
}
const WHARF_PICKUPS: readonly PickupSpot[] = [
  ...PICKUP_ROWS.flatMap((progress) =>
    PICKUPS_ACROSS.map((aside) => ({ ...placeAt({ progress, aside }), y: 0 }))
  ),
  // Laid out for the side where traffic goes towards +z.
  ...[1, -1].flatMap((way) =>
    LANE_PICKUPS.map(({ y, z }) => ({ x: -way * LANE_X, y, z: way * z }))
  ),
  ...[1, -1].flatMap((end) =>
    YARD_PICKUPS.map(({ x, z }) => ({
      x: end * x,
      y: 0,
      z: end * (STRAIGHT_HALF + z),
    }))
  ),
].map((spot) => ({ ...spot, isHigh: spot.y > 0 }));
export let PICKUP_SPOTS = WHARF_PICKUPS;

interface Limits {
  /** The camera shows cars up to this many metres from the leader. */
  inView: number;
  /** Off screen, they have until this far away to recover before they're out. */
  behind: number;
}
const LIMITS: Record<TrackName, Limits> = {
  wharf: { inView: 35, behind: 75 },
  // The road bends more, so a tighter group is easier to follow.
  mountain: { inView: 25, behind: 50 },
  // Being left behind is the only way to go out.
  speedway: { inView: 30, behind: 45 },
  freeway: { inView: 30, behind: 55 },
};
const COURSES = {
  wharf: { guide: WHARF, starts: WHARF_STARTS, pickups: WHARF_PICKUPS },
  mountain: { guide: PASS, starts: PASS_STARTS, pickups: PASS_PICKUPS },
  speedway: { guide: OVAL, starts: OVAL_STARTS, pickups: OVAL_PICKUPS },
  freeway: {
    guide: FREEWAY,
    starts: FREEWAY_STARTS,
    pickups: FREEWAY_PICKUPS,
  },
};
export let MAX_IN_VIEW = LIMITS[inUse].inView;
export let MAX_BEHIND = LIMITS[inUse].behind;

/**
 * Switch to another track. Rooms can be on different ones, and share all this,
 * so call it before doing anything with a world: stepWorld does it too.
 */
export function useTrack(track: TrackName, withIce = false) {
  const isFrozen = withIce && track === "speedway";
  if (track === inUse && isFrozen === icy) return;
  inUse = track;
  icy = isFrozen;
  const next = COURSES[track];
  guide = next.guide;
  LAP_LENGTH = guide.length;
  ({ inView: MAX_IN_VIEW, behind: MAX_BEHIND } = LIMITS[track]);
  STARTS = next.starts;
  // Out on the grass, they would be in the sea.
  PICKUP_SPOTS = icy ? ICY_PICKUPS : next.pickups;
}
