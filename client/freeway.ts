/** The freeway itself. What's round it is in tokyo.ts, the cones in cones.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import {
  COUNTRYSIDE,
  DECK,
  deckAt,
  FREEWAY,
  freewayPlace,
  gapAt,
  GAPS,
  HALF_ROAD,
  halfRoadAt,
  HOLES,
  isClosedOff,
  isRamp,
  PARAPET_HEIGHT,
  parapetsAt,
  STREET,
  WORKS,
} from "../shared/freeway.ts";
import { Boxes, pictures, type Place, Quads, SIGN_FONT } from "./boxes.ts";
import { buildCountryside, POLE_GAP, POLES_FROM } from "./countryside.ts";
import { seeThrough } from "./kit.ts";
import { isMirrored } from "./mirror.ts";
import { DRAWN_NOISE, noisePicture } from "./noise_picture.ts";
import { ROAD_COLORS, scene } from "./scene.ts";
import { buildSideRoads } from "./side_roads.ts";
import { buildTokyo } from "./tokyo.ts";

const LAP = FREEWAY.length;
/** From one slice of the road to the next, more or less. */
const SLICE = 2;
/** From one lamp, or pair of piers, to the next. */
const LAMP_GAP = LAP / Math.round(LAP / 32);
const PIER_GAP = LAP / Math.round(LAP / 30);
const LAMP_HEIGHT = 8.5;
const PARAPET_WIDTH = 0.35;
/** Out of town, it only stands on them when it's this far off the ground. */
const PIERS_FROM = 4;
/** What the road looks like, for its shader. */
const ASPHALT = 0, CONCRETE = 1, PLATES = 2, RAMP = 3, LANE = 4, SLIP = 5;

const CONCRETE_COLOR = 0x8d929c;
const GIRDER = 0x5f7f78;
const RUST = 0x9a5230;
const YELLOW = 0xf2b61c;
const BLACK = 0x1c1e22;
const LAMP_LIGHT = 0xffe0a8;

const offFrom = (at: number, progress: number) =>
  progress - at - LAP * Math.round((progress - at) / LAP);

const at = (progress: number, aside: number, up = 0): Place => {
  const { x, y, z } = freewayPlace({ progress, aside });
  return [x, y + up, z];
};

function lookAt(progress: number) {
  if (
    GAPS.some((g) => {
      const on = offFrom(g.at, progress);
      return on < 0 && on > -g.run;
    })
  ) return RAMP;
  const work = WORKS.find((w) =>
    Math.abs(offFrom(w.at, progress)) < w.length / 2 + w.ramp
  );
  if (!work) {
    if (COUNTRYSIDE.partAt(progress) > 0.5) return LANE;
    const isNarrow = isRamp(progress) || COUNTRYSIDE.has(progress);
    return isNarrow ? SLIP : ASPHALT;
  }
  return (work.left ?? 0) < 0 && (work.right ?? 0) < 0 ? PLATES : CONCRETE;
}

const glsl = (color: number) => {
  const { r, g, b } = new THREE.Color(color);
  return `vec3(${[r, g, b].map((v) => v.toFixed(4)).join(", ")})`;
};

