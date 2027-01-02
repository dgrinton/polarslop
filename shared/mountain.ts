/**
 * The mountain pass: a road that climbs round the outside of a mountain, over
 * the icy top, and back down by a hairpin. On the left there's always rock, and
 * on the right a drop. How wide it is changes all the way along.
 */
import type { Surface, Vec } from "./body.ts";
import { type Beside, type Corner, createGuide, rightOf } from "./guide.ts";

/** It's level all the way round the hairpin. */
const HAIRPIN_Y = 21;
/** Going round to the left, with the mountain in the middle. */
const CORNERS: readonly Corner[] = [
  { x: -110, z: 90, y: 0, radius: 50 },
  { x: -150, z: 190, y: 5, radius: 60 },
  { x: -20, z: 290, y: 15, radius: 40 },
  { x: 40, z: 210, y: 22, radius: 35 },
  { x: 130, z: 250, y: 30, radius: 35 },
  { x: 170, z: 60, y: 37, radius: 60 },
  { x: 90, z: -30, y: 30, radius: 40 },
  // The hairpin: out to the edge of the mountain and back, like on the wharf.
  { x: 235, z: -92, y: HAIRPIN_Y, radius: 12.5 },
  { x: 230.7, z: -112.1, y: HAIRPIN_Y, radius: 12.5 },
  { x: 135, z: -112.1, y: 16, radius: 50 },
  { x: -40, z: -210, y: 4, radius: 40 },
  { x: -110, z: -150, y: 0, radius: 40 },
];
export const PASS = createGuide(CORNERS);

/** Usually this far from the middle of the road to the rock, and to the drop. */
const TO_ROCK = 7.5;
const TO_DROP = 8.5;
/** Past this, either way, there's snow on it. */
const CLEARED = 6.5;
/** Where it's narrow, this much along each side is still snow. */
const SNOWY_EDGE = 0.8;
/** On the way up, the road is icy from this high... */
export const ICY_FROM = 31.5;
/** ...over the top, which is here along the lap... */
export const TOP = 820;
/** ...and down to here, halfway round the last bend before the town. */
export const ICY_UNTIL = 917;
/** Cars can hang over the edge by this much before they fall. */
const LEEWAY = 0.6;

/** A place where the road is wider, or narrower. */
export interface Stretch {
  /** Its middle, in metres along the lap, and how long it is. */
  at: number;
  length: number;
  /** How far before and after that it takes to change. */
  ramp: number;
  /** How much further it is to the rock, and to the drop. */
  left?: number;
  right?: number;
  /** Cleared of snow all the way across. */
  isCleared?: boolean;
}
/** The middle of the hairpin. */
const HAIRPIN = 1068;
/** From the middle of one wing of the lodge to the next, along the guide line. */
const WING_GAP = 4;
/** Run-off where cars slide wide, but not in every bend. */
const WIDER: readonly Stretch[] = [
  { at: 110, length: 26, ramp: 16, left: 5.5, isCleared: true },
  { at: 330, length: 40, ramp: 30, right: 7 },
  { at: 560, length: 30, ramp: 20, left: 4.5 },
  { at: 652, length: 24, ramp: 24, right: 3.5 },
  // The lookout, at the very top.
  { at: 826, length: 44, ramp: 24, right: 9, isCleared: true },
  // A shoulder on the outside of the last bend before the hairpin.
  { at: 928, length: 60, ramp: 26, left: 6.5 },
  // In front of the lodge, under snow.
  { at: HAIRPIN, length: 50, ramp: 16, right: 9 },
  { at: 1366, length: 30, ramp: 22, right: 4.5 },
];
/**
 * A snow plough is parked along the edge, facing those who come up the road. This
 * is the middle of it, in metres along the lap and to the right.
 */
export const PLOUGH = { at: 388, aside: 6 };
/** Its blade is a V, this far ahead of that at the tip and at both ends. */
export const BLADE = { tip: 6.5, left: 1.8, right: 3.6, half: 2.6, height: 3 };
/** And the truck behind it: half as wide as this, and how far back it goes. */
export const TRUCK = { half: 1.5, back: 5.5 };
/** Those who know where they're going keep to the left of it. */
const CLEAR_OF_PLOUGH: Stretch = {
  ...{ at: PLOUGH.at - 2, length: 16, ramp: 16 },
  right: -5,
};
/** Only one lane is open, with barriers along the side of it. */
export const ROADWORKS: Stretch = {
  ...{ at: 1290, length: 34, ramp: 16 },
  ...{ left: -4.2, right: -4.9 },
};
const STRETCHES = [...WIDER, ROADWORKS];
const NEARBY = nearby(STRETCHES);

