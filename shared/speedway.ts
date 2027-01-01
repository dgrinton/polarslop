/**
 * The speedway: an oval with steep banks, for going round flat out. There's a
 * fence all along the outside, and grass in the middle, which is level.
 */
import type { Surface } from "./body.ts";
import { type Beside, createGuide, rightOf } from "./guide.ts";
import { upFrom } from "./mountain.ts";

/** Of the middle of the road, in the bends. */
const RADIUS = 100;
const STRAIGHT = 160;
const FAR_END = STRAIGHT / 2 + RADIUS;
/** Going round to the left, as they do. */
const FLAT = createGuide([
  { x: -RADIUS, z: FAR_END, radius: RADIUS },
  { x: RADIUS, z: FAR_END, radius: RADIUS },
  { x: RADIUS, z: -FAR_END, radius: RADIUS },
  { x: -RADIUS, z: -FAR_END, radius: RADIUS },
]);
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

/** There's ground everywhere: cars that end up past the fence come back. */
export function ovalSurface(x: number, z: number): Surface {
  const { progress, aside } = FLAT.beside(x, z);
  const { bank, change } = bankAt(progress);
  const { rise, steep } = riseAt(aside);
  const { heading } = FLAT.at(progress);
  // It's further round on the outside of a bend, so it climbs less.
  const longer = FLAT.toBend(progress) === 0 ? 1 + aside / RADIUS : 1;
  const along = rise === 0 ? 0 : change * rise / longer;
  return {
    y: bank * rise,
    normal: upFrom(heading, along, bank * steep),
    material: aside < -HALF_WIDTH ? "grass" : "asphalt",
  };
}

/** The nearest place inside the fence, what it's made of, and how far that is. */
export function nearestOnOval(x: number, z: number) {
  const { progress, aside } = FLAT.beside(x, z);
  const distance = Math.max(0, aside - HALF_WIDTH);
  const right = rightOf(FLAT.at(progress).heading);
  return {
    x: x - right.x * distance,
    z: z - right.z * distance,
    distance,
    material: aside < -HALF_WIDTH ? "grass" : "asphalt",
  } as const;
}

/** The nearest point of the fence, if that's within reach. */
export function nearestFence(x: number, z: number, reach: number) {
  const { progress, aside } = FLAT.beside(x, z);
  const distance = TO_FENCE - aside;
  if (distance >= reach) return null;
  const right = rightOf(FLAT.at(progress).heading);
  return {
    x: x + right.x * distance,
    z: z + right.z * distance,
    outX: -right.x,
    outZ: -right.z,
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
export const OVAL_PICKUPS = [0, HALF_LAP].flatMap((from) =>
  [
    ...ROWS.flatMap((progress) => ACROSS.map((aside) => ({ progress, aside }))),
    ...ON_GRASS,
  ].map(({ progress, aside }) => ({
    ...ovalPlace({ progress: from + progress, aside }),
    isHigh: false,
  }))
);
/** On the straights, clear of the pickups. */
export const OVAL_STARTS: readonly number[] = [0, HALF_LAP].flatMap((from) =>
  [50, 85].map((along) => from + along)
);
