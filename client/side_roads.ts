/** The closed roads beside the freeway: see shared/side_road.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import {
  DECK,
  FREEWAY,
  freewayPlace,
  HALF_ROAD,
  PARAPET_HEIGHT,
  SIDE_ROADS,
  STREET,
} from "../shared/freeway.ts";
import { SIDE_HALF, type SideRoad } from "../shared/side_road.ts";
import { Boxes, pictures, type Place, Quads, SIGN_FONT } from "./boxes.ts";
import { seeThrough } from "./kit.ts";

const SLICE = 2;
const PIER_GAP = 30;
const LAMP_GAP = 36;
const LAMP_HEIGHT = 7;
/** Of the blocks that are in the way. */
const BLOCK = { long: 1.6, gap: 1.75, wide: 0.55 };
/** The board: how far along it stands, and how high above the road it is. */
const BOARD = { along: 27, wide: 6, high: 2.4, up: 3.6 };
const TRUCK_ALONG = 50;

const RED = 0xd8281e;
const WHITE = 0xf1f2ee;
const YELLOW = 0xf2b61c;
const BLACK = 0x1c1e22;
const RUST = 0x9a5230;
const AMBER = 0xffa51f;
const LAMP_LIGHT = 0xffe0a8;

const at = (road: SideRoad, along: number, out: number, up = 0): Place => {
  const { x, y, z } = road.place({ along, out });
  return [x, y + up, z];
};

type Corners = [Place, Place, Place, Place];
/** All the way along it, from this far out to that far, as flat pieces. */
function strip(
  quads: Quads,
  road: SideRoad,
  [a, low]: [out: (along: number) => number, up: number],
  [b, high]: [out: (along: number) => number, up: number],
  from = 0,
  look?: number,
) {
  const count = Math.round((road.length - from) / SLICE);
  for (let i = 0; i < count; i++) {
    const [p, q] = [i, i + 1].map((n) =>
      from + (road.length - from) * n / count
    );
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
      // The shader draws the lines for a road that's twice as wide.
      look === undefined
        ? undefined
        : spots.map(([out, along]) => [out * 1.9, along, look]),
    );
  }
}

/** Blocks in red and white where the parapet would be, with lamps on some. */
function addBlocks(solid: Boxes, glow: Boxes, road: SideRoad) {
  const way = road.side === "right" ? 1 : -1;
  for (let i = 0; i * BLOCK.gap < road.mouth + BLOCK.gap; i++) {
    const progress = road.at + road.way * (i * BLOCK.gap);
    const aside = way * (HALF_ROAD + BLOCK.wide / 2);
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
function addTruck(solid: Boxes, glow: Boxes, road: SideRoad) {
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

function addFrames(solid: Boxes, glow: Boxes, road: SideRoad, color: number) {
  // The first one stands where it's clear of the freeway's own.
  for (let along = 60; along < road.length; along += PIER_GAP) {
    const heading = road.headingAt(along);
    const [x, y, z] = at(road, along, 0);
    const high = y - DECK - STREET;
    solid.add([2 * SIDE_HALF - 1, 1, 1.8], [x, y - DECK - 0.5, z], color, {
      heading,
    });
    solid.add([2, high, 1.6], [x, STREET + high / 2, z], color, { heading });
  }
  for (let along = 60; along < road.length; along += LAMP_GAP) {
    const heading = road.headingAt(along);
    const post = (out: number, up: number) => at(road, along, out, up);
    solid.add(
      [0.14, LAMP_HEIGHT, 0.14],
      post(SIDE_HALF + 0.4, LAMP_HEIGHT / 2),
      0x5f7f78,
      { heading },
    );
    solid.add([1.7, 0.1, 0.12], post(SIDE_HALF - 0.4, LAMP_HEIGHT), 0x5f7f78, {
      heading,
    });
    glow.add(
      [0.8, 0.1, 0.3],
      post(SIDE_HALF - 1, LAMP_HEIGHT - 0.1),
      LAMP_LIGHT,
      {
        heading,
      },
    );
  }
  if (!road.isCutOff) return;
  const heading = road.headingAt(road.length);
  for (let out = 0.3 - SIDE_HALF; out < SIDE_HALF; out += 0.6) {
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

/** Faces those who come round the freeway. */
function addBoard(
  boards: Quads,
  solid: Boxes,
  road: SideRoad,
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
  const outer = () => SIDE_HALF;
  const inner = () => -SIDE_HALF;
  for (const road of SIDE_ROADS) {
    const edge = (along: number) => road.innerAt(along);
    strip(top, road, [edge, 0], [outer, 0], 0, 0);
    strip(sides, road, [edge, -DECK], [outer, -DECK]);
    const walls = [[outer, 1, 0], [inner, -1, road.clear]] as const;
    for (const [side, way, from] of walls) {
      const back = () => side() + way * 0.35;
      strip(sides, road, [side, 0], [side, PARAPET_HEIGHT], from);
      strip(sides, road, [side, PARAPET_HEIGHT], [back, PARAPET_HEIGHT], from);
      strip(sides, road, [back, PARAPET_HEIGHT], [back, -DECK], from);
    }
    const [a, b] = [-SIDE_HALF, SIDE_HALF];
    sides.add([
      at(road, road.length, a, -DECK),
      at(road, road.length, b, -DECK),
      at(road, road.length, b),
      at(road, road.length, a),
    ]);
    addBlocks(solid, glow, road);
    addTruck(solid, glow, road);
    addFrames(solid, glow, road, concrete);
    addBoard(boards, solid, road, part(0));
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