/** For each metre of the lap, those that reach it. */
function nearby<T extends Stretch>(stretches: readonly T[]) {
  return Array.from(
    { length: Math.ceil(PASS.length) },
    (_, metre) =>
      stretches.filter(({ at, length, ramp }) => {
        const off = Math.abs(metre + 0.5 - at);
        return Math.min(off, PASS.length - off) < length / 2 + ramp + 1;
      }),
  );
}
const metreOf = (progress: number) =>
  Math.floor(progress - PASS.length * Math.floor(progress / PASS.length));

/** How much of a stretch there is somewhere, 0 to 1, and its change per metre. */
export function partOf({ at, length, ramp }: Stretch, progress: number) {
  const lap = PASS.length;
  const off = progress - at - lap * Math.round((progress - at) / lap);
  const t = (length / 2 + ramp - Math.abs(off)) / ramp;
  if (t <= 0) return { part: 0, change: 0 };
  if (t >= 1) return { part: 1, change: 0 };
  return {
    part: t * t * (3 - 2 * t),
    change: -Math.sign(off) * 6 * t * (1 - t) / ramp,
  };
}

/** A bend where the road leans. */
interface Banked extends Stretch {
  /** How steep it is from side to side. Above 0, the left is higher. */
  camber: number;
}
/** That many degrees, for a bend to the right, or to the left. */
const toRight = (degrees: number) => Math.tan(degrees * Math.PI / 180);
const toLeft = (degrees: number) => -toRight(degrees);
/** The sharper bends, but not in the town, where it has to be level. */
export const BANKED: readonly Banked[] = [
  // Level again before the snow plough, or cars slide into it.
  { at: 308, length: 56, ramp: 24, camber: toLeft(4) },
  { at: 471, length: 58, ramp: 24, camber: toLeft(5) },
  { at: 558, length: 42, ramp: 24, camber: toRight(6.5) },
  { at: 641, length: 56, ramp: 24, camber: toLeft(6.5) },
  // The last one before the hairpin, where the ice ends.
  { at: 920, length: 66, ramp: 30, camber: toRight(6.5) },
  { at: 1366, length: 44, ramp: 20, camber: toLeft(5) },
];
const BANKED_NEARBY = nearby(BANKED);

/** So that the edges are never quite straight: how far, and how often a lap. */
const wander = (far: number, times: number) => ({
  far,
  turn: 2 * Math.PI * times / PASS.length,
});
const WANDER_LEFT = wander(0.5, 11);
const WANDER_RIGHT = wander(0.7, 17);

const edgeAt = (
  to: number,
  { far, turn }: typeof WANDER_LEFT,
  progress: number,
) => ({
  to: to + far * Math.sin(progress * turn),
  change: far * turn * Math.cos(progress * turn),
  /** Snow lies further out than this. */
  cleared: CLEARED,
});
type Edge = Readonly<ReturnType<typeof edgeAt>>;
interface Edges {
  left: Edge;
  right: Edge;
}

/**
 * How far it is from the middle of the road to the rock on the left, and to the
 * drop on the right, and how much that changes per metre.
 */
export function edgesAt(progress: number): Edges {
  // Cars ask for the same place several times in a row.
  if (progress !== edged.progress) {
    edged = { progress, edges: findEdges(progress) };
  }
  return edged.edges;
}
let edged = { progress: 0, edges: findEdges(0) };

function findEdges(progress: number): Edges {
  const left = edgeAt(TO_ROCK, WANDER_LEFT, progress);
  const right = edgeAt(TO_DROP, WANDER_RIGHT, progress);
  for (const s of NEARBY[metreOf(progress)] ?? []) {
    const { part, change } = partOf(s, progress);
    if (part === 0) continue;
    for (
      const [edge, more = 0] of [[left, s.left], [right, s.right]] as const
    ) {
      edge.to += more * part;
      edge.change += more * change;
      if (s.isCleared) edge.cleared += more * part;
    }
  }
  left.cleared = Math.min(left.cleared, left.to - SNOWY_EDGE);
  right.cleared = Math.min(right.cleared, right.to - SNOWY_EDGE);
  return { left, right };
}

/**
 * How high the road is somewhere across it, or at its nearest edge, and how
 * steep that is along it and to the right.
 */
function roadAt({ progress, aside }: Beside) {
  const { y, slope } = PASS.heightAt(progress);
  const banked = BANKED_NEARBY[metreOf(progress)] ?? [];
  if (banked.length === 0) return { y, along: slope, across: 0 };
  // From one bend to the next, it goes from one way to the other.
  let camber = 0, twist = 0;
  for (const bend of banked) {
    const { part, change } = partOf(bend, progress);
    camber += bend.camber * part;
    twist += bend.camber * change;
  }
  const { left, right } = edgesAt(progress);
  const on = Math.max(-left.to, Math.min(right.to, aside));
  // Beyond its edges, it goes up and down with those.
  const edge = aside < on ? -left.change : aside > on ? right.change : 0;
  return {
    y: y - camber * on,
    along: slope - twist * on - camber * edge,
    across: aside === on ? -camber : 0,
  };
}
export const passHeightAt = (at: Beside) => roadAt(at).y;

