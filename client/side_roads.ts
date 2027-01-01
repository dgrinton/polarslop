/** The closed roads beside the freeway: see shared/side_road.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import {
  BYPASS,
  CLOSED_ROADS,
  type ClosedRoad,
  DECK,
  FREEWAY,
  freewayPlace,
  HALF_ROAD,
  halfRoadAt,
  PARAPET_HEIGHT,
  STREET,
} from "../shared/freeway.ts";
import { Boxes, pictures, type Place, Quads, SIGN_FONT } from "./boxes.ts";
import { seeThrough } from "./kit.ts";

const SLICE = 2;
/** Lines are a bit nearer to the edges than on the freeway. */
const LINES = 0.95;
const PIER_GAP = 30;
const LAMP_GAP = 36;
const LAMP_HEIGHT = 7;
/** Of the blocks that are in the way. */
const BLOCK = { long: 1.6, gap: 1.75, wide: 0.55 };
/** The board: how far along it stands, and how high above the road it is. */
const BOARD = { along: 27, wide: 6, high: 2.4, up: 3.6 };
/** The one across the closed freeway is bigger. */
const BIG_BOARD = { along: 36, wide: 11, high: 4.4, up: 5 };
const TRUCK_ALONG = 50;

const RED = 0xd8281e;
const WHITE = 0xf1f2ee;
const YELLOW = 0xf2b61c;
const BLACK = 0x1c1e22;
const RUST = 0x9a5230;
const AMBER = 0xffa51f;
const LAMP_LIGHT = 0xffe0a8;

const at = (road: ClosedRoad, along: number, out: number, up = 0): Place => {
  const { x, y, z } = road.place({ along, out });
  return [x, y + up, z];
};

type Corners = [Place, Place, Place, Place];
/** All the way along it, from this far out to that far, as flat pieces. */
function strip(
  quads: Quads,
  road: ClosedRoad,
  [a, low]: [out: (along: number) => number, up: number],
  [b, high]: [out: (along: number) => number, up: number],
  from = 0,
  look?: number,
  to = road.length,
) {
  const count = Math.round((to - from) / SLICE);
  for (let i = 0; i < count; i++) {
    const [p, q] = [i, i + 1].map((n) => from + (to - from) * n / count);
    const spots = [[a(p), p, low], [b(p), p, high], [b(q), q, high], [
      a(q),
      q,
      low,
    ]];
    // So that it's seen from above.
    const isRight = (road.side === "right") === (road.way > 0);
    if (!isRight) spots.reverse();
    quads.add(
      spots.map(([out, along, up]) => at(road, along, out, up)) as Corners,
      undefined,
      // The shader draws the lines for a road that's as wide as the freeway.
      look === undefined ? undefined : spots.map((
        [out, along],
      ) => [out * LINES * HALF_ROAD / road.half, along, look]),
    );
  }
}

/** Blocks in red and white where the parapet would be, with lamps on some. */
function addBlocks(solid: Boxes, glow: Boxes, road: ClosedRoad) {
  const way = road.side === "right" ? 1 : -1;
  const all = road.mouths.flatMap(({ from, to }) =>
    Array.from(
      { length: Math.ceil((to - from) / BLOCK.gap) + 1 },
      (_, i) => from + i * BLOCK.gap,
    )
  );
  for (const [i, progress] of all.entries()) {
    const aside = way * (halfRoadAt(progress) + BLOCK.wide / 2);
    const { x, y, z } = freewayPlace({ progress, aside });
    const { heading, slope } = FREEWAY.at(progress);
    const tilt = { heading, pitch: -Math.atan(slope) };
    const color = i % 2 ? WHITE : RED;
    const { wide, long } = BLOCK;
    solid.add([wide, 0.3, long], [x, y + 0.15, z], color, tilt);
    const high = PARAPET_HEIGHT - 0.3;
    solid.add(
      [wide * 0.65, high, long],
      [x, y + 0.3 + high / 2, z],
      color,
      tilt,
    );
    if (i % 3 === 0) {
      const top = y + PARAPET_HEIGHT + 0.13;
      glow.add([0.24, 0.24, 0.24], [x, top, z], AMBER, { heading });
    }
  }
}

