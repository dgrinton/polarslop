/** The road, the grass and the fence of the speedway. See also stadium.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import {
  FENCE_HEIGHT,
  HALF_WIDTH,
  OVAL,
  ovalPlace,
} from "../shared/speedway.ts";
import { SEA_LEVEL } from "../shared/track.ts";
import { seeThrough } from "./kit.ts";
import { lampLit } from "./night.ts";
import {
  buildGrassSign,
  buildStadium,
  FENCE,
  ribbon,
  type Row,
} from "./stadium.ts";
import { NOT_REFLECTED, ROAD_COLORS, scene } from "./scene.ts";

/** The paint: where its middle is, and how wide it is. */
const LOW_LINE = [-7.6, 0.25] as const;
const HIGH_LINE = [8.5, 0.2] as const;
/** Two rows of dashes, for a sense of speed. */
const DASHES = [[-2.4, 0.18], [3, 0.18]] as const;
const LINES = [LOW_LINE, HIGH_LINE, ...DASHES];
/** Where the road is cut lengthways: also along the paint, so that fits. */
const ACROSS = [
  ...[-9, -8.4, -7, -6.4, -5.7, -5, HALF_WIDTH],
  ...LINES.flatMap(([at, wide]) => [at - wide / 2, at + wide / 2]),
].sort((a, b) => a - b);
/** The concrete under the wire, and how far that goes into the ground. */
const WALL_HEIGHT = 0.9;
const WALL_DEPTH = 0.6;
const WIRES = [1.5, 2.3, 3.1, FENCE_HEIGHT];
/** How far above the road the paint is. */
const PAINT = 0.012;
/** In the sea: where they are, how wide, and how high. Out of reach of cars. */
const BERGS = [
  ...[[-8, 20, 17, 15], [20, -48, 11, 9], [-26, -70, 7, 5], [30, 74, 9, 6]],
  // Flat ones, which have broken off.
  ...[[14, 46, 5, 0.7], [-30, 62, 6, 0.6], [-34, -14, 7, 0.8]],
  ...[[36, 8, 6, 0.7], [-4, -92, 5, 0.6], [4, 108, 6, 0.7], [40, -84, 4, 0.5]],
  // And outside.
  ...[[-165, 30, 18, 17], [172, -60, 22, 24], [150, 150, 14, 11]],
  ...[[-130, -190, 20, 18], [20, 255, 24, 26], [-60, -260, 12, 8]],
  ...[[150, 45, 7, 0.8], [-150, 120, 9, 0.9], [70, -235, 8, 0.7]],
  ...[[-155, -90, 6, 0.6], [-95, 225, 7, 0.7], [185, 70, 9, 7]],
];
/** The grass is mown in stripes this wide. */
const STRIPE = 12;

const WHITE = 0xe9ecee;
const YELLOW = 0xe8b02c;
const STEEL = 0xaeb6bc;
/** White paint wouldn't show on ice, so there it's like an ice rink. */
const RED = 0xc8443c;
const BLUE = 0x3a78b8;

function strip(
  rows: Row[],
  material: THREE.Material,
  isThere?: (progress: number) => boolean,
  repeat?: number,
) {
  const geometry = ribbon(rows, isThere, { repeat });
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(
    geometry,
    material,
  );
  mesh.receiveShadow = true;
  mesh.layers.set(NOT_REFLECTED);
  return mesh;
}

const matt = (color: number) =>
  lampLit(new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }));
/** The same, but it makes way for the cars. */
const clearing = (color: number) =>
  lampLit(
    seeThrough(
      new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide }),
    ),
  );

/** Scratched and frosted, and the same again on its other side. */
function icePicture() {
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#cfe6f0";
  ctx.fillRect(0, 0, size, size);
  const around = (draw: () => void) => {
    for (const x of [-size, 0, size]) {
      for (const y of [-size, 0, size]) {
        ctx.save();
        ctx.translate(x, y);
        draw();
        ctx.restore();
      }
    }
  };
  for (let i = 0; i < 26; i++) {
    const [x, y] = [Math.random() * size, Math.random() * size];
    const wide = 40 + 70 * Math.random();
    const shade = ctx.createRadialGradient(x, y, 0, x, y, wide);
    const color = i % 2 ? "255,255,255" : "128,182,210";
    shade.addColorStop(0, `rgba(${color},0.5)`);
    shade.addColorStop(1, `rgba(${color},0)`);
    ctx.fillStyle = shade;
    around(() => ctx.fillRect(x - wide, y - wide, 2 * wide, 2 * wide));
  }
  for (let i = 0; i < 60; i++) {
    const [x, y] = [Math.random() * size, Math.random() * size];
    const long = 30 + 130 * Math.random();
    const turn = 0.5 * (Math.random() - 0.5);
    ctx.strokeStyle = `rgba(255,255,255,${0.25 + 0.4 * Math.random()})`;
    ctx.lineWidth = 1 + Math.random();
    around(() => {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + long * Math.cos(turn), y + long * Math.sin(turn));
      ctx.stroke();
    });
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function buildGrass() {
  const size = 32;
  const pixels = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const stripe = i % size < size / 2 ? 205 : 245;
    pixels.fill(stripe - 18 * Math.random(), 4 * i, 4 * i + 3);
    pixels[4 * i + 3] = 255;
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const wide = 1600;
  map.repeat.setScalar(wide / (2 * STRIPE));
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(wide, wide).rotateX(-Math.PI / 2),
    // Further back than the edge of the road, which is just as high.
    lampLit(
      new THREE.MeshLambertMaterial({
        ...{ map, color: ROAD_COLORS.grass, polygonOffset: true },
        ...{ polygonOffsetFactor: 1, polygonOffsetUnits: 4 },
      }),
    ),
  );
  mesh.receiveShadow = true;
  mesh.layers.set(NOT_REFLECTED);
  return mesh;
}

