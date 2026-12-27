/** Works out where a camera must be to fit everything in view. */

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** The camera never gets closer than this to any point. */
export const CLEARANCE = 12;

/** Tangents of the angles from the middle of the view to its edges. */
export interface Lens {
  /** To either side. */
  across: number;
  up: number;
  down: number;
}

/**
 * The closest position from which a camera sees all the points, facing along
 * a heading and tilted down by a pitch. It stays at least minDistance back
 * from the middle of the group.
 */
export function frame(
  points: Point[],
  heading: number,
  pitch: number,
  lens: Lens,
  minDistance: number,
): Point {
  const sh = Math.sin(heading), ch = Math.cos(heading);
  const sp = Math.sin(pitch), cp = Math.cos(pitch);
  // The camera's axes: across (to its left), up, and forward.
  const across = { x: ch, y: 0, z: -sh };
  const up = { x: sh * sp, y: cp, z: ch * sp };
  const forward = { x: sh * cp, y: -sp, z: ch * cp };
  const dot = (a: Point, b: Point) => a.x * b.x + a.y * b.y + a.z * b.z;
  const depths = points.map((p) => dot(p, forward));

  /** Fit one axis, given the view's slope towards each end of it. */
  function fit(axis: Point, highSlope: number, lowSlope: number) {
    let high = -Infinity, low = -Infinity;
    points.forEach((p, i) => {
      const at = dot(p, axis);
      high = Math.max(high, at - highSlope * depths[i]);
      low = Math.max(low, -at - lowSlope * depths[i]);
    });
    return {
      depth: -(high + low) / (highSlope + lowSlope),
      /** Where to stand along the axis, from some depth: midway if roomy. */
      at: (depth: number) =>
        (high + highSlope * depth - low - lowSlope * depth) / 2,
    };
  }
  const a = fit(across, lens.across, lens.across);
  const u = fit(up, lens.up, lens.down);
  const middle = (Math.min(...depths) + Math.max(...depths)) / 2;
  const depth = Math.min(
    a.depth,
    u.depth,
    middle - minDistance,
    Math.min(...depths) - CLEARANCE,
  );
  const atAcross = a.at(depth);
  const atUp = u.at(depth);

  return {
    x: across.x * atAcross + up.x * atUp + forward.x * depth,
    y: across.y * atAcross + up.y * atUp + forward.y * depth,
    z: across.z * atAcross + up.z * atUp + forward.z * depth,
  };
}
