/** The city round the freeway, at night. */
// @ts-types="@types/three"
import * as THREE from "three";
import { FREEWAY, SIDE_ROADS, STREET } from "../shared/freeway.ts";
import {
  Boxes,
  luck,
  pictures,
  type Place,
  Quads,
  SIGN_FONT,
} from "./boxes.ts";
import { seeThrough } from "./kit.ts";
import {
  neonMaterial,
  SCREEN_SHAPE,
  Screens,
  TICKER_HEIGHT,
} from "./screens.ts";
import { NOT_REFLECTED } from "./scene.ts";

/** Streets go both ways, this far apart. The rest is in blocks of four lots. */
const BLOCK = 54;
const STREET_WIDTH = 13;
const LOT = (BLOCK - STREET_WIDTH) / 2;
/** How far the city goes: this many blocks either way from the middle. */
const BLOCKS = 10;
/** From the middle of the freeway to the middle of a lot, at least. */
const CLEAR = 25;
/** The same for a closed road. */
const SIDE_CLEAR = 20;
/** Houses near the road are at least this high, and these at most this much. */
const LOWEST = 5;
const ABOVE_ROAD = 14;
/** Nearer than this, they aren't much higher than the road. */
const LOW_UNTIL = 38;
const MIDDLING_UNTIL = 75;

/** How many houses by the road have a screen, and of those further off. */
const WITH_SCREEN = 0.45;
const FAR_WITH_SCREEN = 0.15;
/** Above and below a screen. */
const SCREEN_ROOM = 2;

/** Where the tower is, how high, and how far its feet are from its middle. */
const TOWER = { x: 32, z: -30, height: 128, foot: 20 };

const WALLS = [0x6a6f80, 0x7a7480, 0x565d70, 0x80776f, 0x4c5266, 0x6e6478];
const ROOF = 0x4a4e5c;
const STEEL = 0x8b93a0;
const RED = 0xff3b30;

/** For the traffic and the signs, in seconds. */
const time = { value: 0 };
export function updateTokyo(dt: number) {
  time.value = (time.value + dt) % 1000;
}

const GLSL_LUCK = `
  float luck(vec2 at) {
    return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453);
  }`;

/** Add to what a material's shader draws, given where in the world that is. */
function lit(material: THREE.MeshLambertMaterial, glow: string) {
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vSpot;\nvarying vec3 vFacing;",
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vFacing = normal;
        #ifdef USE_INSTANCING
          vSpot = (instanceMatrix * vec4(position, 1.0)).xyz;
        #else
          vSpot = position;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float time;
        varying vec3 vSpot;
        varying vec3 vFacing;
        ${GLSL_LUCK}`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>\n${glow}`,
      );
  };
  return material;
}

/** Asphalt with pavements, lines down the middle, and cars going by. */
function buildStreets() {
  const size = 1800;
  const material = lit(
    new THREE.MeshLambertMaterial({ color: 0x2c303c }),
    `
    vec2 block = mod(vSpot.xz + ${(BLOCK / 2).toFixed(1)}, ${
      BLOCK.toFixed(1)
    }) - ${(BLOCK / 2).toFixed(1)};
    vec2 row = floor(vSpot.xz / ${BLOCK.toFixed(1)} + 0.5);
    float half_ = ${(STREET_WIDTH / 2).toFixed(2)};
    vec2 street = 1.0 - smoothstep(half_ - 0.1, half_ + 0.1, abs(block));
    float paved = 1.0 - max(street.x, street.y);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.16, 0.19), paved);
    for (int i = 0; i < 2; i++) {
      // Streets along z, and then those along x.
      float across = i == 0 ? block.x : block.y;
      float along = i == 0 ? vSpot.z : vSpot.x;
      float line = i == 0 ? row.x : row.y;
      float on = i == 0 ? street.x : street.y;
      float crossing = i == 0 ? street.y : street.x;
      float dash = step(fract(along / 6.0), 0.5) *
        (1.0 - smoothstep(0.08, 0.16, abs(across)));
      float zebra = step(0.5, fract(across / 1.1)) *
        step(half_ + 0.8, abs(i == 0 ? block.y : block.x)) *
        step(abs(i == 0 ? block.y : block.x), half_ + 3.4);
      totalEmissiveRadiance += on * (1.0 - crossing) * 0.16 *
        max(dash, zebra) * vec3(1.0, 0.95, 0.85);
      // They keep to the left.
      float way = sign(across) * (i == 0 ? 1.0 : -1.0);
      float go = along * way / 23.0 + time * 0.45 + luck(vec2(line, way));
      float car = floor(go);
      float from = (fract(go) - 0.5) * 23.0;
      float lane = abs(across) - 2.9;
      float there = step(0.45, luck(vec2(car, line * 3.1 + way)));
      float lamps = exp(-9.0 * pow(abs(lane) - 0.65, 2.0));
      float front = exp(-3.0 * pow(from + 2.0, 2.0)) +
        0.22 * smoothstep(-9.0, -2.0, from) * step(from, -2.0);
      float back = exp(-5.0 * pow(from - 2.0, 2.0));
      totalEmissiveRadiance += on * there * lamps * (front *
        vec3(1.0, 0.9, 0.65) + back * vec3(1.0, 0.08, 0.05));
    }
    // Light from the shops falls on the pavement.
    float shops = luck(floor(vSpot.xz / 9.0));
    totalEmissiveRadiance += paved * 0.035 * shops * mix(
      vec3(1.0, 0.45, 0.7), vec3(0.4, 0.75, 1.0),
      luck(floor(vSpot.xz / 9.0) + 7.0));`,
  );
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2)
      .translate(0, STREET, 0),
    material,
  );
  mesh.layers.set(NOT_REFLECTED);
  // Most of it is hidden.
  mesh.renderOrder = 1;
  return mesh;
}

