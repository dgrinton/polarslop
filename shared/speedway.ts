/**
 * The speedway: an oval with steep banks, for going round flat out. There's a
 * fence all along the outside, and grass in the middle, which is level. With ice
 * on it there's neither, and it stands in the open sea.
 */
import type { Surface, Vec } from "./body.ts";
import { type Beside, createGuide, rightOf } from "./guide.ts";
import type { MaterialName } from "./materials.ts";

/** Of the middle of the road, in the bends. */
export const RADIUS = 100;
const STRAIGHT = 160;
const FAR_END = STRAIGHT / 2 + RADIUS;
/** Going round to the left, as they do. */
const GUIDE = createGuide([
  { x: -RADIUS, z: FAR_END, radius: RADIUS },
  { x: RADIUS, z: FAR_END, radius: RADIUS },
  { x: RADIUS, z: -FAR_END, radius: RADIUS },
  { x: -RADIUS, z: -FAR_END, radius: RADIUS },
]);

/**
 * Where something is beside the line, and which way is forward there. This is
 * asked for every wheel, several times a tick, so it doesn't search the guide.
 * Exported for the tests.
 */
export function besideOval(x: number, z: number) {
  const half = GUIDE.length / 2;
  // Turning it half way round gives the same again, so that leaves one half.
  const isSecond = z > STRAIGHT / 2 ? false : z < -STRAIGHT / 2 || x > 0;
  const [way, from] = isSecond ? [-1, half] : [1, 0];
  const [dx, dz] = [x * way, z * way - STRAIGHT / 2];
  if (dz <= 0) {
    return {
      progress: from + dz + STRAIGHT,
      aside: -dx - RADIUS,
      sin: 0,
      cos: way,
      inBend: false,
    };
  }
  const away = Math.sqrt(dx * dx + dz * dz);
  const progress = from + STRAIGHT + RADIUS * Math.atan2(dz, -dx);
  return {
    progress: progress < GUIDE.length ? progress : 0,
    aside: away - RADIUS,
    sin: way * dz / away,
    cos: way * -dx / away,
    inBend: true,
  };
}
const FLAT: typeof GUIDE = { ...GUIDE, beside: besideOval };
/** From the middle of the road to the grass, and to the fence. */
export const HALF_WIDTH = 9;
const TO_FENCE = HALF_WIDTH + 0.3;
/** How far the fence reaches above the road. Cars never get over it. */
export const FENCE_HEIGHT = 4;

/** How steep the road is from side to side, as a slope. */
const BANK = Math.tan(25 * Math.PI / 180);
const STRAIGHT_BANK = Math.tan(4 * Math.PI / 180);
/** It changes over this distance. Any shorter, and cars would take off. */
const EASE = 110;
/** The middle of that is this far into the bend. */
const EASE_INTO = 10;
/** The inside of the road curves up from the grass, over this width. */
const FOOT = 4;

/** How steep the bank is somewhere, and how much that changes per metre. */
function bankAt(progress: number) {
  const half = FLAT.length / 2;
  const along = progress - half * Math.floor(progress / half);
  // From the middle of a bend, which is the same either way.
  const off = along - (STRAIGHT + half) / 2;
  const past = off - half * Math.round(off / half);
  const bend = (half - STRAIGHT) / 2 - EASE_INTO;
  const t = (bend + EASE / 2 - Math.abs(past)) / EASE;
  const [part, change] = t <= 0
    ? [0, 0]
    : t >= 1
    ? [1, 0]
    : [t * t * (3 - 2 * t), -Math.sign(past) * 6 * t * (1 - t) / EASE];
  const more = BANK - STRAIGHT_BANK;
  return { bank: STRAIGHT_BANK + more * part, change: more * change };
}

/** How high the road is for a bank of 1, and how steep it is there. */
function riseAt(aside: number) {
  const out = Math.min(aside, TO_FENCE) + HALF_WIDTH;
  if (out <= 0) return { rise: 0, steep: 0 };
  return out < FOOT
    ? { rise: out * out / (2 * FOOT), steep: out / FOOT }
    : { rise: out - FOOT / 2, steep: 1 };
}

const heightAt = ({ progress, aside }: Beside) =>
  bankAt(progress).bank * riseAt(aside).rise;

/** The height of the middle of the road, and how much it climbs per metre. */
function middleAt(progress: number) {
  const { bank, change } = bankAt(progress);
  const { rise } = riseAt(0);
  return { y: bank * rise, slope: change * rise };
}

export const OVAL: typeof FLAT = {
  ...FLAT,
  heightAt: middleAt,
  at: (progress) => ({ ...FLAT.at(progress), ...middleAt(progress) }),
};

/** Somewhere beside the middle of the road, on the ground. */
export function ovalPlace(at: Beside) {
  const { x, z, heading } = FLAT.at(at.progress);
  const right = rightOf(heading);
  return {
    x: x + right.x * at.aside,
    y: heightAt(at),
    z: z + right.z * at.aside,
  };
}

