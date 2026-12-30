/**
 * The harbour around the road: mostly to look at, but solid. On the x < 0 side,
 * jetties lead to a quay with warehouses. On the other is the open sea, with a
 * ship. wharf_models.ts draws it all.
 */
import type { Surface } from "./body.ts";
import {
  isOverRoad,
  isStanding,
  LANE_WIDTH,
  type Rect,
  SEA_LEVEL,
  type Standing,
  surfaceAt,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
  WALL_THICKNESS,
  WALL_THINGS,
  WALLS,
} from "./track.ts";

/** A box, with its sides along x and z. */
export interface Solid extends Rect {
  top: number;
  /** Cars can stand on it, but don't bounce off its sides. */
  isFloor?: boolean;
  /** Only there when this one of the WALLS is. */
  wall?: number;
}

const OUTER = TURN_RADIUS + TRACK_HALF_WIDTH;

const boxAt = (
  x: number,
  z: number,
  wide: number,
  long: number,
  top: number,
): Solid => ({
  x1: x - wide / 2,
  z1: z - long / 2,
  x2: x + wide / 2,
  z2: z + long / 2,
  top,
});

/** Where the quay starts. It goes on for as far as anyone can see. */
export const QUAY: Solid = {
  x1: -140,
  z1: -260,
  x2: -50,
  z2: 260,
  top: 0,
  isFloor: true,
};

export const JETTY_WIDTH = 8;
export interface Jetty {
  /** The side of the track that it's on. */
  side: -1 | 1;
  z: number;
  /** How far from the middle of the track it reaches. */
  end: number;
}
export const JETTIES: readonly Jetty[] = [
  ...[-168, -72, 142].map((z) => ({ side: -1 as const, z, end: -QUAY.x2 })),
  ...[-148, 72, 160].map((z) => ({ side: 1 as const, z, end: 41 })),
];
/** Low barriers keep cars off the jetties, unless they're thrown over. */
export const BARRIER_HEIGHT = 1;

const jettyFloor = ({ side, z, end }: Jetty): Solid => ({
  x1: side > 0 ? OUTER : -end,
  z1: z - JETTY_WIDTH / 2,
  x2: side > 0 ? end : -OUTER,
  z2: z + JETTY_WIDTH / 2,
  top: 0,
  isFloor: true,
});
export const JETTY_FLOORS = JETTIES.map(jettyFloor);
export const BARRIERS = JETTIES.map(({ side, z }) =>
  boxAt(
    side * (OUTER + WALL_THICKNESS / 2),
    z,
    WALL_THICKNESS,
    JETTY_WIDTH,
    BARRIER_HEIGHT,
  )
);

/** The legs of the cranes on some of the jetties, which are this wide. */
export const CRANE_WIDTH = 3;
export const CRANES = JETTIES.filter((_, i) => i !== 1).map((
  { side, z, end },
) => boxAt(side * (side > 0 ? end - 3 : 38), z, CRANE_WIDTH, CRANE_WIDTH, 5));

/** Containers lying about on the jetties, lengthwise. */
export const CARGO: readonly Solid[] = [
  boxAt(-28, -166, 6, 2.44, 2.6),
  boxAt(-31, -73.5, 6, 2.44, 5.2),
  boxAt(-39, -70.5, 6, 2.44, 2.6),
  boxAt(-29, 143.5, 6, 2.44, 2.6),
  boxAt(29, -149.5, 6, 2.44, 5.2),
  boxAt(30, 73.5, 6, 2.44, 2.6),
  boxAt(29, 158.5, 6, 2.44, 2.6),
];

/** On the quay. */
export const WAREHOUSES: readonly Solid[] = [
  boxAt(-67, -205, 22, 44, 9),
  boxAt(-65, -128, 18, 50, 8),
  boxAt(-66, 38, 20, 40, 9),
  boxAt(-65, 190, 18, 60, 8),
];
export const FACTORY: Solid = boxAt(-70, -30, 26, 60, 11);
export const TANKS: readonly Solid[] = [88, 101, 114].map((z) =>
  boxAt(-62, z, 11, 11, 8)
);