/** extras: how far to the right, how far along, and what it looks like. */
function roadMaterial() {
  const material = new THREE.MeshLambertMaterial();
  material.onBeforeCompile = (shader) => {
    shader.uniforms.noisePicture = { value: noisePicture() };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        attribute vec3 extras;
        varying vec3 vRoad;
        varying vec2 vFlat;`,
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvRoad = extras;\nvFlat = position.xz;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n${DRAWN_NOISE}
        varying vec3 vRoad;
        varying vec2 vFlat;`,
      )
      .replace(
        "#include <color_fragment>",
        `float aside = vRoad.x, along = vRoad.y;
        float rough = clouds(vFlat * 0.35);
        float fine = noise(vFlat * 3.0);
        vec3 road;
        float blur = fwidth(along) + 0.02;
        // A single lane on the ramps, with nothing down the middle.
        float slip = step(4.5, vRoad.z);
        float lane = step(3.5, vRoad.z) - slip;
        if (vRoad.z < 0.5 || vRoad.z > 2.5) {
          road = ${glsl(ROAD_COLORS.asphalt)} *
            (0.68 + 0.2 * rough + 0.1 * fine);
          float edge = 1.0 - smoothstep(0.08, 0.13, abs(abs(aside) - 6.3));
          float dash = (1.0 - smoothstep(0.08, 0.13, abs(aside))) *
            step(mod(along, 12.0), 5.0);
          road = mix(road, vec3(0.82), 0.85 * max(edge, dash * (1.0 - lane - slip)));
          // No overtaking in the mountains.
          float middle = 1.0 - smoothstep(0.08, 0.13, abs(aside));
          road = mix(road, ${glsl(0xd99a2b)}, 0.85 * lane * middle);
          if (vRoad.z > 2.5 && vRoad.z < 3.5) {
            // Arrows up the ramp.
            float arrow = mod(along + abs(aside) * 0.55, 6.0);
            float mark = smoothstep(0.0, blur, arrow) *
              (1.0 - smoothstep(1.6, 1.6 + blur, arrow));
            road = mix(road, ${glsl(YELLOW)},
              0.9 * mark * step(abs(aside), 5.6));
          }
        } else if (vRoad.z < 1.5) {
          // Fresh concrete, in slabs.
          road = ${glsl(ROAD_COLORS.concrete)} *
            (0.75 + 0.25 * rough + 0.08 * fine);
          float joint = min(abs(mod(along + 2.0, 4.0) - 2.0),
            abs(mod(aside + 1.75, 3.5) - 1.75));
          road *= 1.0 - 0.45 * (1.0 - smoothstep(0.03, 0.07 + blur, joint));
        } else {
          // Steel plates.
          vec2 plate = vec2(mod(along, 3.0), mod(aside + 1.9, 1.9));
          road = vec3(0.33, 0.35, 0.38) * (0.75 + 0.5 * rough);
          float gap = min(min(plate.x, 3.0 - plate.x),
            min(plate.y, 1.9 - plate.y));
          road *= 1.0 - 0.6 * (1.0 - smoothstep(0.02, 0.06 + blur, gap));
          float studs = step(0.72, noise(vec2(along, aside) * 5.0));
          road += 0.05 * studs;
        }
        // It has been raining, and the city is reflected in what's left.
        float wet = smoothstep(0.52, 0.68, clouds(vFlat * 0.13 + 4.0));
        road *= 1.0 - 0.35 * wet;
        // Lamps stand on the left, and light up the road below them.
        float lamp = abs(mod(along + ${(LAMP_GAP / 2).toFixed(4)},
          ${LAMP_GAP.toFixed(4)}) - ${(LAMP_GAP / 2).toFixed(4)});
        float pool = exp(-(lamp * lamp / 95.0 +
          (aside + 2.5) * (aside + 2.5) / 75.0)) * (1.0 - lane);
        // Out of town, they're on poles. See countryside.ts.
        float pole = mod(along - ${(POLES_FROM - POLE_GAP / 2).toFixed(1)},
          ${POLE_GAP.toFixed(1)}) - ${(POLE_GAP / 2).toFixed(1)};
        pool += lane * 0.8 * exp(-(pole * pole / 60.0 +
          (aside + 5.0) * (aside + 5.0) / 50.0));
        diffuseColor.rgb = road * (1.0 + vec3(1.9, 1.5, 0.95) * pool);`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        vec3 neon = mix(vec3(0.9, 0.15, 0.5), vec3(0.1, 0.5, 0.9),
          smoothstep(0.4, 0.6, noise(vFlat * 0.045)));
        totalEmissiveRadiance += (1.0 - lane) * wet * (0.07 * neon +
          0.1 * pool * vec3(1.0, 0.8, 0.5));`,
      );
  };
  return material;
}

/** Everywhere that the road is cut across: also right where it ends. */
function cuts() {
  const count = Math.round(LAP / SLICE);
  const ends = [...GAPS, ...HOLES].flatMap((g) => [g.at, g.at + g.length]);
  const even = Array.from({ length: count }, (_, i) => i * LAP / count)
    .filter((p) => ends.every((end) => Math.abs(end - p) > 0.3));
  return [...even, ...ends].sort((a, b) => a - b).concat(LAP);
}

/** From here to there, across the road, without the holes. */
function spansAt(progress: number, isHole: (hole: number) => boolean) {
  const { left, right } = deckAt(progress);
  let spans = [[-left.to, right.to]];
  HOLES.forEach(({ from, to }, i) => {
    if (!isHole(i)) return;
    spans = spans.flatMap(([a, b]) => [[a, Math.min(b, from)], [
      Math.max(a, to),
      b,
    ]]);
  });
  // Even where there's nothing, so that both ends of a slice have as many.
  return spans;
}

function buildRoad() {
  const top = new Quads();
  const sides = new Quads();
  const all = cuts();
  for (let i = 1; i < all.length; i++) {
    const [p, q] = [all[i - 1], all[i]];
    const middle = (p + q) / 2;
    if (gapAt(middle)) continue;
    const isHole = (n: number) => {
      const on = middle - HOLES[n].at;
      return on > 0 && on < HOLES[n].length;
    };
    const look = lookAt(middle);
    const [near, far] = [spansAt(p, isHole), spansAt(q, isHole)];
    near.forEach(([a, b], k) => {
      const [c, d] = far[k];
      if (b - a < 0.01 && d - c < 0.01) return;
      top.add(
        [at(p, b), at(p, a), at(q, c), at(q, d)].reverse() as Corners,
        [
          0,
          0,
          1,
          1,
        ],
        [[d, q], [c, q], [a, p], [b, p]].map((
          [aside, along],
        ) => [aside * HALF_ROAD / halfRoadAt(along), along, look]),
      );
      sides.add([
        at(p, a, -DECK),
        at(p, b, -DECK),
        at(q, d, -DECK),
        at(q, c, -DECK),
      ]);
      sides.add([at(p, a, -DECK), at(q, c, -DECK), at(q, c), at(p, a)]);
      sides.add([at(q, d, -DECK), at(p, b, -DECK), at(p, b), at(q, d)]);
    });
  }
  // Where it's cut off.
  const end = (progress: number, from: number, to: number) =>
    sides.add([
      at(progress, from, -DECK),
      at(progress, to, -DECK),
      at(progress, to),
      at(progress, from),
    ]);
  for (const g of GAPS) {
    end(g.at, -HALF_ROAD, HALF_ROAD);
    end(g.at + g.length, -HALF_ROAD, HALF_ROAD);
  }
  for (const h of HOLES) {
    const from = Math.max(h.from, -HALF_ROAD);
    end(h.at, from, h.to);
    end(h.at + h.length, from, h.to);
  }
  const road = top.build(roadMaterial());
  road.receiveShadow = true;
  return [
    road,
    sides.build(
      new THREE.MeshLambertMaterial({
        ...{ color: CONCRETE_COLOR, side: THREE.DoubleSide },
      }),
    ),
  ];
}
type Corners = [Place, Place, Place, Place];

function buildParapets() {
  const quads = new Quads();
  const metres = Math.ceil(LAP);
  for (const [side, way] of [["left", -1], ["right", 1]] as const) {
    for (let metre = 0; metre < metres; metre++) {
      if (!parapetsAt(metre)[side] || COUNTRYSIDE.has(metre)) continue;
      if (isClosedOff({ progress: metre + 0.5, aside: way })) continue;
      const [p, q] = [metre, Math.min(metre + 1, LAP)];
      const [near, far] = [halfRoadAt(p), halfRoadAt(q)];
      const shape: [out: number, up: number][] = [
        [0, 0],
        [0.1, PARAPET_HEIGHT],
        [PARAPET_WIDTH, PARAPET_HEIGHT],
        [PARAPET_WIDTH, -DECK],
      ];
      for (let i = 1; i < shape.length; i++) {
        const [[a, low], [b, high]] = [shape[i - 1], shape[i]];
        quads.add([
          at(p, way * (near + a), low),
          at(q, way * (far + a), low),
          at(q, way * (far + b), high),
          at(p, way * (near + b), high),
        ]);
      }
    }
  }
  const mesh = quads.build(
    seeThrough(
      new THREE.MeshLambertMaterial({
        ...{ color: CONCRETE_COLOR, side: THREE.DoubleSide },
      }),
    ),
  );
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

/** Piers, lamps, steel bars, cranes, and frames for the signs. */
function buildFrames() {
  const solid = new Boxes();
  const glow = new Boxes();
  const headingAt = (progress: number) => FREEWAY.at(progress).heading;
  for (let i = 0; i < Math.round(LAP / PIER_GAP); i++) {
    const progress = i * PIER_GAP;
    if (gapAt(progress)) continue;
    const [x, y, z] = at(progress, 0);
    const heading = headingAt(progress);
    const under = y - DECK;
    // No wider than the road that's there.
    const { left, right } = deckAt(progress);
    const wide = left.to + right.to - 1.5;
    const ground = COUNTRYSIDE.groundAt(x, z);
    if (COUNTRYSIDE.has(progress) && under - ground < PIERS_FROM) continue;
    const middle = at(progress, (right.to - left.to) / 2, -DECK - 0.75);
    solid.add([wide, 1.5, 2.2], middle, CONCRETE_COLOR, { heading });
    const high = under - 1.5 - ground;
    solid.add([3, high, 2], [x, ground + high / 2, z], CONCRETE_COLOR, {
      heading,
    });
  }
  for (let i = 0; i < Math.round(LAP / LAMP_GAP); i++) {
    const progress = i * LAMP_GAP;
    const heading = headingAt(progress);
    if (!parapetsAt(progress).left) continue;
    if (isClosedOff({ progress, aside: -1 })) continue;
    if (COUNTRYSIDE.partAt(progress) > 0.2) continue;
    const post = (aside: number, up: number) => at(progress, aside, up);
    const foot = -halfRoadAt(progress) - 0.6;
    const pole = [0.16, LAMP_HEIGHT + DECK, 0.16] as Place;
    solid.add(pole, post(foot, (LAMP_HEIGHT - DECK) / 2), GIRDER, { heading });
    solid.add([2.4, 0.12, 0.14], post(foot + 1.1, LAMP_HEIGHT), GIRDER, {
      heading,
    });
    glow.add([1, 0.1, 0.35], post(foot + 2.2, LAMP_HEIGHT - 0.1), LAMP_LIGHT, {
      heading,
    });
  }
  // Reflectors, and stripes on the ends of the parapets.
  for (const [side, way] of [["left", -1], ["right", 1]] as const) {
    for (let metre = 0; metre < LAP; metre++) {
      const here = parapetsAt(metre)[side];
      const heading = headingAt(metre);
      if (here !== parapetsAt(metre + 1)[side]) {
        for (let k = 0; k < 4; k++) {
          const place = at(
            metre + 1,
            way * (halfRoadAt(metre + 1) + 0.2),
            (k + 0.5) * 0.3,
          );
          const color = k % 2 ? BLACK : YELLOW;
          solid.add([0.55, 0.3, 0.5], place, color, { heading });
        }
      }
      if (!here || metre % 8 !== 0) continue;
      if (isClosedOff({ progress: metre, aside: way })) continue;
      glow.add(
        [0.08, 0.14, 0.3],
        at(metre, way * (halfRoadAt(metre) + 0.04), 0.75),
        side === "left" ? 0xffffff : 0xffa030,
        { heading },
      );
    }
  }
  // Steel bars stick out wherever there's more to be built.
  const bar = (progress: number, aside: number, along: number, out: number) => {
    const turn = headingAt(progress) + (out === 0 ? 0 : Math.PI / 2);
    for (const up of [-0.35, -1.1]) {
      const place = at(progress + along * 0.45, aside + out * 0.45, up);
      solid.add([0.07, 0.07, 0.9], place, RUST, { heading: turn });
    }
  };
  for (const { at: from, length } of GAPS) {
    for (let aside = 0.4 - HALF_ROAD; aside < HALF_ROAD; aside += 0.7) {
      bar(from, aside, 1, 0);
      bar(from + length, aside, -1, 0);
    }
  }
  for (const h of HOLES) {
    const first = Math.max(h.from, -HALF_ROAD);
    for (let aside = first + 0.3; aside < h.to; aside += 0.6) {
      bar(h.at, aside, 1, 0);
      bar(h.at + h.length, aside, -1, 0);
    }
    for (let on = 0.5; on < h.length; on += 1) {
      if (first > -HALF_ROAD) bar(h.at + on, h.from, 0, 1);
      bar(h.at + on, h.to, 0, -1);
    }
  }
  for (const w of WORKS) {
    for (let on = -w.length / 2; on <= w.length / 2; on += 1) {
      const { left, right } = deckAt(w.at + on);
      if (w.left) bar(w.at + on, -left.to, 0, -1);
      if (w.right) bar(w.at + on, right.to, 0, 1);
    }
  }
  for (const { at: from, length } of GAPS) {
    addCrane(solid, glow, from + length / 2);
  }
  return { solid, glow };
}

/** How high a crane is above the road, and how far off it stands. */
const CRANE_HEIGHT = 26;
const CRANE_ASIDE = 19;

/** It holds up part of the road that goes into the gap. */
function addCrane(solid: Boxes, glow: Boxes, progress: number) {
  const [x, road, z] = at(progress, CRANE_ASIDE);
  const top = road + CRANE_HEIGHT;
  const [ox, , oz] = at(progress, 0);
  const heading = Math.atan2(ox - x, oz - z);
  const along = (far: number, y: number): Place => [
    x + Math.sin(heading) * far,
    y,
    z + Math.cos(heading) * far,
  ];
  // The mast, and then the arm, both of four bars with more across them.
  const step = 3;
  for (let y = STREET; y < top; y += step) {
    for (const [a, b] of [[-1, -1], [-1, 1], [1, 1], [1, -1]]) {
      const from: Place = [x + a * 0.8, y, z + b * 0.8];
      solid.beam(from, [x + a * 0.8, y + step, z + b * 0.8], 0.18, YELLOW);
      solid.beam(from, [x + b * 0.8, y + step, z - a * 0.8], 0.1, YELLOW);
    }
  }
  const reach = CRANE_ASIDE + 6;
  for (let far = -9; far < reach; far += step) {
    solid.beam(along(far, top), along(far + step, top), 0.3, YELLOW);
    solid.beam(
      along(far, top + 1.6),
      along(far + step, top + 1.6),
      0.2,
      YELLOW,
    );
    solid.beam(along(far, top), along(far + step, top + 1.6), 0.12, YELLOW);
  }
  solid.add([2.2, 2.4, 3], along(-8, top - 0.8), CONCRETE_COLOR, { heading });
  solid.add([1.6, 1.8, 1.6], along(1.6, top - 1), BLACK, { heading });
  const load = road + 13;
  solid.beam(along(CRANE_ASIDE, top), along(CRANE_ASIDE, load), 0.1, BLACK);
  solid.add([7, 0.9, 1.4], along(CRANE_ASIDE, load), GIRDER, {
    heading: heading + 0.5,
  });
  for (const far of [-9, reach]) {
    glow.add([0.6, 0.6, 0.6], along(far, top + 2.2), 0xff3b30);
  }
}

/** Over the road, and what each of them says. */
const GANTRIES = [
  { progress: 20, board: 0 },
  { progress: 150, board: 3 },
  { progress: 318, board: 1 },
  { progress: 690, board: 2 },
  { progress: 852, board: 3 },
  { progress: 1068, board: 1 },
  { progress: 1280, board: 4 },
  { progress: 1374, board: 5 },
  { progress: 2415, board: 6 },
];
const BOARD = { wide: 9, high: 3.1, up: 10 };

function buildGantries(solid: Boxes) {
  const green = (big: string, small: string, route: string) =>
  (
    ctx: CanvasRenderingContext2D,
  ) => {
    ctx.fillStyle = "#0b6b43";
    ctx.fillRect(-300, -102, 600, 204);
    ctx.strokeStyle = ctx.fillStyle = "#f4fff8";
    ctx.lineWidth = 7;
    ctx.strokeRect(-290, -92, 580, 184);
    ctx.font = `900 82px ${SIGN_FONT}`;
    ctx.fillText(big, 50, -26, 420);
    ctx.font = "700 44px sans-serif";
    ctx.fillText(small, 50, 50, 420);
    ctx.fillRect(-268, -52, 104, 104);
    ctx.fillStyle = "#0b6b43";
    ctx.font = "900 62px sans-serif";
    ctx.fillText(route, -216, 4, 90);
  };
  const { texture, part } = pictures(600, 204, [
    green("銀座・渋谷", "Ginza  Shibuya", "C1"),
    green("新宿", "Shinjuku", "4"),
    green("箱崎 合流", "Merge  Hakozaki", "6"),
    (ctx) => {
      ctx.fillStyle = "#15120c";
      ctx.fillRect(-300, -102, 600, 204);
      ctx.fillStyle = "#ffa51f";
      ctx.font = `900 92px ${SIGN_FONT}`;
      ctx.fillText("この先 道路なし", 0, -34, 570);
      ctx.font = "900 62px sans-serif";
      ctx.fillText("NO ROAD - JUMP!", 0, 54, 540);
    },
    (ctx) => {
      ctx.fillStyle = "#15120c";
      ctx.fillRect(-300, -102, 600, 204);
      ctx.fillStyle = "#ff5a3c";
      ctx.font = `900 88px ${SIGN_FONT}`;
      ctx.fillText("本線 通行止", 0, -34, 570);
      ctx.font = "900 54px sans-serif";
      ctx.fillText("FREEWAY CLOSED - EXIT", 0, 54, 560);
    },
    (ctx) => {
      ctx.fillStyle = "#0b6b43";
      ctx.fillRect(-300, -102, 600, 204);
      ctx.strokeStyle = ctx.fillStyle = "#f4fff8";
      ctx.lineWidth = 7;
      ctx.strokeRect(-290, -92, 580, 184);
      // The arrow points the way it goes, also when everything is mirrored.
      const way = isMirrored() ? -1 : 1;
      ctx.font = `900 82px ${SIGN_FONT}`;
      ctx.fillText("出口 白熊村", -60 * way, -26, 420);
      ctx.font = "700 44px sans-serif";
      ctx.fillText("EXIT  Shirokuma", -60 * way, 50, 420);
      ctx.lineWidth = 24;
      ctx.beginPath();
      ctx.moveTo(180 * way, 45);
      ctx.lineTo(255 * way, -40);
      ctx.moveTo(195 * way, -45);
      ctx.lineTo(260 * way, -45);
      ctx.lineTo(260 * way, 20);
      ctx.stroke();
    },
    green("東京方面 入口", "Tokyo  Entrance", "C1"),
  ]);
  const boards = new Quads();
  const { wide, high, up } = BOARD;
  for (const { progress, board } of GANTRIES) {
    const { heading } = FREEWAY.at(progress);
    const post = halfRoadAt(progress) + 0.9;
    for (const aside of [-post, post]) {
      const pole = up + high / 2 + DECK;
      solid.add(
        [0.35, pole, 0.35],
        at(progress, aside, pole / 2 - DECK),
        GIRDER,
        { heading },
      );
    }
    for (const y of [up - 1, up + 1]) {
      solid.add([2 * post, 0.25, 0.25], at(progress, 0, y), GIRDER, {
        heading,
      });
    }
    solid.add([wide + 0.2, high + 0.2, 0.15], at(progress, 0, up), BLACK, {
      heading,
    });
    boards.add([
      at(progress - 0.15, -wide / 2, up - high / 2),
      at(progress - 0.15, wide / 2, up - high / 2),
      at(progress - 0.15, wide / 2, up + high / 2),
      at(progress - 0.15, -wide / 2, up + high / 2),
    ], part(board));
  }
  return boards.build(
    seeThrough(new THREE.MeshBasicMaterial({ map: texture })),
  );
}

function build() {
  const { solid, glow } = buildFrames();
  const boards = buildGantries(solid);
  const sideRoads = buildSideRoads(
    ...[solid, glow, roadMaterial(), CONCRETE_COLOR] as const,
  );
  const frames = solid.build(seeThrough(new THREE.MeshLambertMaterial()));
  frames.castShadow = true;
  return new THREE.Group().add(
    ...buildRoad(),
    buildParapets(),
    frames,
    glow.build(new THREE.MeshBasicMaterial()),
    boards,
    ...sideRoads,
    ...buildTokyo(),
    ...buildCountryside(),
  );
}

let freeway: THREE.Group | null = null;
export function showFreeway(isShown: boolean) {
  if (isShown && !freeway) {
    freeway = build();
    scene.add(freeway);
  }
  if (freeway) freeway.visible = isShown;
}
