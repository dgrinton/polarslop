/**
 * The freeway: an elevated road through Tokyo, high above the streets, and far
 * from finished. Most of it has a parapet on both sides. There's none where it's
 * still being built: there the edges are open, half of the road may be missing,
 * and in two places all of it is, so cars have to jump.
 */
import type { Surface, Vec } from "./body.ts";
import { GRAVITY } from "./body.ts";
import {
  type Beside,
  type Corner,
  createGuide,
  type Height,
  rightOf,
} from "./guide.ts";
import { createBypass } from "./bypass.ts";
import { BANK, createCountryside } from "./countryside.ts";
import type { MaterialName } from "./materials.ts";
import { upFrom } from "./mountain.ts";
import { createSideRoad, type SideRoadPlan } from "./side_road.ts";

/** Going round to the left, more or less. */
const IN_CITY: readonly Corner[] = [
  { x: -160, z: 230, radius: 60 },
  { x: 10, z: 250, radius: 55 },
  { x: 90, z: 150, radius: 45 },
  { x: 220, z: 180, radius: 50 },
  { x: 250, z: -60, radius: 70 },
  { x: 120, z: -90, radius: 45 },
  { x: 110, z: -240, radius: 50 },
  // The off-ramp.
  { x: -40.76, z: -260.13, radius: 20 },
];
const CORNERS: readonly Corner[] = [
  ...IN_CITY,
  // Out of the city, and through the rice fields.
  { x: -30, z: -400, radius: 42 },
  { x: -105, z: -452, radius: 50 },
  // Up the mountain, with two hairpins.
  { x: -196, z: -446, radius: 18 },
  { x: -198, z: -486, radius: 18 },
  { x: -104, z: -494, radius: 18 },
  { x: -106, z: -534, radius: 18 },
  { x: -196, z: -530, radius: 45 },
  // Past the shrine at the top, and down the other side.
  { x: -262, z: -562, radius: 40 },
  { x: -322, z: -536, radius: 24 },
  { x: -274, z: -486, radius: 22 },
  { x: -330, z: -444, radius: 22 },
  { x: -272, z: -410, radius: 24 },
  { x: -215, z: -345, radius: 26 },
  // The on-ramp: a sharp turn at the bottom, and it joins at an angle.
  { x: -210.9, z: -232.6, radius: 18 },
  { x: -160, z: -181.7, radius: 30 },
];
/** Level at each top and bottom. Also level where cars jump, and land. */
const HEIGHTS: readonly Height[] = [
  { at: 35, y: 10 },
  { at: 165, y: 18 },
  { at: 300, y: 18 },
  { at: 500, y: 0 },
  { at: 530, y: 0 },
  { at: 605, y: 7 },
  { at: 655, y: 4 },
  { at: 775, y: 17 },
  { at: 925, y: 17 },
  { at: 1030, y: 26 },
  { at: 1205, y: 22 },
  { at: 1350, y: 11 },
  // Down the off-ramp.
  { at: 1404, y: 11 },
  { at: 1458, y: -0.5 },
  { at: 1560, y: 0 },
  { at: 1630, y: 2 },
  { at: 1740, y: 11 },
  { at: 1860, y: 26 },
  { at: 1995, y: 42 },
  { at: 2050, y: 42 },
  { at: 2180, y: 24 },
  { at: 2310, y: 3 },
  { at: 2400, y: -3 },
  // Up the on-ramp.
  { at: 2430, y: -3 },
  { at: 2489, y: 9.5 },
];
const LINE = createGuide(CORNERS, HEIGHTS);

/** From the middle of the road to its edges, where it's finished. */
export const HALF_ROAD = 7;
/** How far down its edges go. */
export const DECK = 1.5;
/** Cars can hang over an open edge by this much before they fall. */
const LEEWAY = 0.6;
/** Of the parapet, above the road. Cars that are thrown higher go over it. */
export const PARAPET_HEIGHT = 1.1;
/** The streets down below. */
export const STREET = -10;
/** Cars this far inside the ground still come back out. */
const STREET_LIP = 3;
/** Cars that are this far below the road are out. */
const OUT_IN_CITY = 6;
const OUT_IN_COUNTRY = 2.2;