export const ovalHeight = (x: number, z: number) => heightAt(FLAT.beside(x, z));

/** Over the sea, cars can hang over the edge by this much before they fall. */
const LEEWAY = 0.9;
/** How far down that edge is solid, and how near to it that matters. */
const EDGE_DEPTH = 1.5;
const EDGE_WIDTH = 2;

/** Without ice there's ground all the way out: cars past the fence come back. */
export function ovalSurface(
  x: number,
  z: number,
  icy: boolean,
): Surface | null {
  const { progress, aside, sin, cos, inBend } = besideOval(x, z);
  const over = HALF_WIDTH + LEEWAY - Math.abs(aside);
  if (icy && over < 0) return null;
  const { bank, change } = bankAt(progress);
  const { rise, steep } = riseAt(aside);
  // It's further round on the outside of a bend, so it climbs less.
  const longer = inBend ? 1 + aside / RADIUS : 1;
  const along = rise === 0 ? 0 : change * rise / longer;
  const across = bank * steep;
  const up = 1 / Math.sqrt(1 + along * along + across * across);
  return {
    y: bank * rise,
    normal: [
      (across * cos - along * sin) * up,
      up,
      (-across * sin - along * cos) * up,
    ],
    material: materialAt(aside, icy),
    edge: icy && over < EDGE_WIDTH ? edgeAt : undefined,
  };
}

function materialAt(aside: number, icy: boolean): MaterialName {
  if (icy) return "ice";
  return aside < -HALF_WIDTH ? "grass" : "asphalt";
}

/** The way out through the nearer side of the road, into the sea. */
function edgeAt(x: number, y: number, z: number) {
  const { progress, aside, sin, cos } = besideOval(x, z);
  if (y < heightAt({ progress, aside }) - EDGE_DEPTH) return null;
  const way = Math.sign(aside);
  const normal: Vec = [-cos * way, 0, sin * way];
  return { depth: HALF_WIDTH + LEEWAY - Math.abs(aside), normal };
}

/** With ice on it, whether a car can be there without falling into the sea. */
export const isOnOval = (x: number, z: number) =>
  Math.abs(FLAT.beside(x, z).aside) <= HALF_WIDTH + LEEWAY;

/** The nearest place inside the fence, and not in the sea, what it's made of, and how far that is. */
export function nearestOnOval(x: number, z: number, icy: boolean) {
  const { aside, sin, cos } = besideOval(x, z);
  const least = icy ? -HALF_WIDTH : -Infinity;
  const off = aside - Math.max(least, Math.min(HALF_WIDTH, aside));
  return {
    x: x + cos * off,
    z: z - sin * off,
    distance: Math.abs(off),
    material: materialAt(aside, icy),
  };
}

/** The nearest point of the fence, if that's within reach. */
export function nearestFence(x: number, z: number, reach: number) {
  const { aside, sin, cos } = besideOval(x, z);
  const distance = TO_FENCE - aside;
  if (distance >= reach) return null;
  return {
    x: x - cos * distance,
    z: z + sin * distance,
    outX: cos,
    outZ: -sin,
    distance,
  };
}

/** The fence as straight lines, for shots, and how high it reaches. */
export const FENCES = (() => {
  const count = Math.round(FLAT.length / 4);
  const posts = Array.from(
    { length: count },
    (_, i) => ovalPlace({ progress: i * FLAT.length / count, aside: TO_FENCE }),
  );
  return posts.map((a, i) => {
    const b = posts[(i + 1) % count];
    const top = Math.max(a.y, b.y) + FENCE_HEIGHT;
    return { x1: a.x, z1: a.z, x2: b.x, z2: b.z, top };
  });
})();

/** Whether a move goes out through part of the fence, and not back in. */
export const isOutwards = (
  { x1, z1, x2, z2 }: typeof FENCES[number],
  dx: number,
  dz: number,
) => dz * (x2 - x1) - dx * (z2 - z1) > 0;

const HALF_LAP = FLAT.length / 2;
/** On one half of the lap: rows across the road, and some on the grass. */
const ROWS = [115, 317];
const ACROSS = [-5.25, -1.75, 1.75, 5.25];
const ON_GRASS: readonly Beside[] = [{ progress: 215, aside: -12.5 }];
const ON_ROAD = ROWS.flatMap((progress) =>
  ACROSS.map((aside) => ({ progress, aside }))
);
const onBothHalves = (places: readonly Beside[]) =>
  [0, HALF_LAP].flatMap((from) =>
    places.map(({ progress, aside }) => ({
      ...ovalPlace({ progress: from + progress, aside }),
      isHigh: false,
    }))
  );
export const OVAL_PICKUPS = onBothHalves([...ON_ROAD, ...ON_GRASS]);
export const ICY_PICKUPS = onBothHalves(ON_ROAD);
/** On the straights, clear of the pickups. */
export const OVAL_STARTS: readonly number[] = [0, HALF_LAP].flatMap((from) =>
  [50, 85].map((along) => from + along)
);
