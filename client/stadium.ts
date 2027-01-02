/** What's round the speedway: stands full of people, floodlights and signs. */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { HALF_WIDTH, OVAL, ovalPlace } from "../shared/speedway.ts";
import { onMirror } from "./mirror.ts";
import { dimmed, lampLit } from "./night.ts";
import type { Place } from "./boxes.ts";
import { NOT_REFLECTED } from "./scene.ts";

/** The stands are in this many sections, with an aisle between them. */
const SECTIONS = 40;
/** Everything round the lap is cut into this many slices. */
export const SLICES = SECTIONS * 8;
export const FENCE = HALF_WIDTH + 0.3;

/** From the middle of the road to the wall in front of the stands. */
const FRONT = FENCE + 3.5;
const FRONT_HEIGHT = 2.6;
/** The adverts cover the top part of it. */
const ADVERT_HEIGHT = 1.8;
const ROWS = 14;
const ROW_DEPTH = 1;
const ROW_RISE = 0.62;
export const BACK = FRONT + 0.6 + ROWS * ROW_DEPTH;
const TOP = FRONT_HEIGHT - 0.9 + ROWS * ROW_RISE;
/** The roof, over the stands on the straights. */
const ROOF = TOP + 5.5;
const ROOF_FRONT = FRONT + 3;
const FASCIA = 1.1;

/** Each person is this wide, and this much of them shows. */
const SEAT = 0.62;
const PERSON_HEIGHT = 1.5;
/** Different people, before they come round again. */
const PEOPLE = 32;

const CONCRETE = 0xa4abb0;
const SEATS = [0x2f5f9e, 0xb8423a];
const DARK = 0x39434c;
const ROOF_COLOR = 0xdde3e7;

const ADVERTS = [
  ["POLAR SLOP", "#17324a", "#f2f6f8"],
  ["WALRUS TYRES", "#e8b02c", "#1c1c1c"],
  ["YETI FUEL", "#b8342c", "#ffffff"],
  ["MOOSE INSURANCE", "#2c6b46", "#f4f0dc"],
] as const;

export interface Row {
  aside: number;
  up?: number;
  /** Measured from the grass in the middle, and not from the road. */
  isLow?: boolean;
  /** How far up a picture. */
  v?: number;
}

/**
 * A strip along the lap, or pieces of one: wherever isThere says so. Pictures
 * on it go round this many times, and are the right way round from the road.
 */
export function ribbon(
  rows: Row[],
  isThere: (progress: number) => boolean = () => true,
  { repeat = 1, offset = 0 } = {},
) {
  const points: number[] = [], uvs: number[] = [], faces: number[] = [];
  const step = OVAL.length / SLICES;
  for (let i = 0; i <= SLICES; i++) {
    const progress = (i % SLICES) * step;
    for (const { aside, up = 0, isLow, v = 0 } of rows) {
      const { x, y, z } = ovalPlace({ progress, aside });
      points.push(x, (isLow ? 0 : y) + up, z);
      uvs.push(offset - i / SLICES * repeat, v);
    }
    if (i === 0 || !isThere((i - 0.5) * step)) continue;
    for (let k = 1; k < rows.length; k++) {
      const here = i * rows.length + k;
      const before = here - rows.length;
      faces.push(before - 1, here - 1, before, before, here - 1, here);
    }
  }
  const geometry = new THREE.BufferGeometry()
    .setAttribute("position", new THREE.Float32BufferAttribute(points, 3))
    .setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2))
    .setIndex(faces);
  geometry.computeVertexNormals();
  return geometry;
}

const matt = (color: number) =>
  lampLit(
    new THREE.MeshLambertMaterial({
      ...{ color, side: THREE.DoubleSide, flatShading: true },
    }),
  );

const onStraight = (progress: number) => OVAL.toBend(progress) > 0;

function pictureOf(wide: number, high: number) {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [wide, high];
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { ctx: canvas.getContext("2d")!, texture };
}