/** Where the off-ramp leaves the freeway. The on-ramp joins it at the start. */
const FORK = 1386;
/** The same as HALF_ROAD for the ramps, and how long they take to narrow. */
const HALF_RAMP = 3.75;
const RAMP_NARROWS = 20;
/** From the middle to the edges, if there were no country road. */
function halfInCity(progress: number) {
  const on = Math.min(progress - FORK, LINE.length - progress);
  return HALF_ROAD + (HALF_RAMP - HALF_ROAD) * eased(on / RAMP_NARROWS).part;
}

/** The part of the lap that's out of town. */
export const COUNTRYSIDE = createCountryside(LINE, halfInCity, STREET);
/** Whether it's one of the ramps, between the freeway and the country. */
export const isRamp = (progress: number) =>
  progress > FORK && !COUNTRYSIDE.has(progress);

/** Where all of the road is missing: cars go up a ramp, and have to jump. */
export interface Gap {
  /** Where it starts, in metres along the lap, and how long it is. */
  at: number;
  length: number;
  /** The ramp before it: how long that is, and how high. */
  run: number;
  rise: number;
  /** How high the other side is, and how long the way down from there is. */
  land: number;
  settle: number;
}
export const GAPS: readonly Gap[] = [
  { at: 205, length: 18, run: 38, rise: 3.2, land: 1.2, settle: 34 },
  { at: 896, length: 12, run: 26, rise: 1.8, land: 0.3, settle: 14 },
];

/** A place where the road is wider or narrower, with no parapet there. */
export interface Work {
  /** Its middle, in metres along the lap, and how long it is. */
  at: number;
  length: number;
  /** How far before and after that it takes to change. */
  ramp: number;
  /** How much further it is to the edges. */
  left?: number;
  right?: number;
  /** Which sides have no parapet. */
  open: "left" | "right" | "both";
}
export const WORKS: readonly Work[] = [
  // The outside of the first bend.
  { at: 412, length: 44, ramp: 8, open: "right" },
  // Beside a hole, see below.
  { at: 480, length: 34, ramp: 4, open: "right" },
  // Only the right half has been built.
  { at: 611, length: 24, ramp: 12, left: -4.6, open: "both" },
  { at: 672, length: 34, ramp: 8, open: "left" },
  // Where another road will join.
  { at: 788, length: 40, ramp: 18, right: 5, open: "right" },
  { at: 1122, length: 40, ramp: 8, open: "left" },
  // A bridge that's only there for now.
  { at: 1188, length: 34, ramp: 12, left: -3.1, right: -3.1, open: "both" },
  { at: 1344, length: 34, ramp: 4, open: "left" },
];

/** Mountain bends without a rail on the outside. */
export const CLIFFS: readonly {
  from: number;
  to: number;
  side: "left" | "right";
}[] = [
  // Round the first hairpin.
  { from: 1702, to: 1728, side: "left" },
  // Where it's narrow, before the shrine.
  { from: 1928, to: 1954, side: "left" },
  // On the way down.
  { from: 2112, to: 2138, side: "left" },
  { from: 2193, to: 2216, side: "right" },
];

