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
/** ...and down to here, just past the hairpin. */
export const ICY_UNTIL = 1125;
/** How far down the outer edge is solid. */
const EDGE_DEPTH = 1.5;
/** Cars can hang over the edge by this much before they fall. */
const LEEWAY = 0.6;

/** A place where the road is wider, or narrower. */
interface Stretch {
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
  /** What's added on the right is concrete, like in the yards of the wharf. */
  isYard?: boolean;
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
  {
    ...{ at: HAIRPIN, length: 50, ramp: 16, right: 9 },
    ...{ isCleared: true, isYard: true },
  },
  { at: 1366, length: 30, ramp: 22, right: 4.5 },
];
/** Half of the road has slid down the mountain. */
const LANDSLIP: Stretch = { at: 388, length: 24, ramp: 14, right: -5 };
/** Only one lane is open, with barriers along the side of it. */
export const ROADWORKS: Stretch = {
  ...{ at: 1290, length: 34, ramp: 16 },
  ...{ left: -4.2, right: -4.9 },
};
const STRETCHES = [...WIDER, LANDSLIP, ROADWORKS];
/** For each metre of the lap, those that reach it. */
const NEARBY = Array.from(
  { length: Math.ceil(PASS.length) },
  (_, metre) =>
    STRETCHES.filter(({ at, length, ramp }) => {
      const off = Math.abs(metre + 0.5 - at);
      return Math.min(off, PASS.length - off) < length / 2 + ramp + 1;
    }),
);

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
  /** Inside that, it's concrete further out than this. */
  paved: Infinity,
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
  const metre = Math.floor(
    progress - PASS.length * Math.floor(progress / PASS.length),
  );
  for (const s of NEARBY[metre] ?? []) {
    const { part, change } = partOf(s, progress);
    if (part === 0) continue;
    for (
      const [edge, more = 0] of [[left, s.left], [right, s.right]] as const
    ) {
      edge.to += more * part;
      edge.change += more * change;
      if (s.isCleared) edge.cleared += more * part;
      if (s.isYard && more > 0) edge.paved = TO_DROP - SNOWY_EDGE;
    }
  }
  left.cleared = Math.min(left.cleared, left.to - SNOWY_EDGE);
  right.cleared = Math.min(right.cleared, right.to - SNOWY_EDGE);
  return { left, right };
}

/** A ski lodge stands round the far side of the hairpin, in straight wings. */
export const LODGE = [3.2, 3.6, 6.4, 3.6, 3.2].map((height, i) => ({
  progress: HAIRPIN + (i - 2) * WING_GAP,
  /** Up to the roof. Higher than that, cars can fly over. */
  height,
}));
const wingAt = (progress: number) =>
  LODGE.find((w) => Math.abs(progress - w.progress) <= WING_GAP / 2 + 1e-9);
