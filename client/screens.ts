/**
 * Moving signs in Tokyo: films on the walls, lines of text that run along them,
 * and holograms beside the freeway. Each film is a few drawings that take turns.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import {
  CLOSED_ROADS,
  COUNTRYSIDE,
  FREEWAY,
  freewayPlace,
  GAPS,
  STREET,
} from "../shared/freeway.ts";
import { luck, pictures, type Place, Quads, SIGN_FONT } from "./boxes.ts";
import { seeThrough } from "./kit.ts";
import { onMirror } from "./mirror.ts";
import { NIGHT_FOG } from "./scene.ts";

type Draw = (ctx: CanvasRenderingContext2D, frame: number) => void;
/** Drawings in each film, and how many of them are shown per second. */
const FRAMES = 4;
const FILM_RATE = 2.5;
const HOLOGRAM_RATE = 4;
/** Of the screens, compared to how high they are. */
export const SCREEN_SHAPE = 1.6;

/** Of the lines of text, in metres, and how fast they go by. */
export const TICKER_HEIGHT = 1.7;
const TICKER_SPEED = 5;
const TICKER_PIXELS = 64;
const TICKER_LENGTH = 4096 * TICKER_HEIGHT / TICKER_PIXELS;

/** How big the holograms are, and how far from the middle of the freeway. */
const HOLOGRAM = { wide: 11, high: 15, aside: 16, above: 9 };
/** About this far apart, and only where the road is straight for a while. */
const HOLOGRAM_GAP = 85;
const STRAIGHT = 25;

const circle = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  across: number,
  high = across,
) => {
  ctx.beginPath();
  ctx.ellipse(x, y, across, high, 0, 0, 2 * Math.PI);
};
const fill = (ctx: CanvasRenderingContext2D, color: string) => {
  ctx.fillStyle = color;
  ctx.fillRect(-256, -160, 512, 320);
};
const write = (
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  most = 480,
) => {
  ctx.font = `900 ${size}px ${SIGN_FONT}`;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y, most);
};
/** From top to bottom. */
const writeDown = (
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  size: number,
  color: string,
) =>
  [...text].forEach((letter, i) =>
    write(ctx, letter, x, (i - (text.length - 1) / 2) * size * 1.1, size, color)
  );

/** A polar bear dressed up for the evening eats a fish, and winks. */
const bearFilm: Draw = (ctx, frame) => {
  fill(ctx, "#0d3b4a");
  circle(ctx, -50, 0, 190);
  ctx.fillStyle = "#c2305a";
  ctx.fill();
  ctx.fillStyle = "#17121f";
  for (
    const [x, y, size] of [[-50, -125, 52], [-125, -85, 42], [25, -85, 42]]
  ) {
    circle(ctx, x, y, size);
    ctx.fill();
  }
  ctx.fillStyle = "#f6f4ee";
  for (const x of [-132, 32]) {
    circle(ctx, x, -58, 27);
    ctx.fill();
  }
  circle(ctx, -50, 30, 108, 112);
  ctx.fill();
  ctx.strokeStyle = "#ffc832";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(-10, -150);
  ctx.lineTo(70, -115);
  ctx.stroke();
  circle(ctx, 74, -106, 15);
  ctx.fillStyle = "#ff5a8a";
  ctx.fill();
  // Her left eye is the one that winks.
  for (const [x, isOpen] of [[-92, true], [-8, frame !== 3]] as const) {
    ctx.fillStyle = "#e8486e";
    circle(ctx, x, 2, 25, 14);
    ctx.fill();
    ctx.fillStyle = ctx.strokeStyle = "#17121f";
    if (isOpen) {
      circle(ctx, x, 6, 12, 15);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(x, 0, 16, 0.2, Math.PI - 0.2);
      ctx.stroke();
    }
  }
  circle(ctx, -50, 48, 22, 15);
  ctx.fillStyle = "#17121f";
  ctx.fill();
  ctx.fillStyle = "#d8122e";
  circle(ctx, -50, 92, 22, [10, 24, 12, 8][frame]);
  ctx.fill();
  const fishAt = [105, 30, -28][frame];
  if (fishAt !== undefined) {
    ctx.fillStyle = "#ff9a3c";
    circle(ctx, fishAt, 92, 32, 13);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(fishAt + 24, 92);
    ctx.lineTo(fishAt + 52, 74);
    ctx.lineTo(fishAt + 52, 110);
    ctx.fill();
  }
  writeDown(ctx, "極上の鮭", 205, 64, "#ffe9b0");
};