/** Where there's nothing in part of the road, but it goes on beside that. */
export interface Hole {
  /** Where it starts, and how long it is. */
  at: number;
  length: number;
  /** From here to there, to the right of the middle. */
  from: number;
  to: number;
}
export const HOLES: readonly Hole[] = [
  // Leaves a narrow strip on the outside.
  { at: 468, length: 24, from: 0.4, to: 3.7 },
  // All the way to the edge.
  { at: 1336, length: 16, from: -HALF_ROAD - 1, to: -1.2 },
];
/** Other roads, which are closed. They meet the freeway where it's straight. */
const SIDE_ROADS_PLAN: readonly SideRoadPlan[] = [
  { at: 80, way: -1, side: "right", length: 320, y: 12 },
  { at: 95, way: 1, side: "left", length: 120, y: 9, isCutOff: true },
  { at: 262, way: 1, side: "right", length: 320, y: 24 },
  { at: 697, way: 1, side: "right", length: 320, y: 2 },
  { at: 1345, way: -1, side: "right", length: 130, y: 12, isCutOff: true },
];
export const SIDE_ROADS = SIDE_ROADS_PLAN.map((plan) =>
  createSideRoad(plan, LINE, HALF_ROAD)
);
/** The freeway itself, from the off-ramp to the on-ramp. */
export const BYPASS = createBypass(IN_CITY, LINE, FORK, HALF_ROAD, halfInCity);
export const CLOSED_ROADS = [...SIDE_ROADS, BYPASS];
export type ClosedRoad = typeof CLOSED_ROADS[number];
/** Whether there are barriers in place of the parapet, at a closed road. */
export const isClosedOff = (at: Beside) =>
  CLOSED_ROADS.some((road) => road.isMouth(at));

/** Bots begin to move over this long before a hole. */
const HOLE_RAMP = 24;

/** How far off something is, by the shorter way round. */
const offFrom = (at: number, progress: number) =>
  progress - at - LINE.length * Math.round((progress - at) / LINE.length);

/** Up to t = 1, and back down if it goes on. Also how fast that changes. */
function eased(t: number) {
  if (t <= 0) return { part: 0, change: 0 };
  if (t >= 1) return { part: 1, change: 0 };
  return { part: t * t * (3 - 2 * t), change: 6 * t * (1 - t) };
}

/** How much higher the road is near a gap, and how much that climbs. */
function bumpAt(progress: number) {
  for (const { at, length, run, rise, land, settle } of GAPS) {
    const on = offFrom(at, progress);
    if (on <= -run || on >= length + settle) continue;
    if (on <= 0) {
      const t = 1 + on / run;
      return { y: rise * t * t, slope: 2 * rise * t / run };
    }
    if (on < length) {
      const slope = (land - rise) / length;
      return { y: rise + slope * on, slope };
    }
    const t = 1 - (on - length) / settle;
    return { y: land * t * t, slope: -2 * land * t / settle };
  }
  return { y: 0, slope: 0 };
}

function heightAt(progress: number) {
  const { y, slope } = LINE.heightAt(progress);
  const bump = bumpAt(progress);
  return { y: y + bump.y, slope: slope + bump.slope };
}

/** The same line, but it goes up the ramps, and straight across the gaps. */
export const FREEWAY: typeof LINE = {
  ...LINE,
  heightAt,
  at: (progress) => ({ ...LINE.at(progress), ...heightAt(progress) }),
};

/** The slowest that a car can go to get across a gap, in m/s. */
export function jumpSpeed({ at, length, rise, land }: Gap) {
  const { slope } = heightAt(at);
  // If it came down just as far as the edge of the other side.
  const drop = slope * length + rise - land -
    (LINE.heightAt(at + length).y - LINE.heightAt(at).y);
  return length / Math.sqrt(2 * drop / GRAVITY);
}

/** The gap that's there, if there is one. */
export const gapAt = (progress: number) =>
  GAPS.find(({ at, length }) => {
    const on = offFrom(at, progress);
    return on > 0 && on < length;
  });

/** Whether something there, going this fast, will get across the gap ahead. */
export function willClear(x: number, z: number, vx: number, vz: number) {
  const { progress } = LINE.beside(x, z);
  const gap = gapAt(progress);
  if (!gap) return false;
  const { heading } = LINE.at(progress);
  return vx * Math.sin(heading) + vz * Math.cos(heading) > jumpSpeed(gap);
}

const METRES = Array.from({ length: Math.ceil(LINE.length) }, (_, i) => i);
const reaches = ({ at, length, ramp }: Work, metre: number) =>
  Math.abs(offFrom(at, metre + 0.5)) < length / 2 + ramp + 1;