const topOf = ({ height }: { height: number }) => HAIRPIN_Y + height;
/** The sides of them that face the road, as straight lines. */
export const LODGE_SIDES = LODGE.map((wing) => {
  const [a, b] = [-1, 1].map((way) => {
    const progress = wing.progress + way * WING_GAP / 2;
    const { x, z, heading } = PASS.at(progress);
    const right = rightOf(heading);
    const { to } = edgesAt(progress).right;
    return { x: x + right.x * to, z: z + right.z * to };
  });
  return { x1: a.x, z1: a.z, x2: b.x, z2: b.z, top: topOf(wing) };
});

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
/** The barriers at the roadworks are upright. This much of those, and it is too. */
const UPRIGHT = 0.2;
/** How far that wall is behind the edge of the road. */
const wallBehind = (progress: number) =>
  FACE_DEPTH * Math.max(0, 1 - partOf(ROADWORKS, progress).part / UPRIGHT);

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
  const { y, slope, heading } = PASS.at(progress);
  return {
    y: y + low + (back - from) * rise,
    normal: upFrom(heading, slope - rise * left.change, -rise),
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
    : aside > right.paved
    ? "concrete"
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
  PASS.heightAt(PASS.beside(x, z).progress).y;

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
export function passSurface(
  x: number,
  z: number,
  edgeDepth = EDGE_DEPTH,
): Surface | null {
  const { progress, aside } = PASS.beside(x, z);
  const edges = edgesAt(progress);
  if (aside > edges.right.to + LEEWAY || aside < -edges.left.to - LEEWAY) {
    return null;
  }
  const { y, slope, heading } = PASS.at(progress);
  return {
    y,
    normal: upFrom(heading, slope, 0),
    material: materialAt({ progress, aside }, y, edges),
    edge(ex, ey, ez) {
      const at = PASS.beside(ex, ez);
      const { right } = edgesAt(at.progress);
      const top = PASS.at(at.progress);
      if (at.aside > right.to || ey < top.y - edgeDepth) return null;
      const out = wayOut(top.heading, 1, right.change);
      return {
        depth: (right.to - at.aside) * out.shorter,
        normal: [out.x, 0, out.z],
      };
    },
  };
}

/** The nearest point of the wall above the rock, or the lodge, within reach. */
export function nearestRock(x: number, y: number, z: number, reach: number) {
  const { progress, aside } = PASS.beside(x, z);
  const { left, right } = edgesAt(progress);
  const { heading } = PASS.at(progress);
  const wing = aside > 0 ? wingAt(progress) : undefined;
  let out = wayOut(heading, -1, left.change);
  let distance = (aside + left.to + wallBehind(progress)) * out.shorter;
  if (wing) {
    // Cars that got over it aren't pulled back.
    if (y >= topOf(wing) || aside > right.to + LEEWAY) return null;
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
  };
}

// The mountain itself. Near the road it follows that, and further off it's
// somewhere in between all of the road around it.

/** Past the edge of the drop: how far, and how far down that is. */
const DROP: readonly [out: number, down: number][] = [
  [0, 0],
  [0.5, 1.8],
  [5, 7.5],
  [14, 16.5],
];
const DROP_SLOPE = 0.9;
/** Nothing is lower than this. */
export const VALLEY = -45;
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
  (_, i) => PASS.at(i * POST_GAP),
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

/** How high the mountain is, to either side of the road. */
export function landHeight(x: number, z: number) {
  const { progress, aside } = PASS.beside(x, z);
  const { left, right } = edgesAt(progress);
  let { y } = PASS.heightAt(progress);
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
    let sum = 0, total = 0;
    for (const p of posts) {
      const weight = 1 / ((p.x - x) ** 2 + (p.z - z) ** 2 + 1) ** 3;
      sum += p.y * weight;
      total += weight;
    }
    y += (sum / total - y) * far;
  }
  // Far off, it makes no difference how wide the road is.
  const edge = (to: number, usual: number) => to + (usual - to) * far;
  if (aside < 0) {
    const out = Math.max(0, -aside - edge(left.to, TO_ROCK));
    return y + Math.min(RISE.most, RISE.from + out * RISE.slope);
  }
  const out = Math.max(0, aside - edge(right.to, TO_DROP));
  return Math.max(VALLEY, y - dropAt(out).down);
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
    const { y, slope, heading } = PASS.at(progress);
    const fall = dropAt(Math.max(0, aside - right.to));
    const normal = upFrom(
      heading,
      slope + fall.slope * right.change,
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

/** For cars that have fallen: the slope, or the side of the road above it. */
export function belowPass(x: number, z: number): Surface {
  const { progress, aside } = PASS.beside(x, z);
  if (aside > edgesAt(progress).right.to) return slopeBelow(x, z);
  const road = passSurface(x, z, Infinity);
  return road ? { ...road, lip: 0 } : slopeBelow(x, z);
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
].map(({ progress, aside }) => {
  const { x, y, z, heading } = PASS.at(progress);
  const right = rightOf(heading);
  return { x: x + right.x * aside, y, z: z + right.z * aside, isHigh: false };
});

/** From one start line to the next, about. */
const START_GAP = 40;
/** Keep this much clear of pickups, behind the line for the grid, and ahead. */
const GRID_LENGTH = 32;
const GRID_AHEAD = 8;
/** And everywhere on it there has to be this much road on both sides. */
const GRID_ROOM = 6;
function hasRoom(start: number) {
  for (let p = start - GRID_LENGTH; p <= start + GRID_AHEAD; p += 2) {
    const { left, right } = edgesAt(p);
    if (Math.min(left.to, right.to) < GRID_ROOM) return false;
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