/** Its deck, and what's on it. */
export const SHIP: Solid = boxAt(60, -25, 20, 150, 1);
export const SHIP_CARGO: Solid = boxAt(60, -18, 14.64, 104, 8.8);
export const SHIP_BRIDGE: Solid = boxAt(60, -84, 17, 9, 17);

/** Things that rise out of the sea, for cars to bounce off as they fall in. */
export interface Iceberg {
  x: number;
  z: number;
  /** At the waterline. */
  radius: number;
  top: number;
}
export const ICEBERGS: readonly Iceberg[] = [
  { x: 33, z: -192, radius: 6, top: -1.5 },
  { x: 35, z: -124, radius: 5.5, top: -2.4 },
  { x: 34, z: -52, radius: 5, top: -2.8 },
  { x: 37, z: 3, radius: 6.5, top: -1.2 },
  { x: 33, z: 50, radius: 4.5, top: -3 },
  { x: 31, z: 112, radius: 6, top: -1.8 },
  { x: 36, z: 192, radius: 7, top: 0.5 },
  { x: 62, z: 95, radius: 12, top: 7 },
  { x: 85, z: 150, radius: 17, top: 12 },
  { x: 58, z: 205, radius: 11, top: 5 },
  { x: 92, z: 30, radius: 14, top: 9 },
  { x: 66, z: -150, radius: 13, top: 8 },
  { x: 95, z: -200, radius: 18, top: 13 },
  { x: -37, z: -130, radius: 4.5, top: -3 },
  { x: -39, z: 10, radius: 5, top: -2.6 },
  { x: -36, z: 185, radius: 5.5, top: -2.2 },
  { x: 8, z: 262, radius: 10, top: 3 },
  { x: -10, z: -264, radius: 11, top: 4 },
];

export interface Boat {
  x: number;
  z: number;
  length: number;
  width: number;
  /** Lies along x, like the jetties, or along z. */
  isAcross: boolean;
  deck: number;
}
export const BOATS: readonly Boat[] = [
  { x: -35, z: -159.5, length: 13, width: 5, isAcross: true, deck: -4.2 },
  { x: -36, z: -80.5, length: 14, width: 5.2, isAcross: true, deck: -4 },
  { x: -36, z: 133, length: 13, width: 5, isAcross: true, deck: -4.2 },
  { x: -34, z: 48, length: 12, width: 4.6, isAcross: false, deck: -4.4 },
  { x: -34, z: -28, length: 13, width: 5, isAcross: false, deck: -4.2 },
  { x: 32, z: -139.5, length: 13, width: 5, isAcross: true, deck: -4.2 },
  { x: 32, z: 81, length: 12, width: 4.6, isAcross: true, deck: -4.4 },
  { x: 32, z: 169, length: 14, width: 5.2, isAcross: true, deck: -4 },
];

/** What a wall takes up, just outside the road. */
function wallSolid(wall: number): Solid {
  const { x1, z1, x2, z2 } = WALLS[wall];
  const { height, depth, overhang = 0 } = WALL_THINGS[wall];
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
    top: height,
    wall,
  };
}
export const WALL_SOLIDS: readonly Solid[] = WALLS.map((_, i) => wallSolid(i));

/** Everything with a flat top. Where they overlap, the first one counts. */
const SOLIDS: readonly Solid[] = [
  ...WALL_SOLIDS,
  ...BARRIERS,
  ...CRANES,
  ...CARGO,
  ...JETTY_FLOORS,
  ...WAREHOUSES,
  FACTORY,
  ...TANKS,
  QUAY,
  SHIP_CARGO,
  SHIP_BRIDGE,
  SHIP,
];
/** Walls aren't included: they're flat, so that cars can lean on them. */
const WITH_SIDES = SOLIDS.filter((s) => !s.isFloor && s.wall === undefined);