/** A penguin drinks up. */
const colaFilm: Draw = (ctx, frame) => {
  fill(ctx, frame % 2 ? "#e01f62" : "#c9134f");
  ctx.fillStyle = "#ffffff22";
  for (let i = 0; i < 14; i++) {
    const y = 160 - (luck(i, 3) * 320 + frame * 80) % 320;
    circle(ctx, (luck(i, 7) - 0.5) * 500, y, 8 + 14 * luck(i, 9));
    ctx.fill();
  }
  ctx.save();
  ctx.translate(-130, 50);
  ctx.rotate([0, -0.12, -0.25, -0.12][frame]);
  ctx.fillStyle = "#15182a";
  circle(ctx, 0, 30, 82, 120);
  ctx.fill();
  circle(ctx, 0, -80, 58);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  circle(ctx, 8, 45, 56, 90);
  ctx.fill();
  circle(ctx, 20, -88, 17);
  ctx.fill();
  ctx.fillStyle = "#15182a";
  circle(ctx, 24, -88, 8);
  ctx.fill();
  ctx.fillStyle = "#ffab1f";
  ctx.beginPath();
  ctx.moveTo(48, -92);
  ctx.lineTo(98, -76);
  ctx.lineTo(48, -58);
  ctx.fill();
  ctx.translate(112, -60);
  ctx.rotate([0.5, -0.5, -1.3, -0.5][frame]);
  ctx.fillStyle = "#5a1c10";
  ctx.fillRect(-17, -10, 34, 84);
  ctx.fillRect(-8, -44, 16, 40);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(-17, 16, 34, 28);
  ctx.restore();
  write(ctx, "ペンギン", 110, -70, 70, "#ffffff", 270);
  write(ctx, "コーラ", 110, 10, 84, "#ffe14d", 270);
  if (frame !== 1) write(ctx, "ICE COLD!", 110, 100, 46, "#ffffff", 270);
};

/** A walrus on a big red motorbike, with its lights drawn out behind it. */
const bikeFilm: Draw = (ctx, frame) => {
  fill(ctx, "#0c0a1a");
  for (let i = 0; i < 16; i++) {
    const x = 256 - (luck(i, 1) * 640 + frame * 160) % 640;
    ctx.fillStyle = i % 3 ? "#2b3c7a" : "#7a2b66";
    ctx.fillRect(x, -150 + 19 * i, 130, 5);
  }
  for (const [y, color] of [[52, "#ff2a2a"], [66, "#ff7a3a"]] as const) {
    ctx.fillStyle = color;
    ctx.fillRect(-256, y + (frame % 2) * 4, 210, 8);
  }
  const shake = [0, -4, 0, 3][frame];
  ctx.save();
  ctx.translate(20, 20 + shake);
  for (const x of [-85, 110]) {
    circle(ctx, x, 75, 44);
    ctx.fillStyle = "#20222c";
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = "#a8c8e8";
    circle(ctx, x, 75, 28);
    ctx.stroke();
    const turn = frame * 0.5;
    ctx.beginPath();
    ctx.moveTo(x - 28 * Math.cos(turn), 75 - 28 * Math.sin(turn));
    ctx.lineTo(x + 28 * Math.cos(turn), 75 + 28 * Math.sin(turn));
    ctx.stroke();
  }
  ctx.fillStyle = "#9a6a50";
  circle(ctx, -25, -20, 52, 62);
  ctx.fill();
  circle(ctx, 12, -82, 40);
  ctx.fill();
  ctx.fillStyle = "#fffbe8";
  ctx.fillRect(28, -68, 9, 42);
  ctx.fillRect(44, -68, 9, 40);
  ctx.fillStyle = "#15182a";
  ctx.fillRect(8, -100, 46, 15);
  ctx.fillStyle = "#e0182a";
  ctx.beginPath();
  for (
    const [x, y] of [
      [-135, 15],
      [-60, 30],
      [20, 22],
      [75, -40],
      [100, -32],
      [
        150,
        52,
      ],
      [95, 45],
      [45, 88],
      [-50, 88],
      [-90, 45],
    ]
  ) ctx.lineTo(x, y);
  ctx.fill();
  ctx.fillStyle = "#ffffc8";
  circle(ctx, 128, 20, 12);
  ctx.fill();
  ctx.restore();
  write(
    ctx,
    "氷上暴走",
    -120,
    -112,
    62,
    frame % 2 ? "#ff3a3a" : "#ffffff",
    250,
  );
};

