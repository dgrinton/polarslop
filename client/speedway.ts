/** The road, the grass and the fence of the speedway. See also stadium.ts. */
// @ts-types="@types/three"
import * as THREE from "three";
import {
  FENCE_HEIGHT,
  HALF_WIDTH,
  OVAL,
  ovalPlace,
} from "../shared/speedway.ts";
import { seeThrough } from "./kit.ts";
import { buildStadium, FENCE, ribbon, type Row } from "./stadium.ts";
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
/** The grass is mown in stripes this wide. */
const STRIPE = 12;

const WHITE = 0xe9ecee;
const YELLOW = 0xe8b02c;
const STEEL = 0xaeb6bc;

function strip(
  rows: Row[],
  material: THREE.Material,
  isThere?: (progress: number) => boolean,
) {
  const mesh = new THREE.Mesh(ribbon(rows, isThere), material);
  mesh.receiveShadow = true;
  mesh.layers.set(NOT_REFLECTED);
  return mesh;
}

const matt = (color: number) =>
  new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });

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
    new THREE.MeshLambertMaterial({
      ...{ map, color: ROAD_COLORS.grass },
      ...{ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 },
    }),
  );
  mesh.receiveShadow = true;
  mesh.layers.set(NOT_REFLECTED);
  return mesh;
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
  const wire = seeThrough(matt(STEEL));
  return new THREE.Group().add(
    buildGrass(),
    strip(ACROSS.map((aside) => ({ aside })), matt(ROAD_COLORS.asphalt)),
    strip(line(LOW_LINE), matt(YELLOW)),
    strip(line(HIGH_LINE), matt(WHITE)),
    ...DASHES.map((dashes) =>
      strip(line(dashes), matt(WHITE), (p) => p % 12 < 3)
    ),
    strip([
      { aside: FENCE, up: -WALL_DEPTH },
      { aside: FENCE, up: WALL_HEIGHT },
      { aside: FENCE + 0.35, up: WALL_HEIGHT },
      { aside: FENCE + 0.35, up: -WALL_DEPTH },
    ], seeThrough(matt(ROAD_COLORS.concrete))),
    ...WIRES.map((up) =>
      strip([{ aside: FENCE, up: up - 0.05 }, { aside: FENCE, up }], wire)
    ),
    buildPosts(),
    ...buildStadium(),
  );
}

let speedway: THREE.Group | null = null;
export function showSpeedway(isShown: boolean) {
  if (isShown && !speedway) scene.add(speedway = build());
  if (speedway) speedway.visible = isShown;
}
