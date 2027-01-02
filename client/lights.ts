/**
 * Headlights, tail lights and brake lights, with trails. They fail one by one
 * as the car gets damaged. Only for show.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { axesOf } from "../shared/body.ts";
import { isAirborne, isFlipped } from "../shared/sim.ts";
import { heightNear, MAX_PLAYERS, ROAD, surfaceAt } from "../shared/track.ts";
import { followed } from "../shared/view.ts";
import { isAlive, leaderOf, MAX_HEALTH, type Racer } from "../shared/world.ts";
import { PIVOT } from "./car_parts.ts";
import { type Beam, shine } from "./headlights.ts";
import { onLeave } from "./leftovers.ts";
import { night } from "./night.ts";
import type { Pose, Prediction } from "./prediction.ts";
import { camera, NOT_REFLECTED, onWharf, scene, THROUGH_FOG } from "./scene.ts";

type Kind = "off" | "head" | "tail" | "brake";
interface Look {
  color: THREE.Color;
  /** Across, in metres, of the glow around it. */
  glow: number;
  glowOpacity: number;
  /** Of the trail, where it starts: in metres, as if it were on the car. */
  width: number;
  opacity: number;
}
const LOOKS: Record<Kind, Look> = {
  off: look(0x3a3434, 0, 0, 0, 0),
  head: look(0xfff0b8, 1.5, 0.75, 0.22, 0.6),
  tail: look(0xd01818, 0.7, 0.45, 0.16, 0.5),
  brake: look(0xff2010, 1.7, 0.85, 0.3, 0.85),
};
function look(
  color: number,
  glow: number,
  glowOpacity: number,
  width: number,
  opacity: number,
): Look {
  return { color: new THREE.Color(color), glow, glowOpacity, width, opacity };
}

/** On the front and back of the body, measured from the ground. */
const LAMPS = [
  { x: -0.56, y: 0.68, z: 1.61 },
  { x: 0.56, y: 0.68, z: 1.61 },
  { x: -0.5, y: 0.7, z: -1.72 },
  { x: 0.5, y: 0.7, z: -1.72 },
];
/** Where the light on the road starts, in front of the middle of the car. */
const NOSE = 1.7;
const MOST_LAMPS = MAX_PLAYERS * LAMPS.length;

/** Trails follow where lights were on the screen for this long. */
const TRAIL_SECONDS = 0.4;
/**
 * The camera keeps up with the cars, so on its own that shows swerves but not
 * speed. So trails also slip back by this much of the road's movement.
 */
const SLIP = 0.07;
/** They're made of pieces at least this long, in half screen heights. */
const PIECE_LENGTH = 0.006;
/** Moving further than this between frames means that the view has cut. */
const JUMP = 0.4;
const MOST_POINTS = 48;

/** Light on the road: how far it reaches, and how wide it gets. */
const BEAM_LENGTH = 11;
const BEAM_WIDTH = 6;
const BEAM_OPACITY = 0.5;
/** At night it's this many times as long and wide, and this bright. */
const NIGHT_LONGER = 3;
const NIGHT_WIDER = 1.5;
const NIGHT_OPACITY = 0.3;
/** How long it takes for real light to replace that, or the other way round. */
const TAKE_OVER_SECONDS = 0.4;
/** And the glow around lights is this much bigger. */
const NIGHT_GLOW = 1.5;
/** Above the ice, so that it isn't lost under the reflections. */
const BEAM_HEIGHT = 0.045;
/** It bends with the road, in this many pieces across and along. */
const BEAM_COLUMNS = 4;
const BEAM_ROWS = 10;

/** The part of full health where each light fails, in some order per car. */
const FAILS_AT = [0.7, 0.5, 0.32, 0.15];
/** They flicker for this much before that. */
const FLICKERS_FOR = 0.13;
/** The part of that time when they're out, and how often that changes. */
const FLICKER_OUT = 0.45;
const FLICKERS_PER_SECOND = 14;