/** For each metre of the lap, what reaches it. */
const NEARBY = METRES.map((metre) => WORKS.filter((w) => reaches(w, metre)));
/** And whether there's a parapet on each side. */
const PARAPETS = METRES.map((metre) => {
  const isGap = GAPS.some(({ at, length }) => {
    const on = offFrom(at, metre + 0.5);
    return on > -1 && on < length + 1;
  });
  const isOpen = (side: Work["open"]) =>
    NEARBY[metre].some(({ open }) => open === side || open === "both") ||
    CLIFFS.some((c) => c.side === side && metre >= c.from && metre < c.to);
  return {
    left: !isGap && !isOpen("left"),
    right: !isGap && !isOpen("right"),
  };
});
const metreOf = (progress: number) =>
  Math.floor(progress - LINE.length * Math.floor(progress / LINE.length));
export const parapetsAt = (progress: number) =>
  PARAPETS[metreOf(progress)] ?? PARAPETS[0];

interface Edge {
  /** How far it is from the middle of the road. */
  to: number;
  /** How much that changes per metre. */
  change: number;
}

/** The outer edges of the road. There may be holes before those. */
export function deckAt(progress: number): { left: Edge; right: Edge } {
  // Cars ask for the same place several times in a row.
  if (progress !== decked.progress) {
    decked = { progress, deck: findDeck(progress) };
  }
  return decked.deck;
}
let decked = { progress: 0, deck: findDeck(0) };

function findDeck(progress: number) {
  const [to, change] = [
    COUNTRYSIDE.halfAt(progress),
    COUNTRYSIDE.halfChange(progress),
  ];
  const [left, right] = [{ to, change }, { to, change }];
  for (const w of NEARBY[metreOf(progress)] ?? []) {
    const off = offFrom(w.at, progress);
    const { part, change } = eased(
      (w.length / 2 + w.ramp - Math.abs(off)) / w.ramp,
    );
    const along = -Math.sign(off) * change / w.ramp;
    left.to += (w.left ?? 0) * part;
    left.change += (w.left ?? 0) * along;
    right.to += (w.right ?? 0) * part;
    right.change += (w.right ?? 0) * along;
  }
  return { left, right };
}

/** How far it is to either side before there's no road, on the way round. */
export function clearAt(progress: number) {
  const deck = deckAt(progress);
  let [left, right] = [deck.left.to, deck.right.to];
  for (const { at, length, from, to } of HOLES) {
    const off = Math.abs(offFrom(at + length / 2, progress)) - length / 2;
    const { part } = eased(1 - off / HOLE_RAMP);
    // Past whichever side of it has more room.
    if (from + to > 0) right = Math.min(right, right + (from - right) * part);
    else left = Math.min(left, left + (-to - left) * part);
  }
  return { left, right };
}

/** The nearest place where there is road, and how far off that is. */
function nearestDeck({ progress, aside }: Beside) {
  const { left, right } = deckAt(progress);
  let on = Math.max(-left.to, Math.min(right.to, aside));
  let along = 0;
  const gap = gapAt(progress);
  if (gap) {
    const into = offFrom(gap.at, progress);
    along = into < gap.length / 2 ? -into : gap.length - into;
  } else {
    for (const { at, length, from, to } of HOLES) {
      const into = offFrom(at, progress);
      if (into <= 0 || into >= length || on <= from || on >= to) continue;
      // Out through the nearest side of it, but not past the edge of the road.
      const ways = [
        ...from > -left.to ? [[on - from, 0, from]] : [],
        ...to < right.to ? [[to - on, 0, to]] : [],
        [into, -into, on],
        [length - into, length - into, on],
      ];
      [, along, on] = ways.reduce((a, b) => b[0] < a[0] ? b : a);
    }
  }
  const off = aside - on;
  return {
    progress: progress + along,
    aside: on,
    distance: along === 0 ? Math.abs(off) : Math.sqrt(off * off + along ** 2),
  };
}

