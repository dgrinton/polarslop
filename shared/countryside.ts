/**
 * Where the freeway leaves the city: a mountain road, with a valley full of rice
 * fields below it. On each side there's either a bank, with the hillside above
 * it, or a drop.
 */
import { type createGuide, rightOf } from "./guide.ts";

/** From the middle of the road to its edges, on average. See WIDTHS. */
const HALF_LANE = 5.6;
/**
 * The same at these places, in metres along the lap. It's wide where cars can
 * pass each other, in the hairpins and at the shrine, and narrow in between.
 */
const WIDTHS: readonly { at: number; half: number }[] = [
  { at: 1500, half: 5.4 },
  // The village street.
  { at: 1545, half: 4.3 },
  { at: 1600, half: 4.3 },
  { at: 1635, half: 7.8 },
  // Up the hairpins.
  { at: 1665, half: 5 },
  { at: 1700, half: 8 },
  { at: 1755, half: 8 },
  { at: 1787, half: 4.3 },
  { at: 1820, half: 8 },
  { at: 1875, half: 8 },
  { at: 1915, half: 5 },
  { at: 1965, half: 4.2 },
  // In front of the shrine.
  { at: 2005, half: 10 },
  { at: 2045, half: 10 },
  // Down the other side.
  { at: 2085, half: 4.4 },
  { at: 2125, half: 7.6 },
  { at: 2152, half: 4.3 },
  { at: 2182, half: 7.6 },
  { at: 2214, half: 4.3 },
  { at: 2250, half: 7.4 },
  { at: 2300, half: 4.8 },
];
/** How high the walls of the banks are, and how far down the drops go at once. */
export const BANK = 2.2;
export const DROP = 3.2;
/** The road gets narrower, and wider again, over this far. */
const NARROWING = 40;
/** The ground meets the road's edge like that, and goes its own way from here. */
const VERGE = 14;
/** What's on a side of the road changes over about this far along it. */
const CHANGING = 12;

/** South of this line the city ends, and from the next on it's all country. */
export const CITY_END = -322;
const COUNTRY = -362;

/** Hills and hollows beside the road: where, how high, and how far they reach. */
const SHAPES = [
  // Above the hairpins, and behind the shrine.
  { x: -60, z: -590, y: 62, wide: 60 },
  { x: -150, z: -610, y: 78, wide: 70 },
  { x: -250, z: -670, y: 84, wide: 75 },
  { x: -350, z: -610, y: 66, wide: 65 },
  { x: -40, z: -515, y: 34, wide: 45 },
  // Out over the valley from the way down.
  { x: -370, z: -530, y: 46, wide: 45 },
  { x: -385, z: -450, y: 34, wide: 50 },
  { x: -340, z: -385, y: 12, wide: 45 },
  { x: -245, z: -505, y: 20, wide: 35 },
  { x: -235, z: -440, y: 2, wide: 45 },
  // The valley, with terraces up its sides.
  { x: -125, z: -385, y: -5, wide: 75 },
  { x: -195, z: -390, y: -4, wide: 60 },
  { x: 25, z: -400, y: 0, wide: 70 },
  { x: 70, z: -470, y: 10, wide: 70 },
  { x: -25, z: -465, y: 12, wide: 40 },
];
/** The same for each bit of the road: the land leads up to it. */
const ROAD_WIDE = 7;

/** Level ground next to the road at the top, for the shrine. */
export const SHRINE = { x: -264, z: -599, y: 44.3, radius: 30 };

/** Rice grows in these places, in steps this high. */
export const PADDIES = [
  { x: -130, z: -392, radius: 72 },
  { x: 26, z: -400, radius: 52 },
  { x: -215, z: -410, radius: 42 },
];
export const TERRACE = 1.7;
/** How much of each step is flat. */
const LEVEL = 0.72;

const smooth = (from: number, to: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, part: number) => a + (b - a) * part;

/** Gentle waves, so that hillsides aren't too even. From -1 to 1. */
const waves = (x: number, z: number) =>
  0.5 * Math.sin(x * 0.043 + 1.3 * Math.sin(z * 0.021)) +
  0.5 * Math.sin(z * 0.051 + 1.7 * Math.sin(x * 0.027 + 2));

/** How much a place is part of the rice fields, from 0 to 1. */
export const paddyAt = (x: number, z: number) =>
  Math.max(
    ...PADDIES.map((p) =>
      1 - smooth(p.radius - 14, p.radius, Math.hypot(x - p.x, z - p.z))
    ),
  );

/** From one of the widths to the next. */
function laneAt(progress: number) {
  const next = WIDTHS.findIndex(({ at }) => at > progress);
  if (next === 0) return WIDTHS[0].half;
  if (next < 0) return WIDTHS[WIDTHS.length - 1].half;
  const [a, b] = [WIDTHS[next - 1], WIDTHS[next]];
  return mix(a.half, b.half, smooth(a.at, b.at, progress));
}