/** Somewhere beside the middle of the road, as high as that is there. */
export function passPlace(at: Beside) {
  const { x, z, heading } = PASS.at(at.progress);
  const right = rightOf(heading);
  return {
    x: x + right.x * at.aside,
    y: passHeightAt(at),
    z: z + right.z * at.aside,
  };
}

/** A building at the edge of the drop, which stops cars. */
export interface Building {
  /** Its middle, in metres along the lap, and how long it is. */
  progress: number;
  length: number;
  /** Up to the roof. Higher than that, cars can fly over. */
  height: number;
}
/** A ski lodge stands round the far side of the hairpin, in straight wings. */
export const LODGE = [3.2, 3.6, 6.4, 3.6, 3.2].map((height, i): Building => ({
  progress: HAIRPIN + (i - 2) * WING_GAP,
  length: WING_GAP,
  height,
}));
/**
 * Houses of the ski town on either side of it, with the drop in between. Two of
 * the lifts go through the widest gaps: see client/ski_lifts.ts.
 */
export const TOWN_HOUSES: readonly Building[] = [
  { progress: 993, length: 11, height: 5.9 },
  { progress: 1013, length: 10, height: 8.6 },
  { progress: 1122, length: 11, height: 8.6 },
  { progress: 1136, length: 10, height: 5.9 },
  { progress: 1163, length: 11, height: 8.6 },
  { progress: 1194, length: 10, height: 5.9 },
  { progress: 1209, length: 11, height: 5.9 },
  { progress: 1234, length: 11, height: 8.6 },
];
/**
 * Granite boulders as big as houses, right at the edge of the drop, on the other
 * side of the mountain. They stop cars from every side.
 */
export const BOULDERS_RIGHT: readonly Building[] = [
  { progress: 150, length: 10, height: 5 },
  { progress: 262, length: 9, height: 5 },
  { progress: 505, length: 11, height: 5 },
  { progress: 664, length: 10, height: 5 },
];
const BUILDINGS = [...LODGE, ...TOWN_HOUSES];
const buildingAt = (progress: number) =>
  BUILDINGS.find((b) => Math.abs(progress - b.progress) <= b.length / 2 + 1e-9);
const topOf = ({ progress, height }: Building) =>
  PASS.heightAt(progress).y + height;
/** The sides of them that face the road, as straight lines. */
export const BUILDING_SIDES = BUILDINGS.map((wing) => {
  const [a, b] = [-1, 1].map((way) => {
    const progress = wing.progress + way * wing.length / 2;
    const { x, z, heading } = PASS.at(progress);
    const right = rightOf(heading);
    const { to } = edgesAt(progress).right;
    return { x: x + right.x * to, z: z + right.z * to };
  });
  return { x1: a.x, z1: a.z, x2: b.x, z2: b.z, top: topOf(wing) };
});

/**
 * How much road there is to both sides of the middle, for driving on: up to the
 * edges, or to what's parked there.
 */
export function roomAt(progress: number) {
  const { left, right } = edgesAt(progress);
  const { part } = partOf(CLEAR_OF_PLOUGH, progress);
  return { left: left.to, right: right.to + CLEAR_OF_PLOUGH.right! * part };
}

/** What something solid looks like from above, clockwise round its middle. */
type Shape = readonly (readonly [right: number, ahead: number])[];
type Flat = { x: number; z: number };

/** The sides of that, as straight lines, when it stands somewhere. */
function sidesOf(
  shape: Shape,
  { x, z, right, ahead }: Flat & { right: Flat; ahead: Flat },
  top: number,
) {
  return shape.map((from, i) => {
    const [a, b] = [from, shape[(i + 1) % shape.length]].map(([r, f]) => ({
      x: x + right.x * r + ahead.x * f,
      z: z + right.z * r + ahead.z * f,
    }));
    const long = Math.hypot(b.x - a.x, b.z - a.z);
    return {
      ...{ x1: a.x, z1: a.z, x2: b.x, z2: b.z, top },
      /** Straight out of it. */
      out: { x: -(b.z - a.z) / long, z: (b.x - a.x) / long },
    };
  });
}
type Side = ReturnType<typeof sidesOf>[number];

/** The nearest place on those sides, if that's within reach, or it's inside. */
function nearestSide(
  sides: readonly Side[],
  x: number,
  z: number,
  reach: number,
) {
  let nearest = { x, z, distance: Infinity, side: sides[0] };
  let deepest = -Infinity;
  let inside = sides[0];
  for (const side of sides) {
    const { x1, z1, x2, z2, out } = side;
    const over = (x - x1) * out.x + (z - z1) * out.z;
    if (over > deepest) [deepest, inside] = [over, side];
    const [ex, ez] = [x2 - x1, z2 - z1];
    const t = ((x - x1) * ex + (z - z1) * ez) / (ex * ex + ez * ez);
    const on = Math.max(0, Math.min(1, t));
    const at = { x: x1 + ex * on, z: z1 + ez * on };
    const distance = Math.hypot(x - at.x, z - at.z);
    if (distance < nearest.distance) nearest = { ...at, distance, side };
  }
  const { distance } = nearest;
  if (deepest <= 0) {
    const { out } = inside;
    return { ...nearest, side: inside, out, distance: deepest };
  }
  if (distance >= reach) return null;
  const out = { x: (x - nearest.x) / distance, z: (z - nearest.z) / distance };
  return { ...nearest, out };
}