/** Somewhere beside the middle of the road, at its height. */
export function freewayPlace({ progress, aside }: Beside) {
  const { x, y, z, heading } = FREEWAY.at(progress);
  const right = rightOf(heading);
  return { x: x + right.x * aside, y, z: z + right.z * aside };
}

/** How far beside the road the parapets are, and how high they are. */
export const halfRoadAt = COUNTRYSIDE.halfAt;
export const parapetHeight = (progress: number, side: "left" | "right") =>
  COUNTRYSIDE.has(progress) && COUNTRYSIDE.bankAt(progress, side) > 0.5
    ? BANK
    : PARAPET_HEIGHT;

/** The parts that aren't finished have no asphalt yet. */
const materialAt = (progress: number): MaterialName =>
  NEARBY[metreOf(progress)]?.length > 0 ? "concrete" : "asphalt";

/** The nearest place on the road, what it's made of, and how far that is. */
export function nearestOnFreeway(x: number, z: number) {
  const at = LINE.beside(x, z);
  const { progress, aside, distance } = nearestDeck(at);
  const on = distance === 0 ? { x, z } : freewayPlace({ progress, aside });
  return { x: on.x, z: on.z, distance, material: materialAt(progress) };
}

/** The closed road that's there, for what has been thrown over the barriers. */
function closedRoadAt(x: number, z: number, { progress, aside }: Beside) {
  if (Math.abs(aside) <= halfRoadAt(progress)) return null;
  for (const road of CLOSED_ROADS) {
    const spot = road.beside(x, z);
    if (!spot || spot.along > road.length) continue;
    if (Math.abs(spot.out) <= road.half) return { road, ...spot };
  }
  return null;
}

/** Whether a car can be there without falling. */
export function isOnFreeway(x: number, z: number) {
  const at = LINE.beside(x, z);
  return nearestDeck(at).distance <= LEEWAY || closedRoadAt(x, z, at) !== null;
}

/** How high the road is, at the nearest place on the line if there's none. */
export function freewayHeight(x: number, z: number) {
  const at = LINE.beside(x, z);
  const side = closedRoadAt(x, z, at);
  return side ? side.road.heightAt(side) : heightAt(at.progress).y;
}

const ON_STREET: Surface = {
  y: STREET,
  normal: [0, 1, 0],
  material: "asphalt",
  lip: STREET_LIP,
};

/** The ground out of town, or the street. */
function landAt(x: number, z: number): Surface {
  const y = COUNTRYSIDE.groundAt(x, z);
  if (y === STREET) return ON_STREET;
  const [dx, dz] = [
    COUNTRYSIDE.groundAt(x + 0.5, z) - COUNTRYSIDE.groundAt(x - 0.5, z),
    COUNTRYSIDE.groundAt(x, z + 0.5) - COUNTRYSIDE.groundAt(x, z - 0.5),
  ];
  const up = 1 / Math.sqrt(1 + dx * dx + dz * dz);
  return {
    y,
    normal: [-dx * up, up, -dz * up],
    material: "grass",
    lip: STREET_LIP,
  };
}

/** Cars can still drive on land that's no further below the road than this. */
const LOWEST_LAND = 0.9;
/** Land beside the road that isn't below it, such as above a bank. */
function hillside(x: number, z: number, { progress }: Beside) {
  if (!COUNTRYSIDE.has(progress)) return null;
  const road = heightAt(progress).y;
  if (COUNTRYSIDE.groundAt(x, z) < road - LOWEST_LAND) return null;
  return landAt(x, z);
}

/** How far below the road cars are out: there's less room below a hillside. */
export const freewayDepth = (x: number, z: number) =>
  COUNTRYSIDE.has(LINE.beside(x, z).progress) ? OUT_IN_COUNTRY : OUT_IN_CITY;