function works({ id, health }: Racer, lamp: number) {
  // A different one goes first on each car.
  const spare = health / MAX_HEALTH -
    FAILS_AT[(lamp * 3 + id) % LAMPS.length];
  if (spare <= 0 || spare > FLICKERS_FOR) return spare > 0;
  // Not really random, but it looks it.
  const moment = Math.floor(performance.now() / 1000 * FLICKERS_PER_SECOND);
  const seed = moment * 12.9898 + (id * LAMPS.length + lamp) * 78.233;
  return Math.abs(Math.sin(seed) * 43758) % 1 > FLICKER_OUT;
}

function kindOf(racer: Racer, lamp: number, locked: boolean): Kind {
  const isFront = LAMPS[lamp].z > 0;
  if (!isAlive(racer) || !works(racer, lamp)) return "off";
  if (isFront) return "head";
  const { car, input } = racer;
  const forwards = car.vx * Math.sin(car.heading) +
    car.vz * Math.cos(car.heading);
  // They're held still during the countdown.
  const braking = locked || input.handbrake ||
    (input.throttle < 0 && forwards > 0.5);
  return braking ? "brake" : "tail";
}

/** At the front, and at the back. */
const lamps = [
  new THREE.SphereGeometry(1, 14, 8).scale(0.2, 0.1, 0.12),
  new THREE.BoxGeometry(0.42, 0.1, 0.05),
].map((shape) =>
  new THREE.InstancedMesh(shape, new THREE.MeshBasicMaterial(), MOST_LAMPS)
);
for (const some of lamps) {
  some.frustumCulled = false;
  scene.add(some);
}

const dynamic = (count: number, size: number) =>
  new THREE.BufferAttribute(new Float32Array(count * size), size)
    .setUsage(THREE.DynamicDrawUsage);

const SEE_THROUGH = {
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
};

// Glows: soft discs that always face the camera.
const glowPlaces = dynamic(MOST_LAMPS, 3);
const glowColors = dynamic(MOST_LAMPS, 4);
const glowSizes = dynamic(MOST_LAMPS, 1);
const glows = new THREE.Points(
  new THREE.BufferGeometry()
    .setAttribute("position", glowPlaces)
    .setAttribute("tint", glowColors)
    .setAttribute("size", glowSizes),
  new THREE.ShaderMaterial({
    ...SEE_THROUGH,
    uniforms: { zoom: { value: 1 } },
    vertexShader: `
      attribute vec4 tint;
      attribute float size;
      uniform float zoom;
      varying vec4 vTint;
      ${THROUGH_FOG}
      void main() {
        vTint = tint;
        vec4 seen = viewMatrix * vec4(position, 1.0);
        vTint.a *= throughFog(-seen.z);
        gl_PointSize = zoom * size / -seen.z;
        // Nearer than the lamp, or the car would cut into it.
        seen.xyz *= 1.0 - 0.3 / length(seen.xyz);
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      varying vec4 vTint;
      void main() {
        float inside = max(0.0, 1.0 - 2.0 * length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(vTint.rgb, vTint.a * inside * inside);
        #include <colorspace_fragment>
      }`,
  }),
);
const drawn = new THREE.Vector2();
glows.onBeforeRender = (renderer) => {
  renderer.getDrawingBufferSize(drawn);
  glows.material.uniforms.zoom.value = drawn.y / 2 /
    Math.tan(camera.fov * Math.PI / 360);
};

// Trails: ribbons laid straight onto the screen.
const TRAIL_CORNERS = MOST_LAMPS * MOST_POINTS * 2;
const trailPlaces = dynamic(TRAIL_CORNERS, 3);
const trailColors = dynamic(TRAIL_CORNERS, 4);
const trailFaces = new THREE.BufferAttribute(
  new Uint16Array(MOST_LAMPS * MOST_POINTS * 6),
  1,
).setUsage(THREE.DynamicDrawUsage);
const trailShape = new THREE.BufferGeometry()
  .setAttribute("position", trailPlaces)
  .setAttribute("tint", trailColors)
  .setIndex(trailFaces);
const trails = new THREE.Mesh(
  trailShape,
  new THREE.ShaderMaterial({
    ...SEE_THROUGH,
    vertexShader: `
      attribute vec4 tint;
      varying vec4 vTint;
      void main() {
        vTint = tint;
        gl_Position = vec4(position, 1.0);
      }`,
    fragmentShader: `
      varying vec4 vTint;
      void main() {
        gl_FragColor = vTint;
        #include <colorspace_fragment>
      }`,
  }),
);