const WINDOWS = `
  if (abs(vFacing.y) < 0.5) {
    float u = abs(vFacing.x) > 0.5 ? vSpot.z : vSpot.x;
    float v = vSpot.y - float(${STREET});
    vec2 pane = vec2(u / 2.7, v / 3.3);
    vec2 cell = floor(pane);
    vec2 in_ = fract(pane);
    float who = luck(floor(vSpot.xz / ${LOT.toFixed(1)}) + vFacing.xz);
    vec2 blur = fwidth(pane);
    vec2 side = smoothstep(vec2(0.14, 0.25) - blur, vec2(0.14, 0.25) + blur, in_)
      * (1.0 - smoothstep(vec2(0.86, 0.8) - blur, vec2(0.86, 0.8) + blur, in_));
    // Whole floors are lit in offices.
    float chance = luck(cell + 17.0 * who);
    float floor_ = luck(vec2(cell.y, who * 91.0));
    float isLit = step(0.62, who > 0.5 ? mix(chance, floor_, 0.7) : chance);
    float mask = mix(side.x * side.y * isLit, 0.16,
      smoothstep(0.35, 0.9, max(blur.x, blur.y)));
    vec3 tint = mix(vec3(1.0, 0.72, 0.38), vec3(0.7, 0.86, 1.0),
      step(0.55, luck(vec2(who, 3.0)) * 0.7 + 0.3 * luck(cell)));
    totalEmissiveRadiance += mask * tint * (0.45 + 0.5 * chance);
    diffuseColor.rgb *= 1.0 - 0.45 * side.x * side.y;
    // Shops on the ground floor.
    float shop = step(v, 3.6) * step(0.6, v);
    totalEmissiveRadiance += shop * 0.55 * mix(vec3(1.0, 0.5, 0.75),
      vec3(1.0, 0.85, 0.5), luck(vec2(floor(u / 6.0), who)));
  }`;

/** In the order that they're in the picture: colour behind, and of the text. */
const NEON = [
  ["ラーメン", "#c81e1e", "#fff3c4"],
  ["カラオケ", "#5b1fa8", "#8ff6ff"],
  ["居酒屋", "#1a1a1a", "#ff8a2a"],
  ["薬局", "#0d7a45", "#ffffff"],
  ["寿司", "#f4f0e0", "#b81818"],
  ["ホテル", "#12306e", "#ffd1ec"],
  ["ゲーム", "#e0217a", "#ffffff"],
  ["白熊酒場", "#1487a8", "#ffffff"],
] as const;
const BILLBOARDS = [
  ["POLAR SLOP", "ポーラースロップ", "#17324a", "#f2f6f8"],
  ["WALRUS TYRES", "セイウチタイヤ", "#e8b02c", "#1c1c1c"],
  ["YETI FUEL", "イエティ燃料", "#b8342c", "#ffffff"],
  ["MOOSE INSURANCE", "ヘラジカ保険", "#2c6b46", "#f4f0dc"],
  ["PENGUIN COLA", "ペンギンコーラ", "#d81e5b", "#ffffff"],
] as const;