/** The road, or null where there's nothing under it but the street. */
export function freewaySurface(x: number, z: number): Surface | null {
  const at = LINE.beside(x, z);
  const side = closedRoadAt(x, z, at);
  if (side) {
    const { road, along, out } = side;
    const y = road.heightAt(side);
    const slope = road.heightAt({ along: along + 1, out }) - y;
    const normal = upFrom(road.headingAt(along), slope, 0);
    return { y, normal, material: "asphalt" };
  }
  if (nearestDeck(at).distance > LEEWAY) return hillside(x, z, at);
  const { y, slope } = heightAt(at.progress);
  const { heading } = LINE.at(at.progress);
  return {
    y,
    normal: upFrom(heading, slope, 0),
    material: materialAt(at.progress),
    edge: edgeOut,
  };
}

/** Further from an edge than this, it makes no difference. */
const EDGE_WIDTH = 2;

/** From inside the road: the nearest way out over an open edge, if any. */
function edgeOut(x: number, y: number, z: number) {
  const at = LINE.beside(x, z);
  const { progress, aside } = at;
  if (y < heightAt(progress).y - DECK) return null;
  if (nearestDeck(at).distance > 0) return null;
  const { heading } = LINE.at(progress);
  const ahead: Vec = [Math.sin(heading), 0, Math.cos(heading)];
  const right = rightOf(heading);
  let best: { depth: number; normal: Vec } | null = null;
  const add = (depth: number, along: number, across: number) => {
    if (depth < 0 || depth >= (best?.depth ?? EDGE_WIDTH)) return;
    const length = Math.hypot(along, across);
    best = {
      depth: depth / length,
      normal: [
        (ahead[0] * along + right.x * across) / length,
        0,
        (ahead[2] * along + right.z * across) / length,
      ],
    };
  };
  const deck = deckAt(progress);
  const parapets = parapetsAt(progress);
  if (!parapets.left) add(aside + deck.left.to, -deck.left.change, -1);
  if (!parapets.right) add(deck.right.to - aside, -deck.right.change, 1);
  for (const gap of GAPS) {
    const into = offFrom(gap.at, progress);
    add(-into, 1, 0);
    add(into - gap.length, -1, 0);
  }
  for (const hole of HOLES) {
    const into = offFrom(hole.at, progress);
    if (into > 0 && into < hole.length) {
      add(hole.from - aside, 0, 1);
      add(aside - hole.to, 0, -1);
    } else if (aside > hole.from && aside < hole.to) {
      add(-into, 1, 0);
      add(into - hole.length, -1, 0);
    }
  }
  return best;
}

/** For cars that have fallen: the side of the road, or the street below it. */
export function belowFreeway(x: number, y: number, z: number): Surface {
  if (y < freewayHeight(x, z) - DECK) return landAt(x, z);
  const road = freewaySurface(x, z);
  return road ? { ...road, lip: 0 } : landAt(x, z);
}

/** Cars further past the parapet than this went over it. */
const PAST = 0.5;

/** The same for the parapets of a closed road. */
function nearestOnSide(
  x: number,
  y: number,
  z: number,
  reach: number,
  at: Beside,
) {
  const side = closedRoadAt(x, z, at);
  if (!side) return null;
  const { road, along, out } = side;
  const distance = road.half - Math.abs(out);
  // There's none towards the freeway until it's clear of that.
  const isOpen = out < 0 && (along < road.clear || along > road.clearUntil);
  if (distance >= reach || isOpen) return null;
  if (y > road.heightAt(side) + PARAPET_HEIGHT) return null;
  const wall = road.place({ along, out: Math.sign(out) * road.half });
  const middle = road.place({ along, out: 0 });
  return {
    x: wall.x,
    z: wall.z,
    outX: (middle.x - wall.x) / road.half,
    outZ: (middle.z - wall.z) / road.half,
    distance,
  };
}