/** Left behind by those who work there. */
function addTruck(solid: Boxes, glow: Boxes, road: ClosedRoad) {
  const heading = road.headingAt(TRUCK_ALONG);
  const part = (
    size: Place,
    along: number,
    out: number,
    up: number,
    color: number,
    boxes = solid,
  ) =>
    boxes.add(size, at(road, TRUCK_ALONG + along, out, up), color, { heading });
  part([2.3, 0.3, 6.6], 0, 0.6, 0.9, BLACK);
  part([2.3, 1.9, 1.7], 2.4, 0.6, 1.9, YELLOW);
  part([2.1, 0.7, 1.75], 2.4, 0.6, 2.3, BLACK);
  part([2.4, 1.2, 4.3], -0.9, 0.6, 1.7, YELLOW);
  part([2, 0.5, 3.9], -0.9, 0.6, 2.3, 0x6b5a48);
  for (const along of [-2.2, -1, 2.3]) {
    part([2.5, 0.95, 0.95], along, 0.6, 0.5, BLACK);
  }
  part([1.4, 0.2, 0.3], 2.4, 0.6, 2.95, AMBER, glow);
}

function addFrames(solid: Boxes, glow: Boxes, road: ClosedRoad, color: number) {
  // The first one stands where it's clear of the freeway's own.
  const end = Math.min(road.length, road.clearUntil - 10);
  for (let along = 60; along < end; along += PIER_GAP) {
    const heading = road.headingAt(along);
    const [x, y, z] = at(road, along, 0);
    const high = y - DECK - STREET;
    solid.add([2 * road.half - 1, 1, 1.8], [x, y - DECK - 0.5, z], color, {
      heading,
    });
    solid.add([2, high, 1.6], [x, STREET + high / 2, z], color, { heading });
  }
  for (let along = 60; along < end; along += LAMP_GAP) {
    const heading = road.headingAt(along);
    const post = (out: number, up: number) => at(road, along, out, up);
    solid.add(
      [0.14, LAMP_HEIGHT, 0.14],
      post(road.half + 0.4, LAMP_HEIGHT / 2),
      0x5f7f78,
      { heading },
    );
    solid.add([1.7, 0.1, 0.12], post(road.half - 0.4, LAMP_HEIGHT), 0x5f7f78, {
      heading,
    });
    glow.add(
      [0.8, 0.1, 0.3],
      post(road.half - 1, LAMP_HEIGHT - 0.1),
      LAMP_LIGHT,
      {
        heading,
      },
    );
  }
  if (!road.isCutOff) return;
  const heading = road.headingAt(road.length);
  for (let out = 0.3 - road.half; out < road.half; out += 0.6) {
    for (const up of [-0.35, -1.1]) {
      solid.add([0.07, 0.07, 0.9], at(road, road.length + 0.4, out, up), RUST, {
        heading,
      });
    }
  }
  for (const out of [-2.4, -0.8, 0.8, 2.4]) {
    const place = at(road, road.length - 1, out, 0.6);
    solid.add([1.5, 0.3, 0.1], place, RED, { heading });
    solid.add([0.1, 1.2, 0.1], place, WHITE, { heading });
  }
}

/** Right across the closed freeway, for those who come towards it. */
function addBigBoard(
  boards: Quads,
  solid: Boxes,
  part: [number, number, number, number],
) {
  const { along, wide, high, up } = BIG_BOARD;
  const heading = BYPASS.headingAt(along);
  const place = (left: number, y: number, back = 0) =>
    at(BYPASS, along - back, left, y);
  const tall = up + high / 2;
  for (const left of [-wide / 3, wide / 3]) {
    solid.add([0.3, tall, 0.3], place(left, tall / 2), BLACK, { heading });
  }
  solid.add([wide + 0.3, high + 0.3, 0.14], place(0, up), BLACK, { heading });
  boards.add([
    place(wide / 2, up - high / 2, 0.14),
    place(-wide / 2, up - high / 2, 0.14),
    place(-wide / 2, up + high / 2, 0.14),
    place(wide / 2, up + high / 2, 0.14),
  ], part);
}

