/**
 * How bots get round a track: the smoothest line there's room for, and how fast
 * each part of it can be taken. Worked out once per track, from the road itself.
 */
import { rightOf } from "../shared/guide.ts";
import { MATERIALS } from "../shared/materials.ts";
import { GRAVITY } from "../shared/sim.ts";
import {
  besideTrack,
  centreline,
  headingAt,
  heightNear,
  isIcy,
  LAP_LENGTH,
  roadEdges,
  surfaceAt,
  trackInUse,
  type TrackName,
} from "../shared/track.ts";

/** How far the middle of a car stays from the edges of the road. */
const MARGIN = 3;
/** But where the road is narrow, lanes and the middle are only this far in. */
const LEAST_MARGIN = 2;
/** The line is a loop of points about this far apart, in metres. */
const GAP = 3;
/** It's found roughly first: every so many of those points, then more of them. */
const ROUGHNESS = [8, 4, 2, 1];
const SWEEPS = 150;
/** The part of the grip that bots use in bends, and to slow down. */
const CORNERING = 0.7;
/** And on the icy speedway, where drifting wide ends in the sea. */
const ICY_CORNERING = 0.7;
/** Its bends are so wide and steady that there's little to go wrong. */
const SPEEDWAY_CORNERING = 1.3;
const BRAKING = 0.6;
/** Nothing is ever braked for harder than this, in m/s². */
const MOST_BRAKING = 20;
/** Bends are measured over this many points either way. */
const REACH = 2;

interface Point {
  x: number;
  z: number;
  /** The fastest to go here, in m/s. */
  limit: number;
  heading: number;
  /** How much it turns to the left, in radians per metre. */
  bend: number;
}

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Shift each point sideways until the line bends as little as it can. */
function smoothLine(count: number, margin: number, lane: number) {
  const posts = Array.from({ length: count }, (_, i) => {
    const progress = i * LAP_LENGTH / count;
    const { x, z } = centreline(progress);
    const { left, right } = roadEdges(progress);
    const near = Math.min(margin, LEAST_MARGIN);
    const on = Math.max(near - left, Math.min(right - near, lane));
    return {
      ...{ x, z, right: rightOf(headingAt(progress)) },
      // To the right of the middle. The same place twice where it's too narrow.
      least: Math.min(on, margin - left),
      most: Math.max(on, right - margin),
    };
  });
  const aside = posts.map(({ least, most }) =>
    Math.max(least, Math.min(most, lane))
  );
  const at = (i: number) => {
    const k = (i + count) % count;
    const { x, z, right } = posts[k];
    return { x: x + right.x * aside[k], z: z + right.z * aside[k] };
  };
  let wider = 0;
  for (const step of ROUGHNESS) {
    // Start in between those that have been moved already.
    for (let i = step; wider > 0 && i < count; i += wider) {
      const next = (i + step) % count;
      aside[i] = (aside[i - step] + aside[next]) / 2;
    }
    for (let sweep = 0; sweep < SWEEPS; sweep++) {
      for (let i = 0; i < count; i += step) {
        const [a, b, c, d] = [-2, -1, 1, 2].map((k) => at(i + k * step));
        const { x, z, right, least, most } = posts[i];
        const toX = (4 * (b.x + c.x) - a.x - d.x) / 6 - x;
        const toZ = (4 * (b.z + c.z) - a.z - d.z) / 6 - z;
        aside[i] = Math.max(
          least,
          Math.min(most, toX * right.x + toZ * right.z),
        );
      }
    }
    wider = step;
  }
  return posts.map((_, i) => at(i));
}