/** An eye opens, with the city in it. */
const eyeFilm: Draw = (ctx, frame) => {
  fill(ctx, "#1a0f14");
  const open = [0.95, 1, 0.55, 0.08][frame];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(-225, 0);
  ctx.quadraticCurveTo(0, -215 * open, 225, 0);
  ctx.quadraticCurveTo(0, 190 * open, -225, 0);
  ctx.fillStyle = "#d8e0dc";
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = "#e0785a";
  ctx.stroke();
  ctx.clip();
  const shades = [[98, "#0f5f58"], [86, "#25b08c"], [62, "#9ae05a"], [
    42,
    "#0a0a10",
  ]] as const;
  for (const [size, color] of shades) {
    circle(ctx, 0, 0, size);
    ctx.fillStyle = color;
    ctx.fill();
  }
  for (let i = 0; i < 11; i++) {
    const high = 8 + 34 * luck(i, 4);
    ctx.fillStyle = i % 3 ? "#ffd27a" : "#ff7a4a";
    ctx.fillRect(-66 + 12 * i, 34 - high, 7, high);
  }
  circle(ctx, -32, -36, 15);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();
  write(ctx, "見ているぞ", 0, 132, 44, "#ff5a5a");
};

/** Come and live at the South Pole. */
const colonyFilm: Draw = (ctx, frame) => {
  fill(ctx, "#ff7a2a");
  ctx.fillStyle = "#ffc23a";
  for (let i = 0; i < 12; i++) {
    const turn = (i + frame / FRAMES) * Math.PI / 6;
    ctx.beginPath();
    ctx.moveTo(0, 60);
    ctx.lineTo(420 * Math.cos(turn), 60 + 420 * Math.sin(turn));
    ctx.lineTo(420 * Math.cos(turn + 0.26), 60 + 420 * Math.sin(turn + 0.26));
    ctx.fill();
  }
  circle(ctx, 0, 60, 92);
  ctx.fillStyle = "#e01f3a";
  ctx.fill();
  ctx.fillStyle = "#eaf6fb";
  ctx.beginPath();
  for (
    const [x, y] of [
      [-256, 80],
      [-170, 30],
      [-90, 92],
      [10, 62],
      [90, 98],
      [
        180,
        36,
      ],
      [256, 86],
      [256, 160],
      [-256, 160],
    ]
  ) ctx.lineTo(x, y);
  ctx.fill();
  write(ctx, "新天地 南極", 0, -92, 88, "#1c1440");
  const line = frame < 2 ? "A NEW LIFE AWAITS" : "AT THE SOUTH POLE";
  write(ctx, line, 0, 128, 42, "#1c1440");
};
const FILMS = [bearFilm, colaFilm, bikeFilm, eyeFilm, colonyFilm];

/** Lines of light, for a hologram. */
function glowing(ctx: CanvasRenderingContext2D, color: string, width: number) {
  ctx.strokeStyle = ctx.shadowColor = color;
  ctx.shadowBlur = 16;
  ctx.lineWidth = width;
  ctx.lineJoin = ctx.lineCap = "round";
}

/** A carp that swims upwards. */
const carp: Draw = (ctx, frame) => {
  const sway = (y: number) =>
    24 * Math.sin(y / 75 + frame * Math.PI / 2) * (0.35 + (y + 150) / 300);
  const half = (y: number) => 52 * Math.sqrt(Math.max(0, 1 - (y / 135) ** 2));
  const points = Array.from({ length: 28 }, (_, i) => -135 + 10 * i);
  const draw = (list: number[][]) => {
    ctx.beginPath();
    for (const [x, y] of list) ctx.lineTo(x, y);
    ctx.stroke();
  };
  glowing(ctx, "#ff7a3a", 6);
  for (const way of [-1, 1]) {
    draw(points.map((y) => [sway(y) + way * half(y), y]));
    draw([[sway(-50) + way * 48, -50], [sway(-20) + way * 88, 0], [
      sway(0) + way * 50,
      10,
    ]]);
    draw([[sway(130), 130], [sway(190) + way * 46, 195], [sway(165), 165]]);
  }
  glowing(ctx, "#ffd0a0", 4);
  for (let y = -60; y < 110; y += 28) {
    draw([-1, 0, 1].map((n) => [
      sway(y) + n * half(y) * 0.75,
      y + (n === 0 ? 14 : 0),
    ]));
  }
  for (const way of [-1, 1]) {
    circle(ctx, sway(-100) + way * 18, -100, 6);
    ctx.stroke();
  }
};

