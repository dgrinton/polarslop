// @ts-types="@types/three"
import * as THREE from "three";
import type { Weapon } from "../shared/weapons.ts";
import { carColor } from "./colors.ts";
import type { Pose } from "./prediction.ts";
import { createCarModel, sootAt } from "./car_model.ts";
import { PIVOT } from "./car_parts.ts";
import { debris, throwOff } from "./debris.ts";
import { isAlive, type Racer } from "../shared/world.ts";
import { createWeaponModel, MOUNT, spinWeapon } from "./weapon_models.ts";
import {
  ALL_WALLS,
  ARCH_HEIGHT,
  ARCHES,
  centreline,
  isOverRoad,
  isStanding,
  LANDING,
  LANE_HALF_LENGTH,
  LANE_WIDTH,
  POST_OFFSET,
  POST_WIDTH,
  RAMP_HEIGHT,
  RAMP_LENGTH,
  ROAD,
  SEA_LEVEL,
  type Segment,
  type Standing,
  STARTS,
  STRAIGHT_HALF,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
  WALL_HEIGHT,
  WALL_THICKNESS,
  WALLS,
} from "../shared/track.ts";

export const scene = new THREE.Scene();
/** The sky, and what everything fades into between these distances. */
const FOG_COLOR = 0x6d8a9e;
const FOG_NEAR = 22;
const FOG_FAR = 160;
scene.background = new THREE.Color(FOG_COLOR);
scene.fog = new THREE.Fog(FOG_COLOR, FOG_NEAR, FOG_FAR);
/** For shaders of our own: how much gets through the fog, from 0 to 1. */
export const THROUGH_FOG = `
  float throughFog(float depth) {
    return 1.0 - smoothstep(float(${FOG_NEAR}), float(${FOG_FAR}), depth);
  }`;

export const camera = new THREE.PerspectiveCamera(65, 1, 0.5, 600);
/** For things that the ice doesn't reflect. */
export const NOT_REFLECTED = 1;
camera.layers.enable(NOT_REFLECTED);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.shadowMap.enabled = true;
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
document.body.append(renderer.domElement);

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

// Add up everything in a frame, including what the ice reflects.
renderer.info.autoReset = false;

export function render() {
  renderer.info.reset();
  renderer.render(scene, camera);
}

/** How much the last frame took to draw. */
export const drawn = () => renderer.info.render;

// It's snowing, so most of the light comes from the clouds. For darker shadows,
// move some of it to the sun.
scene.add(new THREE.HemisphereLight(0xdfefff, 0x8a9a80, 1.95));
const sun = new THREE.DirectionalLight(0xf6f1ea, 0.6);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
sun.shadow.normalBias = 0.05;
sun.shadow.radius = 6; // blurs the edges
Object.assign(sun.shadow.camera, {
  left: -75,
  right: 75,
  top: 75,
  bottom: -75,
  far: 200,
});
scene.add(sun, sun.target);

/** Where the sun is, from whatever it shines on. */
const SUN = new THREE.Vector3(40, 80, 25);

/** Shadows only cover the area around the group. */
export function moveSun(x: number, z: number) {
  // Coarse steps, so shadow edges don't shimmer while driving.
  sun.target.position.set(Math.round(x / 10) * 10, 0, Math.round(z / 10) * 10);
  sun.position.copy(sun.target.position).add(SUN);
}

function mesh(geo: THREE.BufferGeometry, color: number, shadow = true) {
  const m = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({
      color,
      roughness: 0.8,
      side: THREE.DoubleSide,
    }),
  );
  m.castShadow = shadow;
  m.receiveShadow = true;
  return m;
}

const SLAB_THICKNESS = 1.5;
/** Width of the paint along open edges. */
const EDGE_LINE = 0.4;

function box(
  size: [number, number, number],
  color: number,
  x: number,
  y: number,
  z: number,
  shadow = true,
) {
  const m = mesh(new THREE.BoxGeometry(...size), color, shadow);
  m.position.set(x, y, z);
  scene.add(m);
  return m;
}

/**
 * A wall standing just outside the road, with a painted top. Also the line to
 * paint along the edge when it isn't there.
 */
