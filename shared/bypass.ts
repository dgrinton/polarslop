/**
 * The part of the freeway that's closed, while the lap goes through the country:
 * straight on where the off-ramp leaves it, and round through the city to where
 * the on-ramp joins it again. Barriers stand across it at both ends.
 */
import { type Beside, type Corner, createGuide } from "./guide.ts";

/** Somewhere on it: metres from the off-ramp, and to the left of its middle. */
interface Spot {
  along: number;
  out: number;
}

/** Once it's clear of a ramp, it goes its own way up or down over this far. */
const BLEND = 30;
/** How closely to look for the places where the ramps are clear of it. */
const STEP = 0.5;

const smooth = (t: number) => {
  const on = Math.max(0, Math.min(1, t));
  return on * on * (3 - 2 * on);
};

/**
 * The corners are those of the lap inside the city, and the last of them is on
 * the straight that the off-ramp leaves from, at this progress. The lap has to
 * start where the on-ramp ends, on the straight to the first corner.
 */
export function createBypass(
  corners: readonly Corner[],
  line: ReturnType<typeof createGuide>,
  fork: number,
  half: number,
  rampHalf: (progress: number) => number,
) {
  const [from, to] = [line.at(fork), line.at(0)];
  // Where both straights would meet, and the one bend that joins them.
  const across = (to.x - from.x) * Math.cos(to.heading) -
    (to.z - from.z) * Math.sin(to.heading);
  const turn = to.heading - from.heading;
  const on = across / -Math.sin(turn);
  const corner = {
    x: from.x + Math.sin(from.heading) * on,
    z: from.z + Math.cos(from.heading) * on,
  };
  const cut = Math.hypot(to.x - corner.x, to.z - corner.z);
  const radius = cut / Math.abs(Math.tan(turn / 2));
  const main = createGuide([...corners.slice(0, -1), { ...corner, radius }]);
  // It starts where the lap does, and is the same as that until the off-ramp.
  const length = main.length - fork;

  const flat = ({ along, out }: Spot) => {
    const { x, z, heading } = main.at(
      Math.min(fork + along, main.length - 1e-6),
    );
    return { x: x + Math.cos(heading) * out, z: z - Math.sin(heading) * out };
  };

  /** How far past the left edge of the lap it is there. */
  function pastRamp(spot: Spot) {
    const { x, z } = flat(spot);
    const { progress, aside } = line.beside(x, z);
    return -aside - rampHalf(progress);
  }
  /** Its edge on the side of the ramps, which take up part of it at the ends. */
  function innerAt(along: number) {
    if (pastRamp({ along, out: -half }) >= 0) return -half;
    let [low, high] = [-half, half];
    for (let i = 0; i < 30; i++) {
      const middle = (low + high) / 2;
      if (pastRamp({ along, out: middle }) < 0) low = middle;
      else high = middle;
    }
    return high;
  }
  let clear = STEP;
  while (innerAt(clear) > -half) clear += STEP;
  let clearUntil = length - STEP;
  while (innerAt(clearUntil) > -half) clearUntil -= STEP;

  /** The part of the lap next to each end of it. */
  const besideEdge = (along: number) => {
    const { x, z } = flat({ along, out: -half });
    return line.beside(x, z).progress;
  };
  const mouths = [
    { from: fork, to: besideEdge(clear) },
    { from: besideEdge(clearUntil), to: line.length },
  ];

  function heightAt(spot: Spot) {
    const { along } = spot;
    const part = smooth(along / length);
    const own = from.y + (to.y - from.y) * part;
    const free = smooth(Math.min(along - clear, clearUntil - along) / BLEND);
    if (free === 1) return own;
    const { x, z } = flat(spot);
    const ramp = line.heightAt(line.beside(x, z).progress).y;
    return ramp + (own - ramp) * free;
  }

  return {
    side: "left" as const,
    way: 1 as const,
    isCutOff: false,
    length,
    half,
    clear,
    clearUntil,
    mouths,
    innerAt,
    heightAt,
    headingAt: (along: number) => main.at(fork + along).heading,
    place: (spot: Spot) => ({ ...flat(spot), y: heightAt(spot) }),

    /** Where something is beside it, or null if that's not between its ends. */
    beside(x: number, z: number): Spot | null {
      const { progress, aside } = main.beside(x, z);
      if (progress <= fork) return null;
      return { along: progress - fork, out: -aside };
    },

    isMouth: ({ progress, aside }: Beside) =>
      aside < 0 &&
      mouths.some(({ from, to }) => progress >= from && progress <= to),
  };
}