/** A penguin that dances with a parasol. */
const dancer: Draw = (ctx, frame) => {
  const lean = [-0.14, 0, 0.14, 0][frame];
  ctx.rotate(lean);
  glowing(ctx, "#ff4ab0", 6);
  circle(ctx, 0, 60, 62, 100);
  ctx.stroke();
  circle(ctx, 0, -65, 42);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-60, 30);
  ctx.lineTo(-105, [-10, 50, 90, 50][frame]);
  ctx.moveTo(60, 30);
  ctx.lineTo(92, -20);
  ctx.stroke();
  glowing(ctx, "#7af0ff", 5);
  circle(ctx, 0, 75, 38, 74);
  ctx.stroke();
  for (const x of [-15, 15]) {
    circle(ctx, x, -72, 5);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(-12, -52);
  ctx.lineTo(0, -38);
  ctx.lineTo(12, -52);
  ctx.closePath();
  ctx.moveTo(92, 30);
  ctx.lineTo(92, -150);
  ctx.moveTo(10, -130);
  ctx.quadraticCurveTo(92, -235, 122, -130);
  ctx.closePath();
  for (let i = 1; i < 4; i++) {
    const x = 10 + 28 * i + [0, 7, 14, 21][frame] - 10;
    ctx.moveTo(85, -182);
    ctx.lineTo(x, -130);
  }
  ctx.stroke();
};

/** Ice, in a ring that turns. */
const ice: Draw = (ctx, frame) => {
  glowing(ctx, "#5ac8ff", 7);
  ctx.font = `900 190px ${SIGN_FONT}`;
  ctx.strokeText("氷", 0, -10, 230);
  glowing(ctx, "#c8f4ff", 5);
  for (let i = 0; i < 12; i++) {
    const from = (i + frame / FRAMES) * Math.PI / 6;
    ctx.beginPath();
    ctx.ellipse(0, 130, 105, 30, 0, from, from + 0.28);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, -150, 105, 30, 0, -from, 0.28 - from);
    ctx.stroke();
  }
};
const HOLOGRAMS = [carp, dancer, ice];

const allFrames = (films: Draw[]) =>
  films.flatMap((film) =>
    Array.from(
      { length: FRAMES },
      (_, frame) => (ctx: CanvasRenderingContext2D) => {
        // Black is see-through in a hologram.
        ctx.fillStyle = "#000000";
        ctx.fillRect(-256, -256, 512, 512);
        film(ctx, frame);
      },
    )
  );