/** Faces those who come round the freeway. */
function addBoard(
  boards: Quads,
  solid: Boxes,
  road: ClosedRoad,
  part: [number, number, number, number],
) {
  const { along, wide, high, up } = BOARD;
  const middle = road.place({ along, out: 1 });
  const { progress, aside } = FREEWAY.beside(middle.x, middle.z);
  const { heading } = FREEWAY.at(progress);
  const place = (right: number, y: number, back = 0): Place => {
    const { x, z } = freewayPlace({
      progress: progress - back,
      aside: aside + right,
    });
    return [x, middle.y + y, z];
  };
  // Clear of the cars, so that none of it hangs over the freeway.
  const way = Math.sign(aside);
  const shift = way * Math.max(0, HALF_ROAD + 0.8 + wide / 2 - Math.abs(aside));
  for (const right of [-wide / 3, wide / 3]) {
    const tall = up + high / 2;
    solid.add([0.2, tall, 0.2], place(shift + right, tall / 2), BLACK, {
      heading,
    });
  }
  solid.add([wide + 0.2, high + 0.2, 0.12], place(shift, up), BLACK, {
    heading,
  });
  const [left, right] = [shift - wide / 2, shift + wide / 2];
  boards.add([
    place(left, up - high / 2, 0.12),
    place(right, up - high / 2, 0.12),
    place(right, up + high / 2, 0.12),
    place(left, up + high / 2, 0.12),
  ], part);
}

const boardPictures = () =>
  pictures(600, 240, [(ctx) => {
    ctx.fillStyle = "#c81e1e";
    ctx.fillRect(-300, -120, 600, 240);
    ctx.strokeStyle = ctx.fillStyle = "#ffffff";
    ctx.lineWidth = 10;
    ctx.strokeRect(-286, -106, 572, 212);
    ctx.font = `900 112px ${SIGN_FONT}`;
    ctx.fillText("通行止", 0, -30, 540);
    ctx.font = "900 54px sans-serif";
    ctx.fillText("ROAD CLOSED", 0, 62, 520);
  }]);

/** Made of the same as the freeway. Its boxes are drawn with the others. */
export function buildSideRoads(
  solid: Boxes,
  glow: Boxes,
  roadMaterial: THREE.Material,
  concrete: number,
) {
  const top = new Quads();
  const sides = new Quads();
  const boards = new Quads();
  const { texture, part } = boardPictures();
  for (const road of CLOSED_ROADS) {
    const outer = () => road.half;
    const inner = () => -road.half;
    const edge = (along: number) => road.innerAt(along);
    strip(top, road, [edge, 0], [outer, 0], 0, 0);
    strip(sides, road, [edge, -DECK], [outer, -DECK]);
    const walls = [[outer, 1, 0], [inner, -1, road.clear]] as const;
    for (const [side, way, from] of walls) {
      const back = () => side() + way * 0.35;
      const to = way < 0 ? Math.min(road.length, road.clearUntil) : undefined;
      const high = PARAPET_HEIGHT;
      strip(sides, road, [side, 0], [side, high], from, undefined, to);
      strip(sides, road, [side, high], [back, high], from, undefined, to);
      strip(sides, road, [back, high], [back, -DECK], from, undefined, to);
    }
    if (road !== BYPASS) {
      const [a, b] = [-road.half, road.half];
      sides.add([
        at(road, road.length, a, -DECK),
        at(road, road.length, b, -DECK),
        at(road, road.length, b),
        at(road, road.length, a),
      ]);
    }
    addBlocks(solid, glow, road);
    addTruck(solid, glow, road);
    addFrames(solid, glow, road, concrete);
    if (road === BYPASS) addBigBoard(boards, solid, part(0));
    else addBoard(boards, solid, road, part(0));
  }
  const road = top.build(roadMaterial);
  road.receiveShadow = true;
  const concreteMaterial = new THREE.MeshLambertMaterial({
    ...{ color: concrete, side: THREE.DoubleSide },
  });
  const walls = sides.build(seeThrough(concreteMaterial));
  walls.receiveShadow = true;
  const signs = boards.build(
    seeThrough(new THREE.MeshBasicMaterial({ map: texture })),
  );
  return [road, walls, signs];
}