/**
 * The front of something straight at the side of the road, clear of its edge. The
 * road bends, and its edge isn't straight either.
 */
export function frontOf(
  progress: number,
  wide: number,
  side: "left" | "right",
) {
  const way = side === "left" ? -1 : 1;
  const middle = PASS.at(progress);
  const right = rightOf(middle.heading);
  let most = 0;
  for (let on = -wide / 2; on <= wide / 2; on += 0.5) {
    const at = PASS.at(progress + on);
    const there = rightOf(at.heading);
    const edge = way * edgesAt(progress + on)[side].to;
    const x = at.x + there.x * edge - middle.x;
    const z = at.z + there.z * edge - middle.z;
    most = Math.max(most, way * (x * right.x + z * right.z));
  }
  const aside = way * (most + 0.15);
  return {
    x: middle.x + right.x * aside,
    y: middle.y,
    z: middle.z + right.z * aside,
    heading: middle.heading,
  };
}

/** How far back the boulders go, and how deep down the slope they're solid. */
const BOULDER_DEEP = 7.6;
const BOULDER_FOOT = 6.5;
/** Flat towards the road, and round at the back, where they're widest. */
const boulderShape = (length: number): Shape => {
  const half = length / 2;
  return [
    ...[[0, -half], [3, -1.17 * half], [6, -0.8 * half]] as const,
    ...[[BOULDER_DEEP, -0.3 * half], [BOULDER_DEEP, 0.3 * half]] as const,
    ...[[6, 0.8 * half], [3, 1.17 * half], [0, half]] as const,
  ];
};
const BOULDERS = BOULDERS_RIGHT.map(({ progress, length, height }) => {
  const { x, y, z, heading } = frontOf(progress, length, "right");
  const ahead = { x: Math.sin(heading), z: Math.cos(heading) };
  const place = { x, z, right: rightOf(heading), ahead };
  return {
    ...{ x, z, reach: length + BOULDER_DEEP, foot: y - BOULDER_FOOT },
    sides: sidesOf(boulderShape(length), place, y + height),
  };
});

/**
 * The clock tower is inside the last bend before the hairpin: how far past the
 * edge, and how far below the road its floor is.
 */
const CLOCK = { progress: 922, out: 12, down: 5.3 };
/** It faces those who come from here. */
const CLOCK_SEEN = 866;
/** Where its middle is. Its front is on the left of its heading. */
export const CLOCK_TOWER = (() => {
  const { x, y, z, heading } = PASS.at(CLOCK.progress);
  const right = rightOf(heading);
  const aside = edgesAt(CLOCK.progress).right.to + CLOCK.out;
  const at = { x: x + right.x * aside, z: z + right.z * aside };
  const from = PASS.at(CLOCK_SEEN);
  const facing = Math.atan2(at.z - from.z, from.x - at.x);
  return { ...at, y: y - CLOCK.down, heading: facing };
})();
/** The tower, and the hall behind it. Heights are above and below the floor. */
const CLOCK_PARTS = [
  { front: -2.5, back: 2.5, half: 2.5, top: 17, foot: 11 },
  { front: 2, back: 14.1, half: 3.6, top: 8, foot: 11 },
].map(({ front, back, half, top, foot }) => {
  const { x, y, z, heading } = CLOCK_TOWER;
  const ahead = { x: Math.sin(heading), z: Math.cos(heading) };
  const shape = [[front, -half], [back, -half], [back, half], [front, half]];
  return {
    ...{ x, z, reach: back + half, foot: y - foot },
    sides: sidesOf(
      shape as unknown as Shape,
      { x, z, right: rightOf(heading), ahead },
      y + top,
    ),
  };
});

/** What's solid all the way round, on the side of the drop. */
const BY_DROP = [...BOULDERS, ...CLOCK_PARTS];
/** The sides of those, which stop shots too. */
export const BOULDER_SIDES = BY_DROP.flatMap(({ sides }) => sides);

/** The nearest point of one of those, if that's within reach. */
export function nearestBoulder(x: number, y: number, z: number, reach: number) {
  for (const { x: bx, z: bz, reach: far, foot, sides } of BY_DROP) {
    if (Math.hypot(x - bx, z - bz) > far + reach) continue;
    if (y >= sides[0].top || y < foot) continue;
    const found = nearestSide(sides, x, z, reach);
    if (!found) continue;
    return {
      ...{ x: found.x, z: found.z, distance: found.distance },
      ...{ outX: found.out.x, outZ: found.out.z, blade: undefined },
    };
  }
  return null;
}