function neonPictures() {
  return pictures(
    128,
    512,
    NEON.map(([text, back, front]) => (ctx) => {
      ctx.fillStyle = back;
      ctx.fillRect(-64, -256, 128, 512);
      ctx.strokeStyle = ctx.fillStyle = front;
      ctx.lineWidth = 6;
      ctx.strokeRect(-56, -248, 112, 496);
      const gap = Math.min(150, 470 / text.length);
      ctx.font = `900 ${Math.min(96, gap * 0.9)}px ${SIGN_FONT}`;
      [...text].forEach((letter, i) => {
        // Long vowels are drawn upright when they're written downwards.
        const y = (i - (text.length - 1) / 2) * gap;
        ctx.save();
        ctx.translate(0, y);
        if (letter === "ー") ctx.rotate(Math.PI / 2);
        ctx.fillText(letter, 0, 0);
        ctx.restore();
      });
    }),
  );
}

function billboardPictures() {
  return pictures(
    512,
    256,
    BILLBOARDS.map(([text, japanese, back, front]) => (ctx) => {
      ctx.fillStyle = back;
      ctx.fillRect(-256, -128, 512, 256);
      ctx.fillStyle = front;
      ctx.font = `900 74px ${SIGN_FONT}`;
      ctx.fillText(japanese, 0, -34, 470);
      ctx.font = `900 58px sans-serif`;
      ctx.fillText(text, 0, 58, 450);
    }),
  );
}

/** A steel tower in orange and white, lit up, with two decks. */
function addTower(lights: Boxes) {
  const { x, z, height, foot } = TOWER;
  const levels = 13;
  const wide = (part: number) => foot * (1 - part) ** 1.9 + 0.9;
  const corner = (level: number, i: number): Place => {
    const part = level / levels;
    const far = wide(part);
    const [sx, sz] = [[-1, -1], [-1, 1], [1, 1], [1, -1]][i % 4];
    return [x + sx * far, STREET + part * height, z + sz * far];
  };
  for (let level = 0; level < levels; level++) {
    const color = Math.floor(level / 2) % 2 ? 0xffe2c8 : 0xff6a24;
    for (let i = 0; i < 4; i++) {
      const thick = 0.35 + 1.1 * (1 - level / levels);
      lights.beam(corner(level, i), corner(level + 1, i), thick, color);
      lights.beam(corner(level, i), corner(level + 1, i + 1), 0.3, color);
      lights.beam(corner(level, i + 1), corner(level + 1, i), 0.3, color);
      lights.beam(corner(level + 1, i), corner(level + 1, i + 1), 0.4, color);
    }
  }
  const deck = (part: number, high: number) => {
    const size = 2 * wide(part) + 3;
    const y = STREET + part * height;
    lights.add([size, high, size], [x, y, z], 0x5a4a58);
    lights.add([size + 0.2, high * 0.4, size + 0.2], [x, y, z], 0xfff0c0);
  };
  deck(0.4, 6);
  deck(0.7, 4);
  lights.add([0.8, 16, 0.8], [x, STREET + height + 7, z], 0xffe2c8);
  lights.add([1.4, 1.4, 1.4], [x, STREET + height + 15, z], RED);
}