type Part = [number, number, number, number];
type Time = { value: number };
/** Shows part of a picture, as worked out by some lines of a shader. */
function shown(
  map: THREE.Texture,
  time: Time,
  code: string,
  options: THREE.MeshBasicMaterialParameters = {},
) {
  const material = seeThrough(new THREE.MeshBasicMaterial({ map, ...options }));
  // Or else it takes them all to be the same, as only this text differs.
  material.customProgramCacheKey = () => code;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    shader.uniforms.time = time;
    shader.uniforms.way = way;
    // Flat, as chance() makes noise of the slightest difference between pixels.
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute vec3 extras;\nflat varying vec3 vExtras;",
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvExtras = extras;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float time;
        uniform float way;
        flat varying vec3 vExtras;
        float chance(vec2 at) {
          return fract(sin(dot(at, vec2(12.9898, 78.233))) * 43758.5453);
        }`,
      )
      .replace("#include <map_fragment>", code);
  };
  return material;
}
/** Which way text runs, so that it can be read when all is mirrored. */
const way = { value: 1 };

/**
 * Which drawing is on now, and where in it. Looks things up near its edge, but
 * never past that, where the next one is.
 */
const film = (count: number, rate: number) => `
  vec2 cells = vec2(${FRAMES}.0, ${count}.0);
  float phase = vExtras.x;
  float now = time + phase * 7.3;
  vec2 cell = floor(vMapUv * cells);
  vec2 spot = fract(vMapUv * cells);
  cell.x = mod(floor(now * ${rate.toFixed(2)}), ${FRAMES}.0);
  #define SHOW(at) texture2D(map, \\
    (cell + clamp(at, 0.006, 0.994)) / cells)`;

/** With lines across it, and now and then something wrong with it. */
const SCREEN_LOOK = `${film(FILMS.length, FILM_RATE)}
  float beat = floor(now * 9.0);
  float wrong = step(0.94, chance(vec2(floor(now * 1.5), phase)));
  float row = floor(spot.y * 18.0);
  spot.x += wrong * 0.12 * (chance(vec2(row, beat)) - 0.5) *
    step(0.5, chance(vec2(beat, row)));
  float split = 0.004 + 0.012 * wrong;
  vec3 light = vec3(SHOW(spot + vec2(split, 0.0)).r, SHOW(spot).g,
    SHOW(spot - vec2(split, 0.0)).b);
  float fine = fwidth(spot.y) * 60.0;
  light *= 1.0 - 0.22 * (1.0 - smoothstep(0.3, 1.0, fine)) *
    (0.5 + 0.5 * sin(spot.y * 377.0));
  float band = fract(spot.y + now * 0.22);
  light *= 1.0 + 0.3 * smoothstep(0.85, 1.0, band);
  diffuseColor.rgb *= 1.12 * light;`;

const HOLOGRAM_LOOK = `${film(HOLOGRAMS.length, HOLOGRAM_RATE)}
  float beat = floor(now * 12.0);
  spot.x += 0.008 * sin(spot.y * 25.0 + now * 5.0) +
    0.1 * (chance(vec2(floor(spot.y * 24.0), beat)) - 0.5) *
    step(0.95, chance(vec2(beat, phase)));
  vec3 light = SHOW(spot).rgb;
  float fine = fwidth(spot.y) * 45.0;
  light *= 0.75 + 0.25 * mix(sin(spot.y * 280.0 - now * 9.0), 0.0,
    smoothstep(0.3, 1.0, fine));
  // Light comes up from below, and spreads out.
  float beam = smoothstep(0.5 * spot.y + 0.1, 0.5 * spot.y, abs(spot.x - 0.5));
  light += vec3(0.1, 0.22, 0.34) * beam * pow(1.0 - spot.y, 2.0);
  // No seams where one drawing meets the next.
  vec2 rim = step(vec2(0.01), spot) * step(spot, vec2(0.99));
  light *= rim.x * rim.y;
  // Fog would add its own light to them, instead of hiding them.
  light *= 1.0 - smoothstep(float(${NIGHT_FOG.near}), float(${NIGHT_FOG.far}),
    1.0 / gl_FragCoord.w);
  light *= 0.88 + 0.12 * sin(now * 31.0) * sin(now * 7.0);
  diffuseColor.rgb *= light;`;

/** Small lamps, in as many rows as fit. */
const TICKER_LOOK = `
  vec2 at = vec2(vMapUv.x + way * time *
    ${(TICKER_SPEED / TICKER_LENGTH).toFixed(6)}, vMapUv.y);
  vec2 dots = at * vec2(${(4096 / 4).toFixed(1)}, 16.0);
  vec2 off = fract(dots) - 0.5;
  float blur = max(fwidth(vMapUv.y * 16.0), 0.001);
  float lamp = mix(1.0 - smoothstep(0.3, 0.5, length(off)), 0.6,
    smoothstep(0.2, 0.6, blur));
  float isOn = texture2D(map, at).r;
  vec3 tint = mix(vec3(1.0, 0.35, 0.08), vec3(0.15, 1.0, 0.65),
    step(0.5, vExtras.x));
  diffuseColor.rgb = vec3(0.025) + tint * lamp * (0.05 + 1.35 * isOn);`;

const NEWS = [
  "工事中につき徐行 SLOW DOWN FOR ROADWORKS",
  "本日の氷点下 -40°C",
  "逃走中のペンギンにご注意 PENGUINS AT LARGE",
  "氷上暴走族 集会禁止",
  "道路は突然終わります THE ROAD ENDS WITHOUT WARNING",
];

function tickerPicture() {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [4096, TICKER_PIXELS];
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  onMirror((mirrored) => {
    way.value = mirrored ? -1 : 1;
    ctx.save();
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (mirrored) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.font = `900 50px ${SIGN_FONT}`;
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "middle";
    const text = NEWS.join("　★　") + "　★　";
    ctx.fillText(text, 0, TICKER_PIXELS / 2 + 2, canvas.width);
    ctx.restore();
    texture.needsUpdate = true;
  });
  return texture;
}

/** Collects all of them. Places on walls are up to the city. */
export class Screens {
  #screens = new Quads();
  #tickers = new Quads();
  #films = pictures(512, 320, allFrames(FILMS), FRAMES);
  #count = 0;

  addScreen(corners: [Place, Place, Place, Place]) {
    const n = this.#count++;
    const id = [n, 0, 0];
    const part = this.#films.part((n % FILMS.length) * FRAMES);
    this.#screens.add(corners, part, [id, id, id, id]);
  }

  addTicker(corners: [Place, Place, Place, Place], wide: number) {
    const n = this.#count++;
    const from = luck(n, 8);
    const id = [n % 2, 0, 0];
    const part: Part = [from, 0, from + wide / TICKER_LENGTH, 1];
    this.#tickers.add(corners, part, [id, id, id, id]);
  }

  build(time: Time) {
    return [
      this.#screens.build(shown(this.#films.texture, time, SCREEN_LOOK)),
      this.#tickers.build(shown(tickerPicture(), time, TICKER_LOOK)),
      buildHolograms(time),
    ];
  }
}

/** Whether a hologram there is clear of cranes and closed roads. */
function isFree(progress: number, aside: number) {
  const { x, z } = freewayPlace({ progress, aside });
  const isByRoad = CLOSED_ROADS.some((road) => {
    const spot = road.beside(x, z);
    return spot && Math.abs(spot.out) < HOLOGRAM.wide &&
      spot.along < road.length + HOLOGRAM.wide;
  });
  return !isByRoad &&
    GAPS.every(({ at, length }) => Math.abs(progress - at - length / 2) > 20);
}

function buildHolograms(time: Time) {
  const quads = new Quads();
  const { texture, part } = pictures(320, 436, allFrames(HOLOGRAMS), FRAMES);
  const { wide, high, aside, above } = HOLOGRAM;
  let count = 0;
  let last = -Infinity;
  for (let progress = 10; progress < FREEWAY.length; progress += 5) {
    if (progress - last < HOLOGRAM_GAP) continue;
    if (FREEWAY.toBend(progress) < STRAIGHT) continue;
    if (COUNTRYSIDE.has(progress)) continue;
    const sides = count % 2 ? [1, -1] : [-1, 1];
    const side = sides.find((way) => isFree(progress, way * aside));
    if (!side) continue;
    last = progress;
    const { y } = FREEWAY.at(progress);
    const low = Math.max(STREET + 0.5, y + above - high);
    const corner = (right: number, up: number): Place => {
      const { x, z } = freewayPlace({
        progress,
        aside: side * aside + right * wide / 2,
      });
      return [x, low + up, z];
    };
    const id = [count, 0, 0];
    quads.add(
      [corner(-1, 0), corner(1, 0), corner(1, high), corner(-1, high)],
      part((count % HOLOGRAMS.length) * FRAMES),
      [id, id, id, id],
    );
    count++;
  }
  return quads.build(shown(texture, time, HOLOGRAM_LOOK, {
    ...{ blending: THREE.AdditiveBlending, transparent: true },
    ...{ depthWrite: false, side: THREE.DoubleSide, fog: false },
  }));
}

/**
 * Some neon signs light up from top to bottom and then flash, and some are about
 * to give up. In each: which one it is.
 */
const NEON_LOOK = `
  #include <map_fragment>
  float who = vExtras.x;
  float kind = chance(vec2(who, 4.0));
  float now = time + who * 3.7;
  float glow = 1.0;
  if (kind < 0.4) {
    float turn = fract(now / 3.2) * 1.9;
    glow = mix(0.16, 1.0, step(1.0 - turn * 1.1, vMapUv.y));
    if (turn > 1.3) glow = mix(0.3, 1.25, step(0.5, fract(turn * 6.0)));
  } else if (kind < 0.58) {
    float beat = floor(now * 14.0);
    glow = 1.0 - 0.75 * step(0.55, chance(vec2(beat, who))) *
      step(0.6, chance(vec2(floor(now * 0.8), who)));
  } else if (kind < 0.8) glow = 0.8 + 0.3 * sin(now * 3.0);
  diffuseColor.rgb *= glow;`;
export const neonMaterial = (map: THREE.Texture, time: Time) =>
  shown(map, time, NEON_LOOK);