/** What the plough looks like from above, from the tip of the blade clockwise. */
const PLOUGH_SHAPE: Shape = [
  [0, -BLADE.tip],
  [BLADE.half, -BLADE.right],
  [TRUCK.half, TRUCK.back],
  [-TRUCK.half, TRUCK.back],
  [-BLADE.half, -BLADE.left],
];
const PLOUGH_PLACE = (() => {
  const { heading } = PASS.at(PLOUGH.at);
  return {
    ...passPlace({ progress: PLOUGH.at, aside: PLOUGH.aside }),
    right: rightOf(heading),
    ahead: { x: Math.sin(heading), z: Math.cos(heading) },
  };
})();
/** The sides of it, which stop shots, as straight lines. */
export const PLOUGH_SIDES = sidesOf(
  PLOUGH_SHAPE,
  PLOUGH_PLACE,
  PLOUGH_PLACE.y + BLADE.height,
);
/** Straight out of the side of the blade by the drop, and along it, outwards. */
const [SCOOP] = PLOUGH_SIDES;
const BLADE_LEFT = PLOUGH_SIDES[PLOUGH_SIDES.length - 1];

/** The nearest point of the plough, if that's within reach. */
function nearestPlough(x: number, y: number, z: number, reach: number) {
  const { x: px, z: pz, right, ahead } = PLOUGH_PLACE;
  const [dx, dz] = [x - px, z - pz];
  if (Math.hypot(dx, dz) > BLADE.tip + BLADE.half + reach) return null;
  if (y >= SCOOP.top) return null;
  const aside = dx * right.x + dz * right.z;
  const nearest = nearestSide(PLOUGH_SIDES, x, z, reach);
  if (!nearest) return null;
  let { side } = nearest;
  // The tip is part of both halves of the blade.
  if (dx * ahead.x + dz * ahead.z < -BLADE.right) {
    side = aside > 0 ? SCOOP : BLADE_LEFT;
  }
  const isBlade = side === SCOOP || side === BLADE_LEFT;
  const out = isBlade ? side.out : nearest.out;
  return {
    ...{ x: nearest.x, z: nearest.z, distance: nearest.distance },
    ...{ outX: out.x, outZ: out.z },
    /** What happens to cars that run into it. */
    blade: side === SCOOP
      ? "scoop" as const
      : side === BLADE_LEFT
      ? "slide" as const
      : undefined,
  };
}

/** The rock face, from its foot up: how far back, and how high. */
export const FACE: readonly [back: number, up: number][] = [
  [0, -0.3],
  [0.3, 1.2],
  [0.9, 2.5],
  [1.2, 3.9],
  [2.3, 5],
];
/** How far its corners are out of line. Never towards the road. */
export const JAGGED = { back: 0.9, up: 0.45, along: 0.7 };
/** What cars ride up: the same, but smooth. */
const SMOOTH = FACE.map(([back, up], i): [back: number, up: number] =>
  i === 0 ? [0, 0] : [back + JAGGED.back / 2, up]
);
/** At the top of it there's a wall that goes straight up, this far back. */
export const FACE_DEPTH = SMOOTH[SMOOTH.length - 1][0];
/** Where houses and walls of the town take the place of the rock. */
export const TOWN: readonly Stretch[] = [
  { at: 1011, length: 42, ramp: 4 },
  { at: 1181, length: 138, ramp: 4 },
];
/** And where there's a boulder in it, which is just as steep. */
export const BOULDERS_LEFT: readonly Stretch[] = [
  { at: 34, length: 12, ramp: 3 },
  { at: 200, length: 14, ramp: 3 },
  { at: 448, length: 13, ramp: 3 },
  { at: 612, length: 13, ramp: 3 },
  { at: 1456, length: 11, ramp: 3 },
];
/** Those and the barriers at the roadworks are upright. This much, and it is too. */
const UPRIGHT = 0.2;
/** How far that wall is behind the edge of the road. */
const wallBehind = (progress: number) =>
  FACE_DEPTH *
  Math.max(
    0,
    1 - Math.max(
          ...[ROADWORKS, ...TOWN, ...BOULDERS_LEFT].map((s) =>
            partOf(s, progress).part
          ),
        ) / UPRIGHT,
  );

/** The side of the rock that cars can ride up, if that's there. */
export function rockFace(x: number, z: number): Surface | null {
  const { progress, aside } = PASS.beside(x, z);
  const { left } = edgesAt(progress);
  const back = -aside - left.to;
  if (back <= 0 || wallBehind(progress) === 0) return null;
  const next = SMOOTH.findIndex(([to]) => to > back);
  const i = next < 0 ? SMOOTH.length - 1 : next;
  const [[from, low], [to, high]] = [SMOOTH[i - 1], SMOOTH[i]];
  const rise = (high - low) / (to - from);
  const { y, along } = roadAt({ progress, aside });
  const { heading } = PASS.at(progress);
  return {
    y: y + low + (back - from) * rise,
    normal: upFrom(heading, along - rise * left.change, -rise),
    material: "rock",
    lip: LAND_LIP,
  };
}