/** The nearest point of the parapet, if something within reach can hit it. */
export function nearestParapet(x: number, y: number, z: number, reach: number) {
  const at = LINE.beside(x, z);
  const { progress, aside } = at;
  const distance = halfRoadAt(progress) - Math.abs(aside);
  if (distance >= reach) return null;
  if (distance < -PAST) return nearestOnSide(x, y, z, reach, at);
  const side = aside < 0 ? "left" : "right";
  if (!parapetsAt(progress)[side]) return null;
  if (y > heightAt(progress).y + parapetHeight(progress, side)) return null;
  const right = rightOf(LINE.at(progress).heading);
  const way = aside < 0 ? -1 : 1;
  return {
    x: x + right.x * way * distance,
    z: z + right.z * way * distance,
    outX: -right.x * way,
    outZ: -right.z * way,
    distance,
  };
}

/** The parapets as straight lines, for shots. Out is to the right of each. */
export const PARAPET_LINES = (() => {
  const count = Math.round(LINE.length / 4);
  const gap = LINE.length / count;
  return Array.from({ length: count }, (_, i) => {
    const has = parapetsAt((i + 0.5) * gap);
    return ([["left", -1], ["right", 1]] as const)
      .filter(([side]) => has[side])
      .map(([side, way]) => {
        const [a, b] = [i, i + 1].map((n) => {
          const progress = n * gap;
          const aside = way * halfRoadAt(progress);
          return freewayPlace({ progress, aside });
        });
        const [from, to] = way > 0 ? [a, b] : [b, a];
        const top = Math.max(a.y, b.y) + parapetHeight((i + 0.5) * gap, side);
        return { x1: from.x, z1: from.z, x2: to.x, z2: to.z, top };
      });
  }).flat();
})();

/** Rows of pickups across the road: how far round the lap each one is. */
const ROWS = [
  ...[140, 300, 552, 722, 1010, 1260, 1440],
  ...[1535, 1635, 1728, 1848, 2025, 2125, 2250, 2380],
];
/** Parts of the way to the edge. */
const ACROSS = [-0.75, -0.25, 0.25, 0.75];
/** A few more for those who take a risk. */
const BONUSES: readonly Beside[] = [
  // On the strip past the hole.
  { progress: 480, aside: 5.3 },
  // Where the other road will join.
  { progress: 782, aside: 10 },
  { progress: 796, aside: 10 },
];
/** How high above the road: for those who jump over the gaps. */
const HIGH = 1.4;
export const FREEWAY_PICKUPS = [
  ...ROWS.flatMap((progress) =>
    ACROSS.map((part) => ({ progress, aside: part * halfRoadAt(progress) }))
  ),
  ...BONUSES,
].map((at) => ({ ...freewayPlace(at), isHigh: false })).concat(
  GAPS.map(({ at, length }) => {
    const { x, y, z } = freewayPlace({ progress: at + length / 2, aside: 0 });
    return { x, y: y + HIGH, z, isHigh: true };
  }),
);

/** From one start line to the next, about. */
const START_GAP = 20;
/** Keep this much clear of pickups, behind the line for the grid, and ahead. */
const GRID_LENGTH = 32;
const GRID_AHEAD = 8;
/** With a gap ahead, they also need this much to get up to speed. */
const RUN_UP = 90;
/** And there has to be this much road on both sides. */
const GRID_ROOM = 5;
function hasRoom(start: number) {
  for (let on = -GRID_LENGTH; on <= RUN_UP; on += 2) {
    if (gapAt(start + on)) return false;
    if (on > GRID_AHEAD) continue;
    const { left, right } = clearAt(start + on);
    if (Math.min(left, right) < GRID_ROOM) return false;
  }
  const clear = (row: number) => {
    const off = offFrom(row, start);
    return off > GRID_LENGTH || off < -GRID_AHEAD;
  };
  return ROWS.every(clear);
}
export const FREEWAY_STARTS: readonly number[] = Array.from(
  { length: Math.floor(LINE.length / START_GAP) },
  (_, i) => (60 + i * START_GAP) % LINE.length,
).filter(hasRoom);