function buildWall({ x1, z1, x2, z2 }: Segment) {
  const length = Math.hypot(x2 - x1, z2 - z1);
  const dx = (x2 - x1) / length;
  const dz = (z2 - z1) / length;
  const t = WALL_THICKNESS;
  // Which side is the road on? Build on the other one.
  const midX = (x1 + x2) / 2;
  const midZ = (z1 + z2) / 2;
  const out = isOverRoad(midX + dz * 0.1, midZ - dx * 0.1) ? -1 : 1;
  const ox = dz * out * t / 2;
  const oz = -dx * out * t / 2;
  // Fill in the corners, except where that would stick out over the road.
  const extra = (x: number, z: number, way: number) =>
    isOverRoad(x + dx * way * t / 2 + ox, z + dz * way * t / 2 + oz) ? 0 : t;
  const before = extra(x1, z1, -1);
  const after = extra(x2, z2, 1);
  const shift = (after - before) / 2;
  const x = midX + ox + dx * shift;
  const z = midZ + oz + dz * shift;
  const wide = Math.abs(dx) * (length + before + after) + Math.abs(dz) * t;
  const long = Math.abs(dz) * (length + before + after) + Math.abs(dx) * t;
  const top = 0.15;
  const height = WALL_HEIGHT - top + SLAB_THICKNESS;
  const wall = new THREE.Group().add(
    box([wide, height, long], 0xf2f4f5, x, height / 2 - SLAB_THICKNESS, z),
    box([wide, top, long], 0xe0483e, x, WALL_HEIGHT - top / 2, z),
  );
  const line = box(
    [
      Math.abs(dx) * length + Math.abs(dz) * EDGE_LINE,
      0.02,
      Math.abs(dz) * length + Math.abs(dx) * EDGE_LINE,
    ],
    0xe0483e,
    midX - dz * out * EDGE_LINE / 2,
    0.01,
    midZ + dx * out * EDGE_LINE / 2,
    false,
  );
  scene.add(wall);
  return { wall, line };
}

/** Between poles, at most: across the road and along it. */
const POLE_GAP = 12;
const POLE_GAP_ALONG = 25;
/** From the edge of the road to the nearest poles. */
const POLE_INSET = 2;

/** Evenly spaced places between two edges, or just the middle if it's narrow. */
function polesBetween(a: number, b: number, gap: number) {
  const from = Math.min(a, b) + POLE_INSET;
  const length = Math.abs(b - a) - 2 * POLE_INSET;
  if (length < 4) return [(a + b) / 2];
  const gaps = Math.ceil(length / gap);
  return Array.from({ length: gaps + 1 }, (_, i) => from + length * i / gaps);
}

/** Poles from the sea up to the road. */
function buildSupports() {
  const poles = ROAD.flatMap(({ x1, z1, x2, z2 }) =>
    polesBetween(x1, x2, POLE_GAP).flatMap((x) =>
      polesBetween(z1, z2, POLE_GAP_ALONG).map((z) => ({ x, z }))
    )
  );
  const height = -SLAB_THICKNESS - SEA_LEVEL;
  drawTogether(
    new THREE.BoxGeometry(POST_WIDTH, height, POST_WIDTH),
    new THREE.MeshLambertMaterial({ color: 0x6f8794 }),
    poles.map(({ x, z }) =>
      new THREE.Matrix4().setPosition(x, SEA_LEVEL + height / 2, z)
    ),
  );
}

/** How dark the road's shadow on the sea is, and how far its edges blur. */
const SEA_SHADOW = 0.2;
const SEA_SHADOW_BLUR = 3;

/**
 * The road's shadow on the sea, which is too far away for the sun's own. Blurred
 * rectangles that touch add up to one blurred shape, without any seams.
 */