/** Whether something is on the rock that cars can ride up, or this near it. */
export function isByRock(x: number, z: number, margin: number) {
  const { progress, aside } = PASS.beside(x, z);
  return -aside > edgesAt(progress).left.to - margin &&
    wallBehind(progress) > 0;
}

/** About where shots hit the rock, as straight lines. Nothing gets over it. */
export const ROCKS = (() => {
  const count = Math.ceil(PASS.length / 3);
  const points = Array.from({ length: count }, (_, i) => {
    const progress = i * PASS.length / count;
    const { x, z, heading } = PASS.at(progress);
    const right = rightOf(heading);
    const to = edgesAt(progress).left.to + Math.min(0.5, wallBehind(progress));
    return { x: x - right.x * to, z: z - right.z * to };
  });
  return points.map((a, i) => {
    const b = points[(i + 1) % count];
    return { x1: a.x, z1: a.z, x2: b.x, z2: b.z };
  });
})();

const isIcy = (progress: number, y: number) =>
  progress < TOP ? y > ICY_FROM : progress < ICY_UNTIL;

const materialAt = (
  { progress, aside }: Beside,
  y: number,
  { left, right }: Edges,
) =>
  aside > right.cleared || aside < -left.cleared
    ? "snow"
    : isIcy(progress, y)
    ? "ice"
    : "asphalt";

/** The nearest place on the road, what it's made of, and how far that is. */
export function nearestOnPass(x: number, z: number) {
  const { progress, aside } = PASS.beside(x, z);
  const edges = edgesAt(progress);
  const on = Math.max(-edges.left.to, Math.min(edges.right.to, aside));
  const { y, ...at } = PASS.at(progress);
  const right = rightOf(at.heading);
  const distance = Math.abs(aside - on);
  return {
    x: distance === 0 ? x : at.x + right.x * on,
    z: distance === 0 ? z : at.z + right.z * on,
    distance,
    material: materialAt({ progress, aside: on }, y, edges),
  } as const;
}

/** Whether a car can be there without falling. */
export function isOnPass(x: number, z: number) {
  const { progress, aside } = PASS.beside(x, z);
  const { left, right } = edgesAt(progress);
  return aside <= right.to + LEEWAY && aside >= -left.to - LEEWAY;
}

/** How high the road is at the nearest place on it. */
export const passHeight = (x: number, z: number) =>
  passHeightAt(PASS.beside(x, z));

/** Straight up from something that climbs this much, along and to the right. */
export function upFrom(heading: number, along: number, aside: number): Vec {
  const right = rightOf(heading);
  const length = Math.hypot(along, 1, aside);
  return [
    -(Math.sin(heading) * along + right.x * aside) / length,
    1 / length,
    -(Math.cos(heading) * along + right.z * aside) / length,
  ];
}

/** The way out over an edge, which isn't always straight along the road. */
function wayOut(heading: number, side: 1 | -1, change: number) {
  const right = rightOf(heading);
  const length = Math.hypot(1, change);
  return {
    x: (right.x * side - Math.sin(heading) * change) / length,
    z: (right.z * side - Math.cos(heading) * change) / length,
    /** Going straight that way is this much shorter than going aside. */
    shorter: 1 / length,
  };
}

/** The road, or null over the drop and inside the rock. */
export function passSurface(x: number, z: number): Surface | null {
  const { progress, aside } = PASS.beside(x, z);
  const edges = edgesAt(progress);
  if (aside > edges.right.to || aside < -edges.left.to - LEEWAY) {
    return null;
  }
  const { y, along, across } = roadAt({ progress, aside });
  const { heading } = PASS.at(progress);
  return {
    y,
    normal: upFrom(heading, along, across),
    // Where the ice starts goes by the middle of the road.
    material: materialAt(
      { progress, aside },
      PASS.heightAt(progress).y,
      edges,
    ),
  };
}

/**
 * The nearest point of the wall above the rock, of a building, of a boulder, or
 * of the snow plough, within reach.
 */
export function nearestRock(x: number, y: number, z: number, reach: number) {
  const thing = nearestPlough(x, y, z, reach) ??
    nearestBoulder(x, y, z, reach);
  if (thing) return thing;
  const { progress, aside } = PASS.beside(x, z);
  const { left, right } = edgesAt(progress);
  const { heading } = PASS.at(progress);
  const building = aside > 0 ? buildingAt(progress) : undefined;
  let out = wayOut(heading, -1, left.change);
  let distance = (aside + left.to + wallBehind(progress)) * out.shorter;
  if (building) {
    // Cars that got over it aren't pulled back.
    if (y >= topOf(building) || aside > right.to + LEEWAY) return null;
    out = wayOut(heading, 1, right.change);
    distance = (right.to - aside) * out.shorter;
  }
  if (distance >= reach) return null;
  return {
    x: x + out.x * distance,
    z: z + out.z * distance,
    /** Which way is out of it, and how far something is from it. */
    outX: -out.x,
    outZ: -out.z,
    distance,
    blade: undefined,
  };
}

