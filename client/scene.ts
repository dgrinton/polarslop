// @ts-types="@types/three"
import * as THREE from "three";
import { FIELD_OF_VIEW } from "../shared/view.ts";
import type { MaterialName } from "../shared/materials.ts";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Weapon } from "../shared/weapons.ts";
import { alarmOf, BOMB_COLOR, createFuse } from "./fuse.ts";
import { carColor } from "./colors.ts";
import { drape } from "./drape.ts";
import type { Pose } from "./prediction.ts";
import { createCarModel, sootAt, wheelMesh } from "./car_model.ts";
import { PIVOT } from "./car_parts.ts";
import { debris, throwOff } from "./debris.ts";
import { isAlive, type Racer } from "../shared/world.ts";
import {
  createWeaponModel,
  MOUNT,
  spinRotors,
  spinWeapon,
} from "./weapon_models.ts";
import { spinOf } from "./spin.ts";
import {
  BENDS,
  centreline,
  headingAt,
  heightNear,
  isOverRoad,
  LANDING,
  LANE_HALF_LENGTH,
  LANE_WIDTH,
  POST_WIDTH,
  RAMP_LENGTH,
  ROAD,
  ROAD_THICKNESS,
  SEA_LEVEL,
  STARTS,
  STRAIGHT_HALF,
  surfaceAt,
  TRACK_HALF_WIDTH,
  TURN_RADIUS,
  WALLS,
} from "../shared/track.ts";
import { JETTY_FLOORS, QUAY } from "../shared/wharf.ts";
import { lampLit } from "./night.ts";

export const scene = new THREE.Scene();
/** Everything that's only there on the wharf. */
export const wharf = new THREE.Group();
scene.add(wharf);
/** For shaders: whether that's where we are. */
export const onWharf = { value: true };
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

export const camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.5, 600);
/** For things that the ice doesn't reflect. */
export const NOT_REFLECTED = 1;
camera.layers.enable(NOT_REFLECTED);
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  // For laptops that have two graphics chips.
  powerPreference: "high-performance",
});
renderer.shadowMap.enabled = true;
const fullRatio = () => Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(fullRatio());
// First, so that everything else is drawn over it, even when it is mirrored.
document.body.prepend(renderer.domElement);

