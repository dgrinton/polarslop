/**
 * Roads that leave the freeway, or join it. All of them are closed: barriers
 * stand where they meet it. They bend away from it, and then go straight on.
 */
import { type Beside, type createGuide, rightOf } from "./guide.ts";

export interface SideRoadPlan {
  /** Where its outer edge meets that of the freeway, in metres along the lap. */
  at: number;
  /** 1 if it goes the same way, or -1 if it comes from behind. */
  way: 1 | -1;
  side: "left" | "right";
  length: number;
  /** How high it ends up. */
  y: number;
  /** Whether it ends in mid-air. The others go on for as far as one can see. */
  isCutOff?: boolean;
}

/** Somewhere on a side road, or beside it. */
interface Spot {
  /** Metres along it, away from the freeway. */
  along: number;
  /** From its middle, further from the freeway. */
  out: number;
}

export const SIDE_HALF = 3.5;
const RADIUS = 90;
/** In radians. */
const TURN = 0.9;
const BEND = RADIUS * TURN;
/** It's as high as the freeway until it's clear of it, and changes over this. */
const BLEND = 50;

/** The freeway has to be straight there. Its edge is this far to the side. */
export function createSideRoad(
  plan: SideRoadPlan,
  line: ReturnType<typeof createGuide>,
  edge: number,
) {
  const { at, way, length } = plan;
  const side = plan.side === "right" ? 1 : -1;
  const from = line.at(at);
  // Seen from the freeway: on along the side road, and out to its side.
  const heading = from.heading + (way > 0 ? 0 : Math.PI);
  const [ax, az] = [Math.sin(heading), Math.cos(heading)];
  const right = rightOf(from.heading);
  const [ox, oz] = [right.x * side, right.z * side];
  const first = edge - SIDE_HALF;
  const centre = {
    x: from.x + ox * (first + RADIUS),
    z: from.z + oz * (first + RADIUS),
  };
  /** Headings increase to the left. */
  const turnWay = -side * way;
  const [endSin, endCos] = [Math.sin(TURN), Math.cos(TURN)];
  /** How far along it is when its inner edge leaves that of the freeway. */
  const clear = RADIUS * Math.acos(1 - edge / (RADIUS + SIDE_HALF));
  /** And how far along the freeway that is. */
  const mouth = (RADIUS + SIDE_HALF) * Math.sin(clear / RADIUS);

  /** How far something is along the line of the freeway, and out from it. */
  function flat({ along, out }: Spot) {
    const angle = Math.min(along, BEND) / RADIUS;
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    const on = Math.max(0, along - BEND);
    return {
      along: (RADIUS - out) * sin + on * endCos,
      out: first + RADIUS - (RADIUS - out) * cos + on * endSin,
    };
  }

  function heightAt(spot: Spot) {
    const { along } = spot;
    const t = Math.max(0, Math.min(1, (along - clear) / BLEND));
    const own = t * t * (3 - 2 * t);
    const go = Math.max(0, Math.min(1, (along - clear) / (length - clear)));
    const start = line.heightAt(at + way * mouth).y;
    const y = start + (plan.y - start) * go * go * (3 - 2 * go);
    if (own === 1) return y;
    const beside = line.heightAt(at + way * flat(spot).along).y;
    return beside + (y - beside) * own;
  }

  return {
    ...plan,
    half: SIDE_HALF,
    clear,
    /** It never meets the freeway again. */
    clearUntil: Infinity,
    mouth,
    /** The part of the lap next to where they meet. */
    mouths: [{
      from: Math.min(at, at + way * mouth),
      to: Math.max(at, at + way * mouth),
    }],
    headingAt: (along: number) =>
      heading + turnWay * Math.min(along, BEND) / RADIUS,

    place(spot: Spot) {
      const { along, out } = flat(spot);
      return {
        x: from.x + ax * along + ox * out,
        y: heightAt(spot),
        z: from.z + az * along + oz * out,
      };
    },
    heightAt,

    /** Where something is beside it, or null if that's before it begins. */
    beside(x: number, z: number): Spot | null {
      const [dx, dz] = [x - centre.x, z - centre.z];
      const on = dx * ax + dz * az;
      const back = -(dx * ox + dz * oz);
      const past = on * endCos - back * endSin;
      if (past > 0) {
        const out = RADIUS - (on * endSin + back * endCos);
        return { along: BEND + past, out };
      }
      if (on < 0 || back < 0) return null;
      return {
        along: RADIUS * Math.atan2(on, back),
        out: RADIUS - Math.sqrt(on * on + back * back),
      };
    },

    /** Its inner edge: that's where the freeway ends, until it's clear of it. */
    innerAt(along: number) {
      if (along >= clear) return -SIDE_HALF;
      const cos = Math.cos(along / RADIUS);
      return RADIUS - (first + RADIUS - edge) / cos;
    },

    /** Whether the freeway opens onto it there, or would without barriers. */
    isMouth({ progress, aside }: Beside) {
      if (aside * side < 0) return false;
      const off = progress - at;
      const on = way * (off - line.length * Math.round(off / line.length));
      return on >= 0 && on <= mouth;
    },
  };
}
export type SideRoad = ReturnType<typeof createSideRoad>;
