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
  /** Of the heading. Cars ask so often that working them out again is slow. */
  sin: number;
  cos: number;
  /** The same where it ends. */
  endSin: number;
  endCos: number;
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
/**
 * The map is split into squares this wide, and this many either way. In small
 * ones there's less road to choose from, which matters most in a hairpin.
 */
const CELL = 2;
const CELLS = 512;

const wrap = (angle: number) =>
  angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

/** To the right of a heading. */
export const rightOf = (heading: number) => ({
  x: -Math.cos(heading),
  z: Math.sin(heading),
});

/** How high the line is somewhere, in metres along the lap. */
export interface Height {
  at: number;
  y: number;
}

/**
 * The lap starts on the way out of the last corner. It climbs from one bend to
 * the next, or between these heights if there are any, in the order of the lap.
 */
export function createGuide(
  corners: readonly Corner[],
  climb?: readonly Height[],
) {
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
  const inBends: Height[] = [];
  let length = 0;
  function add(
    piece: Pick<Piece, "x" | "z" | "heading" | "length" | "centre">,
  ) {
    const { heading, centre } = piece;
    const end = heading +
      (centre ? centre.way * piece.length / centre.radius : 0);
    if (piece.length > SHORTEST) {
      pieces.push({
        ...piece,
        from: length,
        sin: Math.sin(heading),
        cos: Math.cos(heading),
        endSin: Math.sin(end),
        endCos: Math.cos(end),
      });
    }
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
    inBends.push({ at: length + round / 2, y: corner.y ?? 0 });
    add({ ...start, heading, length: round, centre });
  });

  /** Most already are, and remainders are slow. */
  const onLap = (progress: number) =>
    progress >= 0 && progress < length
      ? progress
      : ((progress % length) + length) % length;
  function pieceAt(p: number) {
    let i = pieces.length - 1;
    while (i > 0 && p < pieces[i].from) i--;
    return pieces[i];
  }

  const heights = climb ?? inBends;
  const isFlat = heights.every(({ y }) => y === heights[0].y);
  /** From each height to the next: how far that is, and how steep. */
  const climbs = heights.map(({ at, y }, i) => {
    const next = heights[(i + 1) % heights.length];
    const gap = onLap(next.at - at) || length;
    return { gap, slope: (next.y - y) / gap };
  });
  // Level at every top and bottom, and never steeper than it has to be.
  const slopes = climbs.map(({ slope }, i) => {
    const before = climbs[(i + climbs.length - 1) % climbs.length].slope;
    return slope * before <= 0 ? 0 : 2 * slope * before / (slope + before);
  });

  /** How high the line is, and how much it climbs per metre. */
  function heightAt(p: number): Readonly<{ y: number; slope: number }> {
    // Cars ask for the same place several times in a row.
    if (p !== measured.p) measured = { p, height: findHeight(p) };
    return measured.height;
  }
  let measured = { p: NaN, height: { y: 0, slope: 0 } };
  function findHeight(p: number) {
    if (isFlat) return { y: heights[0].y, slope: 0 };
    let next = 0;
    while (next < heights.length && heights[next].at <= p) next++;
    if (next === heights.length) next = 0;
    const i = (next + heights.length - 1) % heights.length;
    const { at, y } = heights[i];
    const { gap, slope } = climbs[i];
    const t = onLap(p - at) / gap;
    const [from, to] = [
      slopes[i] - slope,
      slopes[(i + 1) % slopes.length] - slope,
    ];
    // A straight climb, bent to meet the slopes at both ends.
    return {
      y: y + gap * (slope * t + t * (1 - t) * (from * (1 - t) - to * t)),
      slope: slope + from * (1 - t) * (1 - 3 * t) + to * t * (3 * t - 2),
    };
  }

  /** How far something is from a piece of the line, and where beside it. */
  function besidePiece(piece: Piece, x: number, z: number) {
    const { along, aside } = piece.centre
      ? besideBend(piece, piece.centre, x, z)
      : besideStraight(piece, x, z);
    const on = Math.max(0, Math.min(piece.length, along));
    if (piece.centre && on !== along) {
      return besideEnd(piece, piece.centre, on, x, z);
    }
    // Past its ends, it's further off than it is to the side.
    return {
      piece,
      on,
      aside,
      away: Math.sqrt(aside ** 2 + (along - on) ** 2),
    };
  }

  /** For each square of the map that was asked about: which pieces are near. */
  const near = new Map<number, Piece[]>();
  function piecesNear(x: number, z: number) {
    const [i, j] = [Math.floor(x / CELL), Math.floor(z / CELL)];
    if (Math.max(Math.abs(i), Math.abs(j)) >= CELLS) return pieces;
    const key = i * 2 * CELLS + j;
    let found = near.get(key);
    if (!found) {
      const all = pieces.map((p) =>
        besidePiece(p, (i + 0.5) * CELL, (j + 0.5) * CELL)
      );
      // Anywhere in the square is up to half a diagonal from its middle.
      const most = Math.min(...all.map((p) => p.away)) + 1.5 * CELL;
      found = all.filter((p) => p.away <= most).map((p) => p.piece);
      near.set(key, found);
    }
    return found;
  }

  // Several things ask about the same place in a row, so remember the last one.
  let asked = { x: NaN, z: NaN, beside: { progress: 0, aside: 0 } as Beside };

  return {
    /** Of a lap, in metres. */
    length,

    /** How high the line is at some progress, and its slope. */
    heightAt: (progress: number) => heightAt(onLap(progress)),

    /** The place on the line at some progress, and which way is forward there. */
    at(progress: number) {
      const p = onLap(progress);
      const { from, x, z, heading, centre } = pieceAt(p);
      const along = p - from;
      const rise = heightAt(p);
      if (!centre) {
        return {
          x: x + Math.sin(heading) * along,
          z: z + Math.cos(heading) * along,
          heading,
          ...rise,
        };
      }
      const { radius, way } = centre;
      const now = heading + way * along / radius;
      const right = rightOf(now);
      return {
        x: centre.x + right.x * radius * way,
        z: centre.z + right.z * radius * way,
        heading: now,
        ...rise,
      };
    },

    /** Where something is, going by the nearest place on the line. */
    beside(x: number, z: number): Readonly<Beside> {
      if (x === asked.x && z === asked.z) return asked.beside;
      let best = { progress: 0, aside: 0 };
      let nearest = Infinity;
      for (const piece of piecesNear(x, z)) {
        const { on, aside, away } = besidePiece(piece, x, z);
        if (away >= nearest) continue;
        nearest = away;
        best = { progress: onLap(piece.from + on), aside };
      }
      asked = { x, z, beside: best };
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

    /** The bends from here to this much further on, and how far off they are. */
    bendsAhead(progress: number, ahead: number) {
      const p = onLap(progress);
      const now = pieces.indexOf(pieceAt(p));
      const found: { room: number; radius: number }[] = [];
      let room = 0;
      for (let i = 0; i < pieces.length && room <= ahead; i++) {
        const { centre, from, length } = pieces[(now + i) % pieces.length];
        if (centre) found.push({ room, radius: centre.radius });
        room += i === 0 ? from + length - p : length;
      }
      return found;
    },
  };
}