/** Instead of the grass, the fence and the stands: open sea all round. */
function buildSea() {
  const all = new THREE.Group();
  const add = (mesh: THREE.Mesh) => {
    mesh.receiveShadow = true;
    mesh.layers.set(NOT_REFLECTED);
    all.add(mesh);
  };
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(1600, 1600)
      .rotateX(-Math.PI / 2),
    new THREE.MeshPhongMaterial({
      ...{ color: 0x1d4e6b, specular: 0x6f94a6, shininess: 40 },
    }),
  );
  water.position.y = SEA_LEVEL;
  add(water);
  // The road stands on a wall, on both sides, with snow along the top of it.
  const [concrete, snow] = [matt(ROAD_COLORS.concrete), matt(ROAD_COLORS.snow)];
  for (const aside of [-HALF_WIDTH, HALF_WIDTH]) {
    const bottom = { aside, isLow: true, up: SEA_LEVEL - 1 };
    add(strip([bottom, { aside, up: -0.35 }], concrete));
    add(strip([{ aside, up: -0.35 }, { aside, up: 0 }], snow));
  }
  const cold = new THREE.MeshLambertMaterial({
    ...{ color: 0xdff0f7, flatShading: true },
  });
  for (const [x, z, wide, high] of BERGS) {
    const shape = new THREE.IcosahedronGeometry(1, 1);
    const places = shape.getAttribute("position");
    // The same corner is there several times, and has to stay together.
    for (let i = 0; i < places.count; i++) {
      const [a, b, c] = [places.getX(i), places.getY(i), places.getZ(i)];
      const rough = 0.82 + 0.3 * Math.abs(Math.sin(9 * a + 5 * b + 7 * c + x));
      places.setXYZ(i, a * rough * wide, b * rough * high, c * rough * wide);
    }
    shape.computeVertexNormals();
    const berg = new THREE.Mesh(shape, cold);
    berg.castShadow = true;
    berg.position.set(x, SEA_LEVEL, z);
    add(berg);
  }
  return all;
}

function buildPosts() {
  const count = Math.round(OVAL.length / 6);
  const height = FENCE_HEIGHT + WALL_DEPTH;
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.14, height, 0.14),
    seeThrough(new THREE.MeshLambertMaterial({ color: STEEL })),
    count,
  );
  const at = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const progress = i * OVAL.length / count;
    const { x, y, z } = ovalPlace({ progress, aside: FENCE + 0.15 });
    at.makeRotationY(OVAL.at(progress).heading)
      .setPosition(x, y - WALL_DEPTH + height / 2, z);
    mesh.setMatrixAt(i, at);
  }
  mesh.castShadow = true;
  mesh.layers.set(NOT_REFLECTED);
  return mesh;
}

function build() {
  const line = ([aside, wide]: readonly [number, number]) => [
    { aside: aside - wide / 2, up: PAINT },
    { aside: aside + wide / 2, up: PAINT },
  ];
  const wire = clearing(STEEL);
  const wide = 2 * HALF_WIDTH;
  const grass = buildGrass();
  const road = strip(
    ACROSS.map((aside) => ({ aside, v: aside / wide })),
    matt(ROAD_COLORS.asphalt),
    undefined,
    Math.round(OVAL.length / wide),
  );
  const [high, dashed] = [matt(WHITE), matt(WHITE)];
  const firm = road.material;
  const ice = lampLit(
    new THREE.MeshPhongMaterial({
      ...{ map: icePicture(), specular: 0x8fb4c8, shininess: 60 },
      side: THREE.DoubleSide,
    }),
  );
  const freeze = (icy: boolean) => {
    road.material = icy ? ice : firm;
    grass.visible = sign.visible = outside.visible = !icy;
    sea.visible = icy;
    high.color.set(icy ? RED : WHITE);
    dashed.color.set(icy ? BLUE : WHITE);
  };
  const sign = buildGrassSign();
  const sea = buildSea();
  // Last, as the road and the stands hide most of these.
  for (const mesh of [grass, ...sea.children]) mesh.renderOrder = 1;
  const all = new THREE.Group().add(
    grass,
    sign,
    sea,
    road,
    strip(line(LOW_LINE), matt(YELLOW)),
    strip(line(HIGH_LINE), high),
    ...DASHES.map((dashes) => strip(line(dashes), dashed, (p) => p % 12 < 3)),
  );
  // None of this is there with ice on it.
  const outside = new THREE.Group().add(
    strip([
      { aside: FENCE, up: -WALL_DEPTH },
      { aside: FENCE, up: WALL_HEIGHT },
      { aside: FENCE + 0.35, up: WALL_HEIGHT },
      { aside: FENCE + 0.35, up: -WALL_DEPTH },
    ], clearing(ROAD_COLORS.concrete)),
    ...WIRES.map((up) =>
      strip([{ aside: FENCE, up: up - 0.05 }, { aside: FENCE, up }], wire)
    ),
    buildPosts(),
    ...buildStadium(),
  );
  all.add(outside);
  return { all, freeze };
}

let speedway: ReturnType<typeof build> | null = null;
export function showSpeedway(isShown: boolean, icy: boolean) {
  if (isShown && !speedway) {
    speedway = build();
    scene.add(speedway.all);
  }
  if (!speedway) return;
  speedway.all.visible = isShown;
  speedway.freeze(icy);
}