export function createCountryside(
  line: ReturnType<typeof createGuide>,
  /** From the middle of the road to its edges, outside the country. */
  halfRoad: (progress: number) => number,
  street: number,
) {
  const metres = Math.ceil(line.length);
  const isSouth = (metre: number) => line.at(metre).z < CITY_END;
  const all = Array.from({ length: metres }, (_, i) => i);
  /** The stretch of the lap that's in the country. */
  const from = all.find(isSouth)!;
  const to = all.findLast(isSouth)!;

  const samples = all.filter((m) => m % 8 === 0 && m > from - 30 && m < to + 30)
    .map((m) => line.at(m));

  /** The lie of the land, as if nobody had built a road. */
  function hills(x: number, z: number) {
    let sum = 0;
    let weights = 0;
    let nearest = Infinity;
    const add = (y: number, d2: number, wide: number) => {
      const w = (wide / (d2 + 30)) ** 2;
      sum += w * y;
      weights += w;
    };
    for (const s of samples) {
      const d2 = (x - s.x) ** 2 + (z - s.z) ** 2;
      nearest = Math.min(nearest, d2);
      add(s.y, d2, ROAD_WIDE);
    }
    for (const s of SHAPES) {
      add(s.y, (x - s.x) ** 2 + (z - s.z) ** 2, s.wide);
    }
    const far = Math.sqrt(nearest);
    const y = sum / weights;
    // Higher mountains all round, but the valley stays open.
    const rise = smooth(70, 260, far) * (55 + 30 * waves(x * 0.5, z * 0.5));
    const rough = 2.5 * (1 - paddyAt(x, z));
    const land = y + rise + rough * waves(x, z) * smooth(15, 50, far);
    const toShrine = Math.hypot(x - SHRINE.x, z - SHRINE.z);
    const { radius } = SHRINE;
    return mix(SHRINE.y, land, smooth(radius, radius + 22, toShrine));
  }

  /** From the far side of the verge: whether the land is higher than the road. */
  const isBank = (metre: number, way: number) => {
    const { x, y, z, heading } = line.at(metre);
    const right = rightOf(heading);
    const aside = way * (HALF_LANE + VERGE);
    return hills(x + right.x * aside, z + right.z * aside) > y + 0.8;
  };
  const evenOut = (banks: boolean[]) => {
    // Most of those nearby, so that it doesn't change all the time.
    const near = (i: number, far: number) =>
      banks.slice(Math.max(0, i - far), i + far + 1);
    const most = banks.map((_, i) => {
      const some = near(i, 20);
      return some.filter(Boolean).length > some.length / 2;
    });
    return most.map((_, i) => {
      const some = most.slice(Math.max(0, i - CHANGING / 2), i + CHANGING / 2);
      return some.filter(Boolean).length / some.length;
    });
  };
  const stretch = Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const banks = {
    left: evenOut(stretch.map((m) => isBank(m, -1))),
    right: evenOut(stretch.map((m) => isBank(m, 1))),
  };

  /** How much of it is bank there, from 0 to 1. The rest is a drop. */
  function bankAt(progress: number, side: "left" | "right") {
    const list = banks[side];
    const on = Math.max(0, Math.min(list.length - 1, progress - from));
    const i = Math.floor(on);
    return mix(list[i], list[Math.min(i + 1, list.length - 1)], on - i);
  }

  /** How far in the country a place on the lap is: 1 from some way in. */
  const partAt = (progress: number) =>
    smooth(0, NARROWING, Math.min(progress - from, to - progress));
  const halfAt = (progress: number) =>
    mix(halfRoad(progress), laneAt(progress), partAt(progress));
  /** How much the edges move out per metre. */
  const halfChange = (
    progress: number,
  ) => (halfAt(progress + 0.5) - halfAt(progress - 0.5));

  /** The ground, also below the road. In the city, it's all street. */
  function groundAt(x: number, z: number) {
    if (z > CITY_END) return street;
    const { progress, aside } = line.beside(x, z);
    const out = Math.abs(aside) - halfAt(progress);
    const road = line.heightAt(progress).y;
    let y = hills(x, z);
    const paddy = paddyAt(x, z);
    if (paddy > 0) {
      const steps = y / TERRACE;
      const on = Math.floor(steps);
      const flat = (on + smooth(LEVEL, 1, steps - on)) * TERRACE;
      y = mix(y, flat, paddy);
    }
    if (out < VERGE) {
      const beyond = Math.max(0, out);
      const bank = bankAt(progress, aside < 0 ? "left" : "right");
      const high = Math.max(y, road + BANK + 0.25 * beyond);
      const low = Math.min(y, road - DROP - 0.5 * beyond);
      const beside = out < 0 ? road - DROP : mix(low, high, bank);
      y = mix(beside, y, smooth(VERGE / 4, VERGE, beyond));
    }
    return Math.max(street, mix(street, y, smooth(-CITY_END, -COUNTRY, -z)));
  }

  return {
    from,
    to,
    has: (progress: number) => progress >= from && progress <= to,
    partAt,
    halfAt,
    halfChange,
    bankAt,
    groundAt,
  };
}
