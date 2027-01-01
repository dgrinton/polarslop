/**
 * The line that says which way a track goes: a loop of corners, each rounded off
 * by a bend. It only tells how far round the lap something is, which way is
 * forward there, and how far to the side it is. What cars can drive on is up to
 * the road itself, which needn't follow the line closely.
 */

/** Where two straights would meet, if there were no bend there. */
export interface Corner {
  x: number;
  z: number;
  /** How high the road is in the middle of the bend. 0 if it's left out. */
  y?: number;
  /** Of the bend. */
  radius: number;
}

/** Part of the lap: a straight, or a bend if there's a centre. */
interface Piece {
  /** Metres along the lap. */
  from: number;
  length: number;
  x: number;
  z: number;
  heading: number;
  /** What it turns round. way is 1 to the left, and -1 to the right. */
  centre: { x: number; z: number; radius: number; way: 1 | -1 } | null;
}

/** A place beside the line. */
export interface Beside {
  /** Metres along the line, from 0 to the length of a lap. */
  progress: number;
  /** Metres to the right of it, or to the left if negative. */
  aside: number;
}

/** Shorter than this, a straight or a bend isn't worth having. */
const SHORTEST = 1e-6;

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** To the right of a heading. */
export const rightOf = (heading: number) => ({
  x: -Math.cos(heading),
  z: Math.sin(heading),
});

/** The lap starts on the way out of the last corner. */
export function createGuide(corners: readonly Corner[]) {
  const count = corners.length;
  const headings = corners.map((to, i) => {
    const from = corners[(i + count - 1) % count];
    return Math.atan2(to.x - from.x, to.z - from.z);
  });
  const bends = corners.map(({ x, z, radius }, i) => {
    const heading = headings[i];
    const turn = wrap(headings[(i + 1) % count] - heading);
    // How much of the straights on both sides it takes up.
    const cut = radius * Math.tan(Math.abs(turn) / 2);
    const way = turn < 0 ? -1 : 1;
    const start = {
      x: x - Math.sin(heading) * cut,
      z: z - Math.cos(heading) * cut,
    };
    const right = rightOf(heading);
    const centre = {
      x: start.x - right.x * radius * way,
      z: start.z - right.z * radius * way,
      radius,
      way,
    } as const;
    return { start, heading, cut, centre, length: radius * Math.abs(turn) };
  });

  const pieces: Piece[] = [];
  /** How high the line is, in the middle of each bend. */
  const heights: { at: number; y: number }[] = [];
  let length = 0;
  function add(piece: Omit<Piece, "from">) {
    if (piece.length > SHORTEST) pieces.push({ ...piece, from: length });
    length += Math.max(0, piece.length);
  }
  corners.forEach((corner, i) => {
    const last = (i + count - 1) % count;
    const { start, heading, cut, centre, length: round } = bends[i];
    const between = Math.hypot(
      corner.x - corners[last].x,
      corner.z - corners[last].z,
    );
    const straight = between - bends[last].cut - cut;
    if (straight < -SHORTEST) {
      throw new Error(`No room for the bends at corners ${last} and ${i}`);
    }
    add({
      x: start.x - Math.sin(heading) * straight,
      z: start.z - Math.cos(heading) * straight,
      heading,
      length: straight,
      centre: null,
    });
    heights.push({ at: length + round / 2, y: corner.y ?? 0 });
    add({ ...start, heading, length: round, centre });
  });

  const onLap = (progress: number) => ((progress % length) + length) % length;
  const pieceAt = (p: number) => pieces.findLast(({ from }) => p >= from)!;

  function heightAt(p: number) {
    const i = heights.findIndex(({ at }) => at > p);
    const next = heights[Math.max(0, i)];
    const last = heights[(Math.max(0, i) + count - 1) % count];
    const gap = onLap(next.at - last.at) || length;
    return last.y + (next.y - last.y) * onLap(p - last.at) / gap;
  }

  return {
    /** Of a lap, in metres. */
    length,

    /** The place on the line at some progress, and which way is forward there. */
    at(progress: number) {
      const p = onLap(progress);
      const { from, x, z, heading, centre } = pieceAt(p);
      const along = p - from;
      const y = heightAt(p);
      if (!centre) {
        return {
          x: x + Math.sin(heading) * along,
          y,
          z: z + Math.cos(heading) * along,
          heading,
        };
      }
      const { radius, way } = centre;
      const now = heading + way * along / radius;
      const right = rightOf(now);
      return {
        x: centre.x + right.x * radius * way,
        y,
        z: centre.z + right.z * radius * way,
        heading: now,
      };
    },

    /** Where something is, going by the nearest place on the line. */
    beside(x: number, z: number): Beside {
      let best = { progress: 0, aside: 0 };
      let nearest = Infinity;
      for (const piece of pieces) {
        const { along, aside } = piece.centre
          ? besideBend(piece, piece.centre, x, z)
          : besideStraight(piece, x, z);
        const on = Math.max(0, Math.min(piece.length, along));
        // Past its ends, it's further off than it is to the side.
        const away = Math.hypot(aside, along - on);
        if (away >= nearest) continue;
        nearest = away;
        best = { progress: onLap(piece.from + on), aside };
      }
      return best;
    },

    /** Metres to the next bend, or 0 in one. */
    toBend(progress: number) {
      const p = onLap(progress);
      const now = pieces.indexOf(pieceAt(p));
      for (let i = 0; i < pieces.length; i++) {
        const { centre, from } = pieces[(now + i) % pieces.length];
        if (centre) return i === 0 ? 0 : onLap(from - p);
      }
      return Infinity;
    },
  };
}

function besideStraight(piece: Piece, x: number, z: number) {
  const { heading } = piece;
  const right = rightOf(heading);
  const [dx, dz] = [x - piece.x, z - piece.z];
  return {
    along: dx * Math.sin(heading) + dz * Math.cos(heading),
    aside: dx * right.x + dz * right.z,
  };
}

function besideBend(
  { heading, length }: Piece,
  { x: cx, z: cz, radius, way }: NonNullable<Piece["centre"]>,
  x: number,
  z: number,
) {
  // The heading of a car there, going round the same centre.
  const [dx, dz] = [(x - cx) * way, (z - cz) * way];
  const turned = way * (Math.atan2(dz, -dx) - heading);
  // Counted from the middle of the bend, so that it's the shorter way round.
  const half = length / radius / 2;
  return {
    along: (half + wrap(turned - half)) * radius,
    aside: way * (Math.hypot(dx, dz) - radius),
  };
}