function findLine(margin: number, lane = 0): Point[] {
  // So that every step goes into it evenly.
  const count = Math.round(LAP_LENGTH / GAP / ROUGHNESS[0]) * ROUGHNESS[0];
  const line = smoothLine(count, margin, lane);
  const from = (i: number) => line[(i + count) % count];
  const apart = (a: { x: number; z: number }, b: { x: number; z: number }) =>
    Math.hypot(b.x - a.x, b.z - a.z);
  const grips = line.map(({ x, z }) =>
    MATERIALS[surfaceAt(x, z)?.material ?? "ice"].grip
  );
  const shape = line.map((here, i) => {
    const [a, b] = [from(i - REACH), from(i + REACH)];
    const before = Math.atan2(here.x - a.x, here.z - a.z);
    const turn = wrap(Math.atan2(b.x - here.x, b.z - here.z) - before);
    return {
      heading: before + turn / 2,
      bend: 2 * turn / (apart(a, here) + apart(here, b)),
    };
  });
  const cornering = isIcy()
    ? ICY_CORNERING
    : trackInUse() === "speedway"
    ? SPEEDWAY_CORNERING
    : CORNERING;
  const limits = shape.map(({ bend, heading }, i) => {
    // On a bank, its own weight also pulls a car round.
    const [x, , z] = surfaceAt(line[i].x, line[i].z)?.normal ?? [0, 1, 0];
    const right = rightOf(heading);
    const pull = -Math.sign(bend) * (x * right.x + z * right.z) * GRAVITY;
    return Math.sqrt(
      Math.max(1, cornering * grips[i] + pull) /
        Math.max(Math.abs(bend), 1e-4),
    );
  });
  // Twice round, backwards: slow enough to slow down for what's next.
  for (let i = 2 * count - 1; i >= 0; i--) {
    const [k, next] = [i % count, (i + 1) % count];
    const way = apart(line[k], line[next]);
    const climb = heightNear(line[next].x, line[next].z) -
      heightNear(line[k].x, line[k].z);
    const slowing = Math.min(MOST_BRAKING, BRAKING * grips[k]) * way +
      GRAVITY * climb;
    limits[k] = Math.min(
      limits[k],
      Math.sqrt(limits[next] ** 2 + 2 * Math.max(0, slowing)),
    );
  }
  return line.map((at, i) => ({ ...at, ...shape[i], limit: limits[i] }));
}

/**
 * Lanes, where the road is so wide and its bends so gentle that any of them will
 * do: how far each is to the right of the middle.
 */
const LANES: Partial<Record<TrackName, readonly number[]>> = {
  speedway: [-6, -3, 0, 3, 6],
};
/** With no fence to lean on, they stay further from the edges. */
const ICY_LANES = [-5, -2.5, 0, 2.5, 4.5];
export const lanesInUse = () => isIcy() ? ICY_LANES : LANES[trackInUse()] ?? [];

interface Lines {
  quick: Point[];
  middle: Point[];
  lanes: Point[][];
}
/** For each track, and for the speedway with ice on it. */
const lines = new Map<string, Lines>();

/**
 * The line at some progress round the lap: the quick one, or the middle of the
 * road, for those who can't see where they are. Or a lane, or somewhere between
 * two of them, by how far it is to the right of the middle.
 */
export function lineAt(
  progress: number,
  which: "quick" | "middle" | number = "quick",
): Point {
  const track = trackInUse() + (isIcy() ? " with ice" : "");
  let all = lines.get(track);
  if (!all) {
    all = {
      quick: findLine(MARGIN),
      middle: findLine(Infinity),
      lanes: lanesInUse().map((lane) => findLine(Infinity, lane)),
    };
    lines.set(track, all);
  }
  if (typeof which !== "number") return pointOn(all[which], progress);
  const lanes = lanesInUse();
  const after = lanes.findIndex((lane) => lane >= which);
  if (after === 0) return pointOn(all.lanes[0], progress);
  if (after < 0) return pointOn(all.lanes.at(-1)!, progress);
  const [from, to] = [lanes[after - 1], lanes[after]];
  return between(
    pointOn(all.lanes[after - 1], progress),
    pointOn(all.lanes[after], progress),
    (which - from) / (to - from),
  );
}

/** The line, but this far to the right of it, as long as there's room. */
export function besideLine(
  progress: number,
  which: Parameters<typeof lineAt>[1],
  shift: number,
): Point {
  const line = lineAt(progress, which);
  if (shift === 0) return line;
  const { aside } = besideTrack(line.x, line.z);
  const { left, right } = roadEdges(progress);
  const to = Math.max(
    Math.min(aside, MARGIN - left),
    Math.min(Math.max(aside, right - MARGIN), aside + shift),
  );
  const side = rightOf(headingAt(progress));
  return {
    ...line,
    x: line.x + side.x * (to - aside),
    z: line.z + side.z * (to - aside),
  };
}

function pointOn(line: Point[], progress: number) {
  const lap = progress / LAP_LENGTH;
  const on = (lap - Math.floor(lap)) * line.length;
  const i = Math.floor(on) % line.length;
  return between(line[i], line[(i + 1) % line.length], on - Math.floor(on));
}

function between(a: Point, b: Point, part: number): Point {
  const mix = (from: number, to: number) => from + (to - from) * part;
  return {
    x: mix(a.x, b.x),
    z: mix(a.z, b.z),
    limit: mix(a.limit, b.limit),
    heading: a.heading + wrap(b.heading - a.heading) * part,
    bend: mix(a.bend, b.bend),
  };
}