// Light on the road in front: one sheet per car, for both headlights.
const sheet = new THREE.PlaneGeometry(1, 1, BEAM_COLUMNS, BEAM_ROWS)
  .rotateX(-Math.PI / 2).translate(0, 0, 0.5)
  .scale(BEAM_WIDTH, 1, BEAM_LENGTH);
const sheetPlaces = sheet.getAttribute("position");
const sheetFaces = sheet.index!;
const beamPlaces = dynamic(MAX_PLAYERS * sheetPlaces.count, 3);
/** How bright it is there. None beyond the edge of the road. */
const beamLight = dynamic(MAX_PLAYERS * sheetPlaces.count, 1);
const beams = new THREE.Mesh(
  new THREE.BufferGeometry()
    .setAttribute("position", beamPlaces)
    .setAttribute("light", beamLight)
    .setAttribute(
      "at",
      new THREE.Float32BufferAttribute(
        Array.from({ length: MAX_PLAYERS * sheetPlaces.count }, (_, i) => [
          sheetPlaces.getX(i % sheetPlaces.count) / BEAM_WIDTH * 2,
          sheetPlaces.getZ(i % sheetPlaces.count) / BEAM_LENGTH,
        ]).flat(),
        2,
      ),
    )
    .setIndex(
      Array.from(
        { length: MAX_PLAYERS * sheetFaces.count },
        (_, i) =>
          sheetFaces.getX(i % sheetFaces.count) +
          Math.floor(i / sheetFaces.count) * sheetPlaces.count,
      ),
    ),
  new THREE.ShaderMaterial({
    ...SEE_THROUGH,
    uniforms: {
      onWharf,
      color: { value: LOOKS.head.color },
      opacity: { value: BEAM_OPACITY },
      road: {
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
      attribute vec2 at;
      attribute float light;
      varying vec2 vAt;
      varying vec2 vWorld;
      varying float vClear;
      varying float vBright;
      ${THROUGH_FOG}
      void main() {
        vAt = at;
        vBright = light;
        vWorld = position.xz;
        vec4 seen = viewMatrix * vec4(position, 1.0);
        vClear = throughFog(-seen.z);
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      uniform vec3 color;
      uniform float opacity;
      uniform bool onWharf;
      uniform vec4 road[${ROAD.length}];
      varying vec2 vAt;
      varying vec2 vWorld;
      varying float vClear;
      varying float vBright;
      void main() {
        // There's nothing to light up beyond the edge.
        bool lit = !onWharf;
        for (int i = 0; i < ${ROAD.length}; i++) {
          vec4 r = road[i];
          lit = lit || (vWorld.x >= r.x && vWorld.y >= r.y &&
            vWorld.x <= r.z && vWorld.y <= r.w);
        }
        if (!lit) discard;
        float spread = mix(0.3, 1.0, vAt.y);
        float side = 1.0 - smoothstep(0.25, 1.0, abs(vAt.x) / spread);
        float along = (1.0 - vAt.y) * smoothstep(0.0, 0.08, vAt.y);
        gl_FragColor = vec4(color, opacity * side * along * vClear * vBright);
        #include <colorspace_fragment>
      }`,
  }),
);

for (const object of [beams, trails, glows]) {
  object.frustumCulled = false;
  // Trails are only right for the view they were made for.
  object.layers.set(NOT_REFLECTED);
  scene.add(object);
}
trails.renderOrder = 1;
glows.renderOrder = 2;

/** Where a light was on the screen. Across and up go from -1 to 1. */
interface Point {
  x: number;
  y: number;
  z: number;
  /** Where that was in the world, and where it would be on the screen now. */
  place: THREE.Vector3;
  shown: THREE.Vector3;
  /** Half the width of the trail here, in half screen heights. */
  half: number;
  age: number;
}
let paths = new Map<number, Point[]>();
onLeave(() => paths.clear());

const matrix = new THREE.Matrix4();
const scale = new THREE.Vector3();
const seen = new THREE.Vector3();

/** Where a light is on the screen, or null if it's behind the camera. */
function onScreen(place: THREE.Vector3, width: number): Point | null {
  const depth = -seen.copy(place).applyMatrix4(camera.matrixWorldInverse).z;
  if (depth < camera.near) return null;
  const { x, y, z } = seen.applyMatrix4(camera.projectionMatrix);
  const half = width / 2 / depth / Math.tan(camera.fov * Math.PI / 360);
  return { x, y, z, place, shown: seen.clone(), half, age: 0 };
}

const apart = (a: Point, b: Point) =>
  Math.hypot((a.x - b.x) * camera.aspect, a.y - b.y);

/** Move a trail on. The first point is always where the light is now. */
function follow(path: Point[], now: Point, dt: number) {
  for (const p of path) {
    p.age += dt;
    const moved = onScreen(p.place, 0);
    // Anything that we've gone past is off the screen anyway.
    if (!moved) p.age = Infinity;
    else {
      for (const k of ["x", "y", "z"] as const) {
        p[k] += (moved[k] - p.shown[k]) * SLIP;
      }
      p.shown = moved.shown;
    }
  }
  const [last, before] = path;
  if (!last || apart(last, now) > JUMP) return [now];
  // The last point only stays if it's far enough from the one before.
  const rest = before && apart(last, before) < PIECE_LENGTH
    ? path.slice(1)
    : path;
  return [now, ...rest.filter((p) => p.age < TRAIL_SECONDS)]
    .slice(0, MOST_POINTS);
}

let corners = 0;
let faces = 0;

function drawTrail(path: Point[], { color, opacity }: Look) {
  if (path.length < 2) return;
  path.forEach((p, i) => {
    const ahead = path[Math.max(0, i - 1)];
    const behind = path[Math.min(path.length - 1, i + 1)];
    const across = (ahead.x - behind.x) * camera.aspect;
    const up = ahead.y - behind.y;
    const length = Math.hypot(across, up) || 1;
    const left = 1 - p.age / TRAIL_SECONDS;
    const half = p.half * left / length;
    for (const side of [-1, 1]) {
      trailPlaces.setXYZ(
        corners,
        p.x - up * half * side / camera.aspect,
        p.y + across * half * side,
        p.z,
      );
      trailColors.setXYZW(
        corners++,
        color.r,
        color.g,
        color.b,
        opacity * left,
      );
    }
    if (i === 0) return;
    const c = corners - 4;
    for (const corner of [0, 1, 2, 2, 1, 3]) {
      trailFaces.setX(faces++, c + corner);
    }
  });
}

const spot = new THREE.Vector3();

/** Lay a beam along the road, or up the ramp, in front of a car. */
function placeBeam(
  index: number,
  { x, z, heading, size }: Pose,
  brightness: number,
) {
  const ground = surfaceAt(x, z);
  if (!ground) return false;
  const up = new THREE.Vector3(...ground.normal);
  const front = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const left = up.clone().cross(front).normalize();
  front.copy(left).cross(up);
  const nose = NOSE * size;
  matrix.makeBasis(left, up, front).scale(
    night.value
      ? scale.set(size * NIGHT_WIDER, 1, size * NIGHT_LONGER)
      : scale.set(size, 1, size),
  ).setPosition(
    x + front.x * nose,
    ground.y + front.y * nose + BEAM_HEIGHT,
    z + front.z * nose,
  );
  for (let i = 0; i < sheetPlaces.count; i++) {
    spot.fromBufferAttribute(sheetPlaces, i).applyMatrix4(matrix);
    let light = brightness;
    // The wharf is flat, and its edges are cut out when it's drawn.
    if (!onWharf.value) {
      const below = surfaceAt(spot.x, spot.z);
      spot.y = (below?.y ?? heightNear(spot.x, spot.z)) + BEAM_HEIGHT;
      if (!below) light = 0;
    }
    const corner = index * sheetPlaces.count + i;
    beamPlaces.setXYZ(corner, spot.x, spot.y, spot.z);
    beamLight.setX(corner, light);
  }
  return true;
}

/** How much of their light is real, by car. The rest is painted on the road. */
const shining = new Map<number, number>();
onLeave(() => shining.clear());

/**
 * At night, the headlights of those who play here really light things up. So do
 * those of whoever leads, as that's where the camera goes.
 */
function updateShining(game: Prediction | null, dt: number) {
  const ours = game?.locals.filter(isAlive).map((r) => r.id) ?? [];
  const leader = game &&
    leaderOf({ ...game.world, racers: followed(game.world) });
  const wanted = new Set(night.value ? [...ours, leader?.id] : []);
  for (const { id } of game?.racers ?? []) {
    const part = shining.get(id) ?? 0;
    const next = wanted.has(id)
      ? Math.min(1, part + dt / TAKE_OVER_SECONDS)
      : Math.max(0, part - dt / TAKE_OVER_SECONDS);
    if (next > 0 && night.value) shining.set(id, next);
    else shining.delete(id);
  }
}

/** Call once the camera is in place. */
export function updateLights(
  game: Prediction | null,
  alpha: number,
  dt: number,
) {
  camera.updateMatrixWorld();
  const before = paths;
  paths = new Map();
  corners = faces = 0;
  let lit = 0;
  let count = 0;
  for (const some of lamps) some.count = 0;
  updateShining(game, dt);
  const real: Beam[] = [];
  const bigger = night.value ? NIGHT_GLOW : 1;
  beams.material.uniforms.opacity.value = night.value
    ? NIGHT_OPACITY
    : BEAM_OPACITY;
  for (const racer of game?.racers ?? []) {
    const pose = game!.pose(racer.id, alpha);
    const { size } = pose;
    const [left, up, front] = axesOf(pose)
      .map((axis) => new THREE.Vector3(...axis));
    let headlights = 0;
    const middle = new THREE.Vector3();
    LAMPS.forEach((lamp, i) => {
      const kind = kindOf(racer, i, game!.world.locked > 0);
      const { color, glow, glowOpacity, width } = LOOKS[kind];
      const place = new THREE.Vector3(pose.x, pose.y + PIVOT * size, pose.z)
        .addScaledVector(left, lamp.x * size)
        .addScaledVector(up, (lamp.y - PIVOT) * size)
        .addScaledVector(front, lamp.z * size);
      matrix.makeBasis(left, up, front).scale(scale.setScalar(size))
        .setPosition(place);
      const shape = lamps[lamp.z > 0 ? 0 : 1];
      shape.setMatrixAt(shape.count, matrix);
      shape.setColorAt(shape.count++, color);
      if (lamp.z > 0 && kind !== "off") {
        headlights++;
        middle.add(place);
      }
      glowPlaces.setXYZ(count, place.x, place.y, place.z);
      glowColors.setXYZW(count, color.r, color.g, color.b, glowOpacity);
      glowSizes.setX(count, glow * size * bigger);
      count++;

      const now = onScreen(place, width * size);
      if (kind === "off" || !now) return;
      const key = racer.id * LAMPS.length + i;
      const path = follow(before.get(key) ?? [], now, dt);
      paths.set(key, path);
      drawTrail(path, LOOKS[kind]);
    });
    const part = shining.get(racer.id) ?? 0;
    if (part > 0 && headlights > 0) {
      middle.divideScalar(headlights);
      real.push({ from: middle, front, working: headlights, part });
    }
    const shines = isAlive(racer) && !isAirborne(racer.car) &&
      !isFlipped(racer.car);
    // Half as bright with only one.
    const painted = headlights / 2 * (1 - part);
    if (shines && painted > 0 && placeBeam(lit, pose, painted)) lit++;
  }

  // Ours first, if there are more than there are lights.
  shine(real.sort((a, b) => b.part - a.part));
  beams.geometry.setDrawRange(0, lit * sheetFaces.count);
  glows.geometry.setDrawRange(0, count);
  trailShape.setDrawRange(0, faces);
  for (
    const changed of [
      ...lamps.flatMap((l) => [l.instanceMatrix, l.instanceColor]),
      beamPlaces,
      beamLight,
      glowPlaces,
      glowColors,
      glowSizes,
      trailPlaces,
      trailColors,
      trailFaces,
    ]
  ) if (changed) changed.needsUpdate = true;
}