// The mountain itself. Near the road it follows that, and further off it's
// somewhere in between all of the road around it.

/** Past the edge of the road: how far, and how far down that is. */
const DROP: readonly [out: number, down: number][] = [
  [0, 0],
  [5, 6.5],
  [14, 16],
];
const DROP_SLOPE = 0.9;
/**
 * The town stands on a shelf. Past this it's nearly level for a while, so that
 * its houses have something to stand on. It's low enough that cars are out.
 */
const SHELF = { from: 7, to: 32, slope: 0.1 };
/** It's there along this much of the lap. */
const ON_SHELF = { from: 880, to: 1262 };
/** The water of the lake that the mountain stands in. */
export const LAKE = -60;
/** Nothing is lower than this: the bottom of it. */
export const VALLEY = LAKE - 8;
/** Above the rock: how much higher it starts, how steep it is, and how high. */
const RISE = { from: 5.5, slope: 0.5, most: 45 };
/** It follows the road up to this far from the middle, and not at all by here. */
const NEAR = 15;
export const FAR = 30;
/** Above the rock it stops much sooner, as there may be road on both sides. */
const RISE_FAR = 4;
/** Where it starts to, this far past the edge of the drop, if that's further. */
const BEYOND = 6;
/** From one of the places on the road that it's between to the next. */
const POST_GAP = 4;
const posts = Array.from(
  { length: Math.floor(PASS.length / POST_GAP) },
  (_, i) => {
    const progress = i * POST_GAP;
    const isShelf = progress >= ON_SHELF.from && progress <= ON_SHELF.to;
    return { ...PASS.at(progress), isShelf };
  },
);

/** How far down it is, this far past the edge, and how steep. */
function dropAt(out: number) {
  for (let i = 1; i < DROP.length; i++) {
    const [to, down] = DROP[i];
    if (out >= to) continue;
    const [from, before] = DROP[i - 1];
    const slope = (down - before) / (to - from);
    return { down: before + (out - from) * slope, slope };
  }
  const [to, down] = DROP[DROP.length - 1];
  return { down: down + (out - to) * DROP_SLOPE, slope: DROP_SLOPE };
}

/** How much of that is left on the shelf. */
function shelfAt(out: number) {
  const { from, to, slope } = SHELF;
  if (out <= from) return dropAt(out).down;
  return dropAt(from).down + (Math.min(out, to) - from) * slope +
    Math.max(0, out - to) * DROP_SLOPE;
}

/** How high the mountain is, to either side of the road. */
export function landHeight(x: number, z: number) {
  const { progress, aside } = PASS.beside(x, z);
  const { left, right } = edgesAt(progress);
  let y = passHeightAt({ progress, aside });
  /** How much of the road around it has the shelf beside it. */
  let shelf = 0;
  const t = Math.min(
    1,
    Math.max(
      0,
      aside < 0
        ? (-aside - left.to) / RISE_FAR
        : (aside - Math.max(NEAR, right.to + BEYOND)) / (FAR - NEAR),
    ),
  );
  const far = t * t * (3 - 2 * t);
  if (far > 0) {
    let sum = 0, total = 0, shelves = 0;
    for (const p of posts) {
      const weight = 1 / ((p.x - x) ** 2 + (p.z - z) ** 2 + 1) ** 3;
      sum += p.y * weight;
      total += weight;
      if (p.isShelf) shelves += weight;
    }
    y += (sum / total - y) * far;
    shelf = shelves / total;
  }
  // Far off, it makes no difference how wide the road is.
  const edge = (to: number, usual: number) => to + (usual - to) * far;
  if (aside < 0) {
    const out = Math.max(0, -aside - edge(left.to, TO_ROCK));
    return y + Math.min(RISE.most, RISE.from + out * RISE.slope);
  }
  const out = Math.max(0, aside - edge(right.to, TO_DROP));
  const { down } = dropAt(out);
  return Math.max(VALLEY, y - down + (down - shelfAt(out)) * shelf);
}

/** Its height is only worked out at the corners of squares this wide. */
const SQUARE = 3;
/** This many of them either way from the middle. */
const SQUARES = 256;
const corners = new Map<number, number>();
function cornerAt(i: number, j: number) {
  if (Math.max(Math.abs(i), Math.abs(j)) >= SQUARES) return VALLEY;
  const key = i * 2 * SQUARES + j;
  let y = corners.get(key);
  if (y === undefined) {
    y = landHeight(i * SQUARE, j * SQUARE);
    corners.set(key, y);
  }
  return y;
}