function buildSeaShadow() {
  const width = 2 * (TURN_RADIUS + TRACK_HALF_WIDTH + LANE_WIDTH + 20);
  const length = 2 * (STRAIGHT_HALF + 50);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: {
        roads: {
          value: ROAD.map(({ x1, z1, x2, z2 }) =>
            new THREE.Vector4(
              Math.min(x1, x2),
              Math.min(z1, z2),
              Math.max(x1, x2),
              Math.max(z1, z2),
            )
          ),
        },
      },
      vertexShader: `
        varying vec2 at;
        varying float depth;
        void main() {
          at = position.xz;
          vec4 seen = modelViewMatrix * vec4(position, 1.0);
          depth = -seen.z;
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: `
        uniform vec4 roads[${ROAD.length}];
        varying vec2 at;
        varying float depth;
        ${THROUGH_FOG}
        void main() {
          float shade = 0.0;
          vec2 blur = vec2(float(${SEA_SHADOW_BLUR}));
          for (int i = 0; i < ${ROAD.length}; i++) {
            vec2 part = smoothstep(-blur, blur, at - roads[i].xy) -
              smoothstep(-blur, blur, at - roads[i].zw);
            shade += part.x * part.y;
          }
          gl_FragColor = vec4(
            vec3(0.0),
            float(${SEA_SHADOW}) * shade * throughFog(depth)
          );
        }`,
      transparent: true,
      depthWrite: false,
    }),
  );
  // It falls away from the sun.
  shadow.position.copy(SUN).multiplyScalar(SEA_LEVEL / SUN.y);
  shadow.position.y += 0.05;
  scene.add(shadow);
}

/** Many copies of one shape, which is much quicker than separate objects. */
function drawTogether(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  places: THREE.Matrix4[],
) {
  const all = new THREE.InstancedMesh(geometry, material, places.length);
  places.forEach((place, i) => all.setMatrixAt(i, place));
  scene.add(all);
}

/** Posts from the sea to above the road, with a beam across. */
function buildArches() {
  const color = 0x8fa5b1;
  const top = ARCH_HEIGHT + POST_WIDTH;
  for (const { x, z } of ARCHES) {
    for (const way of [-1, 1]) {
      const post = x + way * POST_OFFSET;
      box(
        [POST_WIDTH, top - SEA_LEVEL, POST_WIDTH],
        color,
        post,
        (top + SEA_LEVEL) / 2,
        z,
      );
    }
    box(
      [2 * POST_OFFSET - POST_WIDTH, POST_WIDTH, POST_WIDTH],
      color,
      x,
      ARCH_HEIGHT + POST_WIDTH / 2,
      z,
    );
  }
}

/** Where the side lane and the landing strip start and end. */
const STRIPS = [[-LANE_HALF_LENGTH, LANE_HALF_LENGTH], [
  LANDING.z1,
  LANDING.z2,
]];

/** A wedge at the end of each side lane, with arrows up it. */
function buildRamps() {
  const slope = new THREE.Shape([
    new THREE.Vector2(0, 0),
    new THREE.Vector2(RAMP_LENGTH, 0),
    new THREE.Vector2(RAMP_LENGTH, RAMP_HEIGHT),
  ]);
  // Drawn from the side, then turned to run along z, centred on x.
  const wedge = new THREE.ExtrudeGeometry(slope, {
    depth: LANE_WIDTH,
    bevelEnabled: false,
  }).rotateY(-Math.PI / 2).translate(LANE_WIDTH / 2, 0, 0);
  const arrow = new THREE.ShapeGeometry(
    new THREE.Shape(
      [[-1.6, 0], [0, 1.4], [1.6, 0], [1.6, 0.8], [0, 2.2], [-1.6, 0.8]]
        .map(([x, y]) => new THREE.Vector2(x, y)),
    ),
  ).rotateX(Math.PI / 2);
  const angle = Math.atan2(RAMP_HEIGHT, RAMP_LENGTH);
  for (const way of [1, -1]) {
    const ramp = new THREE.Group().add(mesh(wedge, 0xa9cfde));
    for (const along of [1.5, 5, 8.5]) {
      const m = mesh(arrow, 0xf0a030, false);
      m.rotation.x = -angle;
      m.position.set(0, along * Math.tan(angle) + 0.03, along);
      ramp.add(m);
    }
    ramp.position.set(
      -way * (TURN_RADIUS + TRACK_HALF_WIDTH + LANE_WIDTH / 2),
      0,
      way * (LANE_HALF_LENGTH - RAMP_LENGTH),
    );
    ramp.rotation.y = way > 0 ? 0 : Math.PI;
    scene.add(ramp);
  }
}

function buildTrack() {
  const sea = mesh(new THREE.PlaneGeometry(1200, 1200), 0x1d4e6b, false);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA_LEVEL;
  // Or those of cars and boxes would show, as the road doesn't stop them.
  sea.receiveShadow = false;
  scene.add(sea);

  for (const { x1, z1, x2, z2 } of ROAD) {
    const slab = box(
      [Math.abs(x2 - x1), SLAB_THICKNESS, Math.abs(z2 - z1)],
      0xc4e2ee,
      (x1 + x2) / 2,
      -SLAB_THICKNESS / 2,
      (z1 + z2) / 2,
      false,
    );
    slab.material.roughness = 0.6;
  }

  const w = TRACK_HALF_WIDTH;
  // Painted edge lines: past these there is nothing.
  const edge = (x: number, z: number, wide: number, long: number) =>
    box([wide, 0.02, long], 0xe0483e, x, 0.01, z, false);
  const inset = EDGE_LINE / 2;
  for (const side of [-1, 1]) {
    const inner = side * (TURN_RADIUS - w + inset);
    edge(inner, 0, EDGE_LINE, STRAIGHT_HALF * 2);
    // The outer line goes round the side lane and the landing strip. These are
    // laid out for traffic towards +z, and turned round for the other side.
    const outer = TURN_RADIUS + w;
    let from = -STRAIGHT_HALF;
    for (const [z1, z2] of STRIPS) {
      const middle = -side * (z1 + z2) / 2;
      edge(
        side * (outer - inset),
        -side * (from + z1) / 2,
        EDGE_LINE,
        z1 - from,
      );
      for (const z of [z1 + inset, z2 - inset]) {
        edge(side * (outer + LANE_WIDTH / 2), -side * z, LANE_WIDTH, EDGE_LINE);
      }
      edge(side * (outer + LANE_WIDTH - inset), middle, EDGE_LINE, z2 - z1);
      from = z2;
    }
    edge(
      side * (outer - inset),
      -side * (from + STRAIGHT_HALF) / 2,
      EDGE_LINE,
      STRAIGHT_HALF - from,
    );
  }

  // Centre dashes give a sense of speed; bars count down to each turn.
  const paint = (
    x: number,
    z: number,
    wide: number,
    long: number,
    c: number,
  ) => {
    const m = mesh(new THREE.PlaneGeometry(wide, long), c, false);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.01, z);
    scene.add(m);
  };
  for (const side of [-1, 1]) {
    const x = side * TURN_RADIUS;
    for (let z = -STRAIGHT_HALF + 4; z < STRAIGHT_HALF; z += 8) {
      paint(x, z, 0.3, 3, 0x7fa9bd);
    }
    // Shorter dashes where cars can cross to the side lane, or back.
    for (const [z1, z2] of STRIPS) {
      const end = z2 === LANE_HALF_LENGTH ? z2 - RAMP_LENGTH : z2;
      for (let z = z1 + 2; z < end; z += 4) {
        paint(side * (TURN_RADIUS + w), -side * z, 0.3, 1.5, 0xf0a030);
      }
    }
    // Traffic goes towards +z on the x < 0 side, and back on the other.
    for (const before of [10, 20, 30]) {
      paint(x, -side * (STRAIGHT_HALF - before), w * 1.6, 0.5, 0xf0a030);
    }
  }
}
buildTrack();
buildRamps();
buildArches();
buildSupports();
buildSeaShadow();

const walls = WALLS.map(buildWall);

export function showWalls(standing: Standing) {
  walls.forEach(({ wall, line }, i) => {
    wall.visible = isStanding(standing, i);
    line.visible = !wall.visible;
  });
}
showWalls(ALL_WALLS);

const startLine = mesh(
  new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 2 - 0.8, 1).rotateX(-Math.PI / 2),
  0x20242c,
  false,
);
scene.add(startLine);

/** Move the start line to some progress along the lap. */
export function placeStartLine(start: number) {
  const { x, z } = centreline(start);
  startLine.position.set(x, 0.015, z);
}
placeStartLine(STARTS[0]);

scene.add(debris);

export type CarView = ReturnType<typeof createCarView>;

export function createCarView(id: number) {
  const model = createCarModel(id);
  const { root } = model;
  root.rotation.order = "YXZ";
  scene.add(root);

  let weapon: Weapon | null = null;
  let weaponModel: THREE.Group | null = null;
  function showWeapon(next: Weapon | null) {
    if (next === weapon) return;
    weapon = next;
    if (weaponModel) root.remove(weaponModel);
    weaponModel = next && createWeaponModel(next);
    if (!weaponModel) return;
    weaponModel.position.set(0, MOUNT.y - PIVOT, MOUNT.z);
    root.add(weaponModel);
  }

  return {
    update(pose: Pose, racer: Racer, dt: number) {
      const { car, input } = racer;
      showWeapon(isAlive(racer) ? racer.weapon : null);
      if (weaponModel && input.fire) spinWeapon(weaponModel, dt);
      root.position.set(pose.x, pose.y + PIVOT, pose.z);
      root.rotation.set(pose.pitch, pose.heading, pose.roll);
      const speed = car.vx * Math.sin(car.heading) +
        car.vz * Math.cos(car.heading);
      const color = carColor(id);
      const lost = model.update({
        color,
        health: isAlive(racer) ? racer.health : 0,
        steer: input.steer,
        // The handbrake locks them.
        rolled: input.handbrake ? 0 : speed * dt,
      }, dt);
      for (const panel of lost) {
        throwOff(panel, root, car, color, sootAt(racer.health), PIVOT);
      }
    },
    remove() {
      showWeapon(null);
      scene.remove(root);
      model.dispose();
    },
  };
}