function besideStraight(piece: Piece, x: number, z: number) {
  const { sin, cos } = piece;
  const dx = x - piece.x;
  const dz = z - piece.z;
  return { along: dx * sin + dz * cos, aside: dz * sin - dx * cos };
}

/** For places that a bend doesn't reach: how far they are from its end. */
function besideEnd(
  piece: Piece,
  { x: cx, z: cz, radius, way }: NonNullable<Piece["centre"]>,
  on: number,
  x: number,
  z: number,
) {
  const sin = on === 0 ? piece.sin : piece.endSin;
  const cos = on === 0 ? piece.cos : piece.endCos;
  const dx = x - cx + cos * radius * way;
  const dz = z - cz - sin * radius * way;
  const aside = dz * sin - dx * cos;
  return { piece, on, aside, away: Math.sqrt(dx ** 2 + dz ** 2) };
}

function besideBend(
  { heading, length }: Piece,
  { x: cx, z: cz, radius, way }: NonNullable<Piece["centre"]>,
  x: number,
  z: number,
) {
  // The heading of a car there, going round the same centre.
  const dx = (x - cx) * way;
  const dz = (z - cz) * way;
  const turned = way * (Math.atan2(dz, -dx) - heading);
  // Counted from the middle of the bend, so that it's the shorter way round.
  const half = length / radius / 2;
  return {
    along: (half + wrap(turned - half)) * radius,
    aside: way * (Math.sqrt(dx ** 2 + dz ** 2) - radius),
  };
}