function resize() {
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

/** How many pixels there are from top to bottom, when it's at its sharpest. */
export const fullHeight = () => innerHeight * fullRatio();

/** Draw this part of the pixels that the screen has, each way. */
export function setSharpness(part: number) {
  const ratio = part * fullRatio();
  if (ratio !== renderer.getPixelRatio()) renderer.setPixelRatio(ratio);
}

// Add up everything in a frame, including what the ice reflects.
renderer.info.autoReset = false;

export function render() {
  renderer.info.reset();
  renderer.render(scene, camera);
}

/** Leave out those that are lost in the fog. They have to stay where they are. */
export function hideInFog(meshes: (THREE.Mesh | THREE.InstancedMesh)[]) {
  for (const mesh of meshes) {
    // All of the copies, if there are several.
    const around = "isInstancedMesh" in mesh ? mesh : mesh.geometry;
    if (!around.boundingSphere) around.computeBoundingSphere();
    const { center, radius } = around.boundingSphere!;
    mesh.visible = center.distanceTo(camera.position) <
      (scene.fog as THREE.Fog).far + radius;
  }
}

/** In Tokyo, where some lights have to work out the fog for themselves. */
export const NIGHT_FOG = { near: 45, far: 390 };
/** The colour of the sky, and how far off the fog starts and ends. */
interface Weather {
  sky: THREE.Color;
  near: number;
  far: number;
  /** How bright the sky and the ground are, and the sun or the moon. */
  light?: {
    above: number;
    below: number;
    strength: number;
    sun: number;
    sunColor?: number;
  };
}
const DAYLIGHT = {
  above: 0xdfefff,
  below: 0x8a9a80,
  strength: 1.95,
  sun: 0.6,
  sunColor: 0xf6f1ea,
};
const WEATHER = {
  snowy: { sky: new THREE.Color(FOG_COLOR), near: FOG_NEAR, far: FOG_FAR },
  /** Clear enough to see the ski town from the top of the mountain. */
  alpine: { sky: new THREE.Color(0x86a3b8), near: 45, far: 330 },
  clear: { sky: new THREE.Color(0x9cc3e2), near: 90, far: 480 },
  /** It snows, but the other side of the speedway can still be seen. */
  overcast: { sky: new THREE.Color(0xa9bdca), near: 50, far: 360 },
  /** The sky over a city that never gets dark. */
  night: {
    ...{ sky: new THREE.Color(0x342e52), ...NIGHT_FOG },
    light: { above: 0xb9b4ff, below: 0x8a5f6a, strength: 1.25, sun: 0.55 },
  },
} satisfies Record<string, Weather>;
/** With a clear moon, so that the road shows a little without any lamps. */
const MOONLIGHT = {
  above: 0x8fa8d8,
  below: 0x39435c,
  strength: 0.24,
  sun: 0.27,
  sunColor: 0xa9c0f0,
};
/** The same places in night mode. */
const AT_NIGHT: Record<keyof typeof WEATHER, Weather> = {
  snowy: {
    sky: new THREE.Color(0x0b121e),
    near: 30,
    far: 190,
    light: MOONLIGHT,
  },
  alpine: {
    sky: new THREE.Color(0x0a1120),
    near: 50,
    far: 330,
    light: MOONLIGHT,
  },
  /** Under floodlights, which are white and come from everywhere. */
  clear: {
    sky: new THREE.Color(0x070b14),
    near: 90,
    far: 480,
    light: {
      above: 0xe4ecff,
      below: 0x50586a,
      strength: 0.2,
      sun: 0.3,
      sunColor: 0xf2f5ff,
    },
  },
  overcast: {
    sky: new THREE.Color(0x0c141f),
    near: 50,
    far: 360,
    light: { ...MOONLIGHT, strength: 0.24 },
  },
  night: WEATHER.night,
};
export function showWeather(kind: keyof typeof WEATHER, isDark: boolean) {
  const { sky, near, far, light = DAYLIGHT }: Weather =
    (isDark ? AT_NIGHT : WEATHER)[kind];
  daylight.color.set(light.above);
  daylight.groundColor.set(light.below);
  daylight.intensity = light.strength;
  sun.intensity = light.sun;
  sun.color.set(light.sunColor ?? DAYLIGHT.sunColor);
  const fog = scene.fog as THREE.Fog;
  fog.color.copy(sky);
  (scene.background as THREE.Color).copy(sky);
  [fog.near, fog.far] = [near, far];
}

/** How much the last frame took to draw. */
export const drawn = () => renderer.info.render;

/** The graphics chip's name, without all that browsers put around it. */
export const graphicsChip = (() => {
  const gl = renderer.getContext();
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(
    gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
  );
  // Such as "ANGLE (Intel, Mesa Intel(R) Graphics (RPL-S), OpenGL ES 3.2)".
  const inside = name.match(/^ANGLE \([^,]*, (.*), [^,]*\)$/)?.[1] ?? name;
  return inside.replace(/\((R|TM)\)/gi, "").replace(/ Direct3D.*| \(0x.*/, "");
})();

/** How many pixels are drawn: more than the page has, on sharp screens. */
export const resolution = () =>
  `${renderer.domElement.width} × ${renderer.domElement.height}`;

// It's snowing, so most of the light comes from the clouds. For darker shadows,
// move some of it to the sun.
const daylight = new THREE.HemisphereLight(
  DAYLIGHT.above,
  DAYLIGHT.below,
  DAYLIGHT.strength,
);
scene.add(daylight);
const sun = new THREE.DirectionalLight(DAYLIGHT.sunColor, DAYLIGHT.sun);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.normalBias = 0.05;
sun.shadow.radius = 3; // blurs the edges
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
export function moveSun(x: number, y: number, z: number) {
  // Coarse steps, so shadow edges don't shimmer while driving.
  sun.target.position.set(
    Math.round(x / 10) * 10,
    Math.round(y / 10) * 10,
    Math.round(z / 10) * 10,
  );
  sun.position.copy(sun.target.position).add(SUN);
}

const materials = new Map<string, THREE.MeshStandardMaterial>();
/** One for each look, as it takes time to switch between them. */
function solid(color: number, roughness: number, vertexColors = false) {
  const key = `${color} ${roughness} ${vertexColors}`;
  let material = materials.get(key);
  if (!material) {
    material = lampLit(
      new THREE.MeshStandardMaterial({
        color,
        roughness,
        vertexColors,
        side: THREE.DoubleSide,
      }),
    );
    materials.set(key, material);
  }
  return material;
}

/**
 * Part of the road or the sea. These don't cast shadows, and they're too low
 * for the ice to reflect.
 */
function mesh(geo: THREE.BufferGeometry, color: number, roughness = 0.8) {
  const m = new THREE.Mesh(geo, solid(color, roughness));
  m.receiveShadow = true;
  m.layers.set(NOT_REFLECTED);
  return m;
}

/** Put meshes into the scene as few objects, which are quicker to draw. */
function addMerged(meshes: ReturnType<typeof mesh>[]) {
  const alike = Map.groupBy(meshes, (m) => m.material.roughness);
  for (const [roughness, group] of alike) {
    const shapes = group.map((m) => {
      m.updateMatrix();
      const shape = m.geometry.clone().applyMatrix4(m.matrix);
      const { count } = shape.getAttribute("position");
      const { r, g, b } = m.material.color;
      const colors = Array.from({ length: count }, () => [r, g, b]).flat();
      return shape.setAttribute(
        "color",
        new THREE.Float32BufferAttribute(colors, 3),
      );
    });
    const all = mesh(mergeGeometries(shapes), 0xffffff);
    all.material = solid(0xffffff, roughness, true);
    wharf.add(all);
  }
}

/** Width of the paint along open edges. */
const EDGE_LINE = 0.4;

function box(
  size: [number, number, number],
  color: number,
  x: number,
  y: number,
  z: number,
  roughness?: number,
) {
  const m = mesh(new THREE.BoxGeometry(...size), color, roughness);
  m.position.set(x, y, z);
  return m;
}

/** What to paint along the edge of the road when a wall isn't there. */
export function buildEdgeLine(wall: number) {
  const { x1, z1, x2, z2 } = WALLS[wall];
  const length = Math.hypot(x2 - x1, z2 - z1);
  const dx = (x2 - x1) / length;
  const dz = (z2 - z1) / length;
  const x = (x1 + x2) / 2;
  const z = (z1 + z2) / 2;
  const side = isOverRoad(x + dz * 0.1, z - dx * 0.1) ? 1 : -1;
  const line = box(
    [
      Math.abs(dx) * length + Math.abs(dz) * EDGE_LINE,
      0.02,
      Math.abs(dz) * length + Math.abs(dx) * EDGE_LINE,
    ],
    0xe0483e,
    x + dz * side * EDGE_LINE / 2,
    0.01,
    z - dx * side * EDGE_LINE / 2,
  );
  wharf.add(line);
  return line;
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
  const height = -ROAD_THICKNESS - SEA_LEVEL;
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

/** What casts it. */
const SHADES = [...ROAD, ...JETTY_FLOORS];

/**
 * The road's shadow on the sea, which is too far away for the sun's own. Blurred
 * rectangles that touch add up to one blurred shape, without any seams.
 */
function buildSeaShadow() {
  const width = 2 * -QUAY.x2;
  const length = 2 * (STRAIGHT_HALF + 50);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2),
    new THREE.ShaderMaterial({
      uniforms: {
        roads: {
          value: SHADES.map(({ x1, z1, x2, z2 }) =>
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
        uniform vec4 roads[${SHADES.length}];
        varying vec2 at;
        varying float depth;
        ${THROUGH_FOG}
        void main() {
          float shade = 0.0;
          vec2 blur = vec2(float(${SEA_SHADOW_BLUR}));
          for (int i = 0; i < ${SHADES.length}; i++) {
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
  shadow.layers.set(NOT_REFLECTED);
  wharf.add(shadow);
}

/** Many copies of one shape, which is much quicker than separate objects. */
function drawTogether(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  places: THREE.Matrix4[],
) {
  const all = new THREE.InstancedMesh(geometry, material, places.length);
  places.forEach((place, i) => all.setMatrixAt(i, place));
  all.layers.set(NOT_REFLECTED);
  wharf.add(all);
}

/** Where the side lane and the landing strip start and end. */
const STRIPS = [[-LANE_HALF_LENGTH, LANE_HALF_LENGTH], [
  LANDING.z1,
  LANDING.z2,
]];

/** Only the ice reflects things: see ice.ts. */
export const ROAD_COLORS: Record<MaterialName, number> = {
  ice: 0xc4e2ee,
  snow: 0xf4f8fa,
  asphalt: 0x59626b,
  concrete: 0x98a3a9,
  rock: 0x76828d,
  grass: 0x5f8f45,
};

function buildTrack() {
  const sea = mesh(new THREE.PlaneGeometry(1200, 1200), 0x1d4e6b);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = SEA_LEVEL;
  // Or those of cars and boxes would show, as the road doesn't stop them.
  sea.receiveShadow = false;
  wharf.add(sea);

  const parts: ReturnType<typeof mesh>[] = [];

  for (const { x1, z1, x2, z2, material } of ROAD) {
    parts.push(box(
      [Math.abs(x2 - x1), ROAD_THICKNESS, Math.abs(z2 - z1)],
      ROAD_COLORS[material],
      (x1 + x2) / 2,
      -ROAD_THICKNESS / 2,
      (z1 + z2) / 2,
      0.6,
    ));
  }

  for (const outline of BENDS) {
    const shape = new THREE.Shape(
      outline.map(([x, z]) => new THREE.Vector2(x, -z)),
    );
    const bend = mesh(
      new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2),
      ROAD_COLORS.ice,
      0.6,
    );
    bend.position.y = 0.01;
    parts.push(bend);
  }

  const w = TRACK_HALF_WIDTH;
  // Painted edge lines: past these there is nothing.
  const edge = (x: number, z: number, wide: number, long: number) =>
    parts.push(box([wide, 0.02, long], 0xe0483e, x, 0.01, z));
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
    const m = mesh(new THREE.PlaneGeometry(wide, long), c);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.01, z);
    parts.push(m);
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
  addMerged(parts);
}
buildTrack();
buildSupports();
buildSeaShadow();

const startLine = mesh(
  new THREE.PlaneGeometry(TRACK_HALF_WIDTH * 2 - 0.8, 1, 16)
    .rotateX(-Math.PI / 2),
  0x20242c,
);
startLine.frustumCulled = false;
scene.add(startLine);

const UP = new THREE.Vector3(0, 1, 0);
const turned = new THREE.Quaternion();
const tilt = new THREE.Vector3();

/** Lay something flat down this far above the road, on whatever slope it has. */
export function lieOn(
  object: THREE.Object3D,
  x: number,
  z: number,
  height: number,
  heading = 0,
) {
  const ground = surfaceAt(x, z);
  object.position.set(x, (ground?.y ?? heightNear(x, z)) + height, z);
  object.quaternion.setFromAxisAngle(UP, heading);
  // Paint and oil only lie on the level part of the wharf.
  if (!ground || onWharf.value) return;
  tilt.set(...ground.normal);
  object.quaternion.premultiply(turned.setFromUnitVectors(UP, tilt));
}

/** Move the start line to some progress along the lap. */
export function placeStartLine(start: number) {
  const { x, z } = centreline(start);
  drape(startLine, { x, z, height: 0.015, heading: headingAt(start) });
}
placeStartLine(STARTS[0]);

scene.add(debris, wheelMesh);

/** How much faster the rear wheels turn when they've fully broken loose. */
const SPUN_SPEED = 12;

export type CarView = ReturnType<typeof createCarView>;

export function createCarView(id: number) {
  const model = createCarModel(id);
  const { root } = model;
  root.rotation.order = "YXZ";
  scene.add(root);
  const fuse = createFuse();
  fuse.root.position.y = -PIVOT;
  root.add(fuse.root);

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
    update(pose: Pose, racer: Racer, isFlying: boolean, dt: number) {
      const { car, input } = racer;
      showWeapon(isAlive(racer) ? racer.weapon : null);
      if (weaponModel && input.fire) spinWeapon(weaponModel, dt);
      root.position.set(pose.x, pose.y + PIVOT * pose.size, pose.z);
      root.scale.setScalar(pose.size);
      root.rotation.set(pose.pitch, pose.heading, pose.roll);
      if (weaponModel && weapon === "quadcopter") {
        spinRotors(weaponModel, isFlying, dt);
      }
      const speed = car.vx * Math.sin(car.heading) +
        car.vz * Math.cos(car.heading);
      const isBomb = isAlive(racer) && racer.fuse > 0;
      const color = isBomb ? BOMB_COLOR : carColor(id);
      fuse.update(isBomb ? racer.fuse : 0);
      const lost = model.update({
        color,
        health: isAlive(racer) ? racer.health : 0,
        steer: input.steer,
        // Sliding counts too, or they'd stop while the car slides sideways.
        rolled: Math.hypot(car.vx, car.vz) * (speed < 0 ? -dt : dt) / pose.size,
        spun: spinOf(racer) * SPUN_SPEED * dt / pose.size,
        handbrake: input.handbrake,
        alarm: isBomb ? alarmOf(racer.fuse) : 0,
      }, dt);
      model.placeWheels();
      for (const panel of lost) {
        throwOff(panel, root, car, color, sootAt(racer.health), PIVOT);
      }
    },
    remove() {
      showWeapon(null);
      scene.remove(root);
      fuse.dispose();
      model.dispose();
    },
  };
}