/** Writing in the middle of a picture, or of part of one. */
function write(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  wide: number,
  mirrored: boolean,
) {
  const { height } = ctx.canvas;
  ctx.font = `900 ${height * 0.72}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.save();
  ctx.translate(x + wide / 2, height * 0.54);
  if (mirrored) ctx.scale(-1, 1);
  ctx.fillText(text, 0, 0, wide * 0.9);
  ctx.restore();
}

/** How long the crowd has been cheering, in seconds. */
const time = { value: 0 };
export function updateCrowd(dt: number) {
  time.value += dt;
}

function crowdPicture() {
  const size = 32;
  const { ctx, texture } = pictureOf(PEOPLE * size, 2 * size);
  const pick = (from: readonly string[]) =>
    from[Math.floor(Math.random() * from.length)];
  const shirts = [
    ...["#d8433a", "#2f6fc0", "#f0c33c", "#f4f4f0", "#3c9a5f", "#e8862e"],
    ...["#7a4fa8", "#2b2f38", "#58b7d6", "#e58ab0"],
  ];
  const skins = ["#f1c9a5", "#dba67c", "#a8714a", "#6d4630"];
  const hair = ["#2a1d15", "#5b3a20", "#c79a4b", "#8c8c8c", ...shirts];
  for (let i = 0; i < PEOPLE; i++) {
    // Not every seat is taken.
    if (i % 9 === 8) continue;
    const x = i * size + Math.round(3 * Math.random());
    const top = 22 + Math.round(5 * Math.random());
    const [shirt, skin] = [pick(shirts), pick(skins)];
    ctx.fillStyle = shirt;
    ctx.fillRect(x + 4, top + 14, 22, 2 * size);
    if (Math.random() < 0.3) {
      // With their arms up.
      ctx.fillRect(x + 3, top - 4, 5, 22);
      ctx.fillRect(x + 22, top - 4, 5, 22);
      ctx.fillStyle = skin;
      ctx.fillRect(x + 3, top - 9, 5, 6);
      ctx.fillRect(x + 22, top - 9, 5, 6);
    }
    ctx.fillStyle = skin;
    ctx.fillRect(x + 9, top, 12, 15);
    ctx.fillStyle = pick(hair);
    ctx.fillRect(x + 8, top - 3, 14, 6);
  }
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

/** Flat people standing in rows. They hop, and a wave goes round the stands. */
function buildCrowd() {
  const rows = Array.from({ length: ROWS }, (_, row) => {
    const aside = FRONT + 0.9 + row * ROW_DEPTH;
    const up = FRONT_HEIGHT - 0.9 + row * ROW_RISE;
    const around = OVAL.length + 2 * Math.PI * aside;
    return ribbon(
      [{ aside, up }, { aside, up: up + PERSON_HEIGHT, v: 1 }],
      undefined,
      {
        repeat: Math.round(around / SEAT / PEOPLE),
        offset: Math.floor(Math.random() * PEOPLE) / PEOPLE,
      },
    );
  });
  for (const g of rows) {
    const along = Array.from(
      { length: g.getAttribute("position").count },
      (_, i) => Math.floor(i / 2) / SLICES,
    );
    g.setAttribute("along", new THREE.Float32BufferAttribute(along, 1));
  }
  const material = new THREE.MeshLambertMaterial({
    ...{ map: crowdPicture(), side: THREE.DoubleSide, alphaTest: 0.4 },
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nattribute float along;\nvarying float vAlong;",
      )
      .replace("#include <uv_vertex>", "#include <uv_vertex>\nvAlong = along;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        "#include <common>\nuniform float time;\nvarying float vAlong;",
      )
      .replace(
        "#include <map_fragment>",
        `float who = floor(vMapUv.x * ${PEOPLE}.0);
        float luck = fract(sin(who * 12.9898) * 43758.5453);
        float hop = luck > 0.55
          ? 0.07 * abs(sin(time * (3.0 + 3.0 * luck) + who)) : 0.0;
        float wave = cos(6.28318 * (vAlong - time * 0.05));
        hop += 0.2 * smoothstep(0.985, 1.0, wave);
        float aisle = fract(vAlong * ${SECTIONS}.0);
        if (min(aisle, 1.0 - aisle) < 0.025) discard;
        // Small steps in the picture aren't jumps to a smaller copy of it.
        diffuseColor *= textureGrad(
          map, vMapUv - vec2(0.0, hop), dFdx(vMapUv), dFdy(vMapUv));`,
      );
  };
  return new THREE.Mesh(mergeGeometries(rows), lampLit(material));
}

function buildAdverts() {
  const wide = 1024;
  const { ctx, texture } = pictureOf(wide * ADVERTS.length, 128);
  onMirror((mirrored) => {
    ADVERTS.forEach(([text, back, front], i) => {
      ctx.fillStyle = back;
      ctx.fillRect(i * wide, 0, wide, 128);
      ctx.fillStyle = front;
      write(ctx, text, i * wide, wide, mirrored);
    });
    texture.needsUpdate = true;
  });
  texture.wrapS = THREE.RepeatWrapping;
  const long = ADVERT_HEIGHT * wide * ADVERTS.length / 128;
  return new THREE.Mesh(
    ribbon(
      [
        { aside: FRONT, up: FRONT_HEIGHT - ADVERT_HEIGHT },
        { aside: FRONT, up: FRONT_HEIGHT, v: 1 },
      ],
      undefined,
      {
        repeat: Math.round((OVAL.length + 2 * Math.PI * FRONT) / long),
      },
    ),
    lampLit(
      new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide }),
    ),
  );
}

/** Each row of seats: up, and then back. */
const STEPS: Row[] = Array.from({ length: ROWS }, (_, row) => {
  const aside = FRONT + 0.6 + row * ROW_DEPTH;
  const up = FRONT_HEIGHT - 0.9 + row * ROW_RISE;
  return [{ aside, up }, { aside: aside + ROW_DEPTH, up }];
}).flat();

function buildStands() {
  const section = (progress: number) =>
    Math.floor(progress / OVAL.length * SECTIONS);
  return [
    // The ground behind the fence, and the wall in front of the seats.
    new THREE.Mesh(
      ribbon([
        { aside: HALF_WIDTH, up: -0.05 },
        { aside: FRONT, up: -0.05 },
        { aside: FRONT, up: FRONT_HEIGHT - ADVERT_HEIGHT },
      ]),
      matt(CONCRETE),
    ),
    new THREE.Mesh(
      ribbon([
        { aside: FRONT, up: FRONT_HEIGHT },
        { aside: FRONT + 0.25, up: FRONT_HEIGHT },
        { aside: FRONT + 0.25, up: 0 },
      ]),
      matt(CONCRETE),
    ),
    ...SEATS.map((color, i) =>
      new THREE.Mesh(
        ribbon(STEPS, (p) => section(p) % SEATS.length === i),
        matt(color),
      )
    ),
    new THREE.Mesh(
      ribbon([
        { aside: BACK, up: TOP - ROW_RISE },
        { aside: BACK, up: TOP + 1.2 },
        { aside: BACK + 0.4, up: TOP + 1.2 },
        { aside: BACK + 0.4, up: -0.2, isLow: true },
      ]),
      matt(CONCRETE),
    ),
    // Over the straights, the back goes up to a roof.
    new THREE.Mesh(
      ribbon([
        { aside: BACK, up: TOP + 1.2 },
        { aside: BACK, up: ROOF - 1.2 },
      ], onStraight),
      matt(DARK),
    ),
    new THREE.Mesh(
      ribbon([
        { aside: BACK + 1, up: ROOF - 1.2 },
        { aside: ROOF_FRONT, up: ROOF },
        { aside: ROOF_FRONT, up: ROOF + FASCIA },
        { aside: BACK + 1, up: ROOF - 0.8 },
      ], onStraight),
      matt(ROOF_COLOR),
    ),
  ];
}

/** On top of both roofs. */
function buildSigns() {
  const { ctx, texture } = pictureOf(2048, 128);
  onMirror((mirrored) => {
    ctx.fillStyle = "#17324a";
    ctx.fillRect(0, 0, 2048, 128);
    ctx.fillStyle = "#f2f6f8";
    write(ctx, "POLAR SLOP SPEEDWAY", 0, 2048, mirrored);
    texture.needsUpdate = true;
  });
  const material = dimmed(
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide }),
    "color",
    0.8,
  );
  const middle = OVAL.toBend(0) / 2;
  return [middle, middle + OVAL.length / 2].map((progress) => {
    const sign = new THREE.Mesh(
      // Facing the road, to the left.
      new THREE.PlaneGeometry(64, 4).rotateY(Math.PI / 2),
      material,
    );
    const { x, y, z } = ovalPlace({ progress, aside: ROOF_FRONT + 0.3 });
    sign.position.set(x, y + ROOF + FASCIA + 2, z);
    sign.rotation.y = OVAL.at(progress).heading;
    return sign;
  });
}

const FLOODLIGHT_HIGH = 15;
const everyPart = (count: number) =>
  Array.from({ length: count }, (_, i) => (i + 0.5) * OVAL.length / count);
const placeOf = (progress: number, aside: number, up: number): Place => {
  const { x, y, z } = ovalPlace({ progress, aside });
  return [x, y + up, z];
};
/** Behind the stands, leaning over them, all the way round the bends. */
export const FLOODLIGHTS = everyPart(24)
  .filter((progress) => !onStraight(progress))
  .map((progress) => ({
    progress,
    lamp: placeOf(progress, BACK, TOP + FLOODLIGHT_HIGH),
  }));
/** Along the front of the roofs, at night. Some count as floodlights too. */
export const ROOF_LAMPS = everyPart(24 * 3)
  .map((progress, i) => ({
    ...{ progress, isBright: i % 3 === 1 },
    lamp: placeOf(progress, ROOF_FRONT, ROOF - 0.15),
    heading: OVAL.at(progress).heading,
  }))
  .filter(({ progress }) => onStraight(progress));

function buildFloodlights() {
  const places = FLOODLIGHTS.map(({ progress }) => progress);
  const high = FLOODLIGHT_HIGH;
  const lamps = [-2, -1, 0, 1, 2].flatMap((along) =>
    [-1, 0, 1].map((up) =>
      new THREE.PlaneGeometry(0.9, 0.9).rotateY(Math.PI / 2)
        .translate(0.45, high + up * 1.2, along * 1.2)
    )
  );
  const frame = mergeGeometries([
    new THREE.BoxGeometry(0.6, high, 0.6).translate(0, high / 2, 0),
    new THREE.BoxGeometry(0.4, 4, 6.6).translate(0.2, high, 0),
  ]);
  const at = new THREE.Matrix4();
  return [
    new THREE.InstancedMesh(frame, matt(DARK), places.length),
    new THREE.InstancedMesh(
      mergeGeometries(lamps),
      new THREE.MeshBasicMaterial({ color: 0xfffbe6 }),
      places.length,
    ),
  ].map((mesh) => {
    places.forEach((progress, i) => {
      const { x, y, z } = ovalPlace({ progress, aside: BACK + 0.8 });
      at.makeRotationY(OVAL.at(progress).heading).setPosition(x, y + TOP, z);
      mesh.setMatrixAt(i, at);
    });
    return mesh;
  });
}

/** On the grass in the middle. It's only paint, as cars can get there. */
export function buildGrassSign() {
  const { ctx, texture } = pictureOf(1024, 192);
  onMirror((mirrored) => {
    ctx.clearRect(0, 0, 1024, 192);
    ctx.fillStyle = "#f4f7f2";
    write(ctx, "POLAR SLOP", 0, 1024, mirrored);
    texture.needsUpdate = true;
  });
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(170, 32).rotateX(-Math.PI / 2)
      .rotateY(Math.PI / 2),
    new THREE.MeshLambertMaterial({
      ...{ map: texture, transparent: true, opacity: 0.8, depthWrite: false },
    }),
  );
  sign.position.y = 0.04;
  sign.layers.set(NOT_REFLECTED);
  return sign;
}

export function buildStadium() {
  const all = [
    ...buildStands(),
    buildAdverts(),
    buildCrowd(),
    ...buildSigns(),
    ...buildFloodlights(),
  ];
  for (const mesh of all) mesh.layers.set(NOT_REFLECTED);
  return all;
}