const isThere = ({ wall }: Solid, walls: Standing) =>
  wall === undefined || isStanding(walls, wall);
const covers = ({ x1, z1, x2, z2 }: Rect, x: number, z: number) =>
  x > x1 && x < x2 && z > z1 && z < z2;

/** The things near a car that it could bounce off, at its height. */
export function solidsNear(x: number, y: number, z: number, reach: number) {
  // Nothing sticks out over the road.
  if (Math.abs(x) < OUTER - reach) return [];
  return WITH_SIDES.filter((s) =>
    y < s.top - STEP && x > s.x1 - reach && x < s.x2 + reach &&
    z > s.z1 - reach && z < s.z2 + reach
  );
}
/** Cars this close to the top of something get onto it. */
export const STEP = 0.4;

/** How steeply cars slide off boats. They're drawn flatter than that. */
const BOAT_SLOPE = 0.5;

/**
 * Boats and icebergs. They're all sloping, as nobody should get stuck on one:
 * they'd be neither in the round nor out of it.
 */
export function floatingAt(x: number, z: number): Surface | null {
  if (Math.abs(x) < OUTER + LANE_WIDTH && Math.abs(z) < 240) return null;
  for (const b of ICEBERGS) {
    const dx = x - b.x;
    const dz = z - b.z;
    const away = Math.hypot(dx, dz);
    if (away >= b.radius) continue;
    const slope = (b.top - SEA_LEVEL) / b.radius;
    const aside = away > 0 ? slope / away : 0;
    return leaning(b.top - slope * away, dx * aside, dz * aside);
  }
  for (const b of BOATS) {
    const dx = x - b.x;
    const dz = z - b.z;
    const [along, aside] = b.isAcross ? [dx, dz] : [dz, dx];
    if (Math.abs(along) > b.length / 2 || Math.abs(aside) > b.width / 2) {
      continue;
    }
    const y = b.deck + BOAT_SLOPE * (b.width / 4 - Math.abs(aside));
    const lean = Math.sign(aside) * BOAT_SLOPE;
    return b.isAcross ? leaning(y, 0, lean) : leaning(y, lean, 0);
  }
  return null;
}

function leaning(y: number, x: number, z: number): Surface {
  const length = Math.hypot(x, 1, z);
  return { y, normal: [x / length, 1 / length, z / length] };
}

/**
 * Which way to push a fallen car that's over a boat or an iceberg, or it could
 * end up balanced on top.
 */
export function wayOff(x: number, z: number) {
  const near = [...ICEBERGS, ...BOATS].find((b) => {
    const reach = "radius" in b ? b.radius : b.length / 2;
    return Math.hypot(x - b.x, z - b.z) < reach + 2;
  });
  if (!near) return null;
  let [dx, dz] = [x - near.x, z - near.z];
  // Over the side of a boat, not along it.
  if ("length" in near) {
    if (near.isAcross) dx = 0;
    else dz = 0;
  }
  const away = Math.hypot(dx, dz);
  if (away > 0) return { x: dx / away, z: dz / away };
  return "length" in near && near.isAcross ? { x: 0, z: 1 } : { x: 1, z: 0 };
}

/** Anything there is to stand on: the road, or whatever is beyond it. */
export function groundAt(
  x: number,
  z: number,
  walls: Standing,
): Surface | null {
  const onRoad = surfaceAt(x, z);
  if (onRoad) return onRoad;
  for (const s of SOLIDS) {
    if (covers(s, x, z) && isThere(s, walls)) return tops.get(s)!;
  }
  return floatingAt(x, z);
}
const tops = new Map(
  SOLIDS.map((s): [Solid, Surface] => [s, { y: s.top, normal: [0, 1, 0] }]),
);