/** What cars tumble down, once they're over the edge. */
function slopeBelow(x: number, z: number): Surface {
  const { progress, aside } = PASS.beside(x, z);
  const material = "snow";
  const { right } = edgesAt(progress);
  if (aside < Math.max(NEAR, right.to + BEYOND)) {
    // Too steep for those squares.
    const { y, along } = roadAt({ progress, aside });
    const { heading } = PASS.at(progress);
    const fall = dropAt(Math.max(0, aside - right.to));
    const normal = upFrom(
      heading,
      along + fall.slope * right.change,
      -fall.slope,
    );
    return { y: y - fall.down, normal, material, lip: LAND_LIP };
  }
  const [i, j] = [Math.floor(x / SQUARE), Math.floor(z / SQUARE)];
  const [u, v] = [x / SQUARE - i, z / SQUARE - j];
  const [a, b, c, d] = [
    cornerAt(i, j),
    cornerAt(i + 1, j),
    cornerAt(i, j + 1),
    cornerAt(i + 1, j + 1),
  ];
  const overX = ((b - a) * (1 - v) + (d - c) * v) / SQUARE;
  const overZ = ((c - a) * (1 - u) + (d - b) * u) / SQUARE;
  const length = Math.hypot(overX, 1, overZ);
  return {
    y: (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v,
    normal: [-overX / length, 1 / length, -overZ / length],
    material,
    lip: LAND_LIP,
  };
}
/** Cars this far inside the mountain still come back out. */
const LAND_LIP = 3;

/** Past the edge of the road, the slope starts at once. This much counts as road. */
const SHOULDER = 4;
/** That part of it, for cars that haven't gone down it yet. */
export function shoulder(x: number, z: number) {
  const { progress, aside } = PASS.beside(x, z);
  const out = aside - edgesAt(progress).right.to;
  return out > 0 && out < SHOULDER ? slopeBelow(x, z) : null;
}

/** The way out from under the road, over its edge. */
function fromUnder(x: number, _y: number, z: number) {
  const { progress, aside } = PASS.beside(x, z);
  const { right } = edgesAt(progress);
  if (aside > right.to) return null;
  const out = wayOut(PASS.at(progress).heading, 1, right.change);
  return {
    depth: (right.to - aside) * out.shorter,
    normal: [out.x, 0, out.z] as Vec,
  };
}

/** For cars that have fallen: the slope, and no way back onto the road. */
export function belowPass(x: number, z: number): Surface {
  const { progress, aside } = PASS.beside(x, z);
  if (aside > edgesAt(progress).right.to) return slopeBelow(x, z);
  const road = passSurface(x, z);
  return road ? { ...road, lip: 0, edge: fromUnder } : slopeBelow(x, z);
}

/** Rows of pickups across the road: how far round the lap each one is. */
const ROWS = [187, 432, 588, 782, 1000, 1215, 1412];
const ACROSS = [-5.25, -1.75, 1.75, 5.25];
/** A few more for those who go out of their way, where the road is wide. */
const BONUSES: readonly Beside[] = [
  { progress: 110, aside: -10.5 },
  { progress: 330, aside: 12.5 },
  { progress: 818, aside: 14 },
  { progress: 834, aside: 14 },
  { progress: HAIRPIN - 24, aside: 14 },
  { progress: HAIRPIN + 24, aside: 14 },
];
export const PASS_PICKUPS = [
  ...ROWS.flatMap((progress) => ACROSS.map((aside) => ({ progress, aside }))),
  ...BONUSES,
].map((at) => ({ ...passPlace(at), isHigh: false }));

/** From one start line to the next, about. */
const START_GAP = 40;
/** Keep this much clear of pickups, behind the line for the grid, and ahead. */
const GRID_LENGTH = 32;
const GRID_AHEAD = 8;
/** And everywhere on it there has to be this much road on both sides. */
const GRID_ROOM = 6;
function hasRoom(start: number) {
  for (let p = start - GRID_LENGTH; p <= start + GRID_AHEAD; p += 2) {
    const { left, right } = roomAt(p);
    if (Math.min(left, right) < GRID_ROOM) return false;
  }
  // Nor in the hairpin.
  const [from, to] = [
    PASS.at(start - GRID_LENGTH),
    PASS.at(start + GRID_AHEAD),
  ];
  return Math.cos(from.heading - to.heading) > 0.5;
}
export const PASS_STARTS: readonly number[] = Array.from(
  { length: Math.floor(PASS.length / START_GAP) },
  // The first is on the level, at the foot of the climb.
  (_, i) => (60 + i * START_GAP) % PASS.length,
).filter((start) =>
  hasRoom(start) && ROWS.every((row) => {
    const behind = (start - row + PASS.length) % PASS.length;
    return behind > GRID_LENGTH && behind < PASS.length - GRID_AHEAD;
  })
);