export function buildTokyo() {
  const houses = new Boxes();
  const roofs = new Boxes();
  const lights = new Boxes();
  const neon = new Quads();
  const screens = new Screens();
  const billboards = new Quads();
  const neons = neonPictures();
  const adverts = billboardPictures();
  let count = 0;
  for (let i = -2 * BLOCKS; i < 2 * BLOCKS; i++) {
    for (let j = -2 * BLOCKS; j < 2 * BLOCKS; j++) {
      // Two lots between one street and the next.
      const middle = (n: number) =>
        Math.floor(n / 2) * BLOCK + STREET_WIDTH / 2 +
        (n - 2 * Math.floor(n / 2) + 0.5) * LOT;
      const [x, z] = [middle(i), middle(j)];
      if (Math.hypot(x - TOWER.x, z - TOWER.z) < TOWER.foot + 20) continue;
      const { progress, aside } = FREEWAY.beside(x, z);
      const far = Math.abs(aside);
      if (far < CLEAR) continue;
      const isInWay = SIDE_ROADS.some((road) => {
        const spot = road.beside(x, z);
        return spot && Math.abs(spot.out) < SIDE_CLEAR &&
          spot.along < road.length + SIDE_CLEAR;
      });
      if (isInWay) continue;
      const near = FREEWAY.at(progress);
      const a = luck(i, j, 1), b = luck(i, j, 2), c = luck(i, j, 3);
      const height = far < LOW_UNTIL
        ? Math.max(LOWEST + 3 * a, near.y - STREET - 9 + 11 * a)
        : far < MIDDLING_UNTIL
        ? Math.min(16 + 24 * a * a, near.y - STREET + ABOVE_ROAD)
        : 18 + 36 * a + (b > 0.88 ? 30 + 40 * c : 0);
      const wide = LOT - 1.5 - 3 * b, long = LOT - 1.5 - 3 * c;
      const top = STREET + height;
      const wall = WALLS[Math.floor(c * WALLS.length)];
      houses.add([wide, height, long], [x, STREET + height / 2, z], wall);
      // A ledge round the roof, and what's on it.
      for (const side of [-1, 1]) {
        roofs.add([wide, 0.7, 0.3], [x, top, z + side * long / 2], ROOF);
        roofs.add([0.3, 0.7, long], [x + side * wide / 2, top, z], ROOF);
      }
      for (let k = 0; k < 4; k++) {
        const [u, v] = [luck(i, j, 4 + k) - 0.5, luck(i, j, 9 + k) - 0.5];
        roofs.add(
          [1.5 + 2 * luck(k, i, j), 1.3 + k % 2, 1.5 + 1.5 * luck(k, j, i)],
          [x + u * wide * 0.7, top + 0.6, z + v * long * 0.7],
          k % 3 ? STEEL : ROOF,
        );
      }
      if (height > 60) lights.add([0.7, 0.7, 0.7], [x, top + 2.2, z], RED);
      if (far > 110) continue;
      // On whichever wall faces the cars that come towards it.
      const back: Place = [-Math.sin(near.heading), 0, -Math.cos(near.heading)];
      const isAlongX = Math.abs(back[0]) > Math.abs(back[2]);
      const way = Math.sign(isAlongX ? back[0] : back[2]);
      const [nx, nz] = isAlongX ? [way, 0] : [0, way];
      // To the right, when looking at it.
      const [rx, rz] = [nz, -nx];
      const out = (isAlongX ? wide : long) / 2;
      const across = (isAlongX ? long : wide) / 2;
      const corners = (
        off: number,
        half: number,
        low: number,
        high: number,
        stand: number,
      ): [Place, Place, Place, Place] => {
        const at = (s: number, y: number): Place => [
          x + nx * (out + stand) + rx * (off + s * half),
          y,
          z + nz * (out + stand) + rz * (off + s * half),
        ];
        return [at(-1, low), at(1, low), at(1, high), at(-1, high)];
      };
      count++;
      const screenHigh = Math.min(
        height - 2 * SCREEN_ROOM - TICKER_HEIGHT,
        2 * (across - 0.7) / SCREEN_SHAPE,
      );
      const isNear = far < LOW_UNTIL;
      const isShowing = screenHigh > 4 &&
        luck(i, j, 20) < (isNear ? WITH_SCREEN : FAR_WITH_SCREEN);
      if (isShowing) {
        const half = screenHigh * SCREEN_SHAPE / 2;
        const high = top - SCREEN_ROOM - TICKER_HEIGHT / 2;
        screens.addScreen(corners(0, half, high - screenHigh, high, 0.3));
        const [thick, size] = [0.28, 2 * half + 0.6];
        roofs.add(
          isAlongX
            ? [thick, screenHigh + 0.6, size]
            : [size, screenHigh + 0.6, thick],
          [x + nx * (out + 0.1), high - screenHigh / 2, z + nz * (out + 0.1)],
          0x14151c,
        );
      }
      if (isNear && (isShowing || b <= 0.35)) {
        const low = top - TICKER_HEIGHT - 0.2;
        const line = corners(0, across, low, low + TICKER_HEIGHT, 0.2);
        screens.addTicker(line, 2 * across);
      }
      if (b > 0.35 && !isShowing) {
        const high = Math.min(8, height - 5);
        const off = (c > 0.5 ? 1 : -1) * (across - 1.6);
        const id = [count, 0, 0];
        neon.add(
          corners(off, high / 8, top - 0.5 - high, top - 0.5, 0.25),
          neons.part(count % NEON.length),
          [id, id, id, id],
        );
      }
      if (c > 0.72) {
        const part = adverts.part(count % BILLBOARDS.length);
        billboards.add(corners(0, 6, top + 1, top + 7, -0.4), part);
        roofs.add(
          isAlongX ? [0.5, 6.2, 12.2] : [12.2, 6.2, 0.5],
          [x + nx * (out - 0.7), top + 4, z + nz * (out - 0.7)],
          ROOF,
        );
      }
    }
  }
  addTower(lights);
  const glowing = (map: THREE.Texture) =>
    seeThrough(new THREE.MeshBasicMaterial({ map }));
  const solid = new THREE.MeshLambertMaterial();
  return [
    houses.build(lit(seeThrough(new THREE.MeshLambertMaterial()), WINDOWS)),
    roofs.build(seeThrough(solid)),
    lights.build(new THREE.MeshBasicMaterial()),
    neon.build(neonMaterial(neons.texture, time)),
    ...screens.build(time),
    billboards.build(glowing(adverts.texture)),
    buildStreets(),
  ];
}
