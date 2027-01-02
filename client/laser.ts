/** The laser cannon's beam, while it charges and when it goes off. */
// @ts-types="@types/three"
import * as THREE from "three";
import { spotOn } from "../shared/body.ts";
import { heightAbove, MAX_PLAYERS } from "../shared/track.ts";
import {
  CHARGE_TICKS,
  LASER_RADIUS,
  LASER_RANGE,
  laserEnd,
  laserHits,
  MOUTHS,
  shooterOf,
} from "../shared/weapons.ts";
import { type Effect, isAlive } from "../shared/world.ts";
import { flash, glow, halo } from "./effects.ts";
import { onLeave } from "./leftovers.ts";
import { burnLine } from "./marks.ts";
import { motes, NOISE, spread } from "./particles.ts";
import type { Prediction } from "./prediction.ts";
import { scene } from "./scene.ts";
import { addSpark, burst } from "./sparks.ts";

type LaserShot = Extract<Effect, { toX: number }>;

export const LASER_COLOR = 0x18f0a0;
const COLOR = new THREE.Color(LASER_COLOR);
const PALE = new THREE.Color(0xc8ffe8);

/** How wide the beam is as it starts to charge, and just before it fires. */
const THINNEST = 0.05;
const THICKEST = 0.28;
/** How long a shot lasts, and the part of that for which it's at its widest. */
const SHOT_SECONDS = 0.95;
const FULL = 0.4;
/** As its car gets this close to where it ended, in metres, it shrinks away. */
const SHRINKS_FROM = 8;
/** The glow is this much wider than the beam itself. */
const GLOW_WIDTH = 1.9;
/** It burns the road if its far end is no higher than this above it. */
const BURNS_BELOW = 1.3;
/** Rings that a shot sends along the beam. */
const RINGS = 7;
/** Bits of light that get sucked in while charging, from this far away. */
const BITS = 28;
const BITS_FROM = 1.7;

const beamGeometry = new THREE.CylinderGeometry(1, 1, 1, 24, 1, true)
  .rotateX(Math.PI / 2).translate(0, 0, 0.5);
const ringGeometry = new THREE.TorusGeometry(1, 0.045, 6, 40);
const bitGeometry = new THREE.IcosahedronGeometry(0.045, 0);
const bitMaterial = glow(LASER_COLOR);

const glowMaterial = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      color: { value: COLOR },
      time: { value: 0 },
      /** In metres, so that the pattern isn't stretched. */
      length: { value: 1 },
      strength: { value: 1 },
    },
    vertexShader: `
      uniform float length;
      varying float vAlong;
      varying float vAround;
      varying vec3 vNormal;
      varying vec3 vAxis;
      varying vec3 vSeen;
      void main() {
        vAlong = position.z * length;
        vAround = atan(position.x, position.y);
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        vNormal = normalMatrix * normal;
        vAxis = normalMatrix * vec3(0.0, 0.0, 1.0);
        vSeen = seen.xyz;
        gl_Position = projectionMatrix * seen;
      }`,
    fragmentShader: `
      uniform vec3 color;
      uniform float time;
      uniform float strength;
      varying float vAlong;
      varying float vAround;
      varying vec3 vNormal;
      varying vec3 vAxis;
      varying vec3 vSeen;
      ${NOISE}
      void main() {
        // From 0 at its sides to 1 in the middle, even when looking along it.
        vec3 look = normalize(vSeen);
        float facing = min(1.0, abs(dot(normalize(vNormal), look)) /
          max(0.02, length(cross(normalize(vAxis), look))));
        float churn = noise(vec2(sin(vAround) * 2.0 + cos(vAround),
          vAlong * 0.7 - time * 38.0));
        // Two strands that wind round it.
        float strand = pow(0.5 + 0.5 *
          sin(vAround * 2.0 + vAlong * 1.6 - time * 34.0), 6.0);
        float middle = smoothstep(0.1, 1.0, facing);
        float light = middle * (0.35 + 0.5 * churn) + strand * 0.5 * facing;
        // White hot in the middle.
        float core = smoothstep(0.8, 0.97, facing + (churn - 0.5) * 0.12);
        vec3 hot = mix(color, vec3(0.92, 1.0, 0.97),
          max(core, smoothstep(0.55, 1.1, light)));
        gl_FragColor = vec4(hot, min(1.0, (light + core) * strength));
        #include <colorspace_fragment>
      }`,
  });

/** One for each player, both for charging and firing. */
function createBeam() {
  const material = glowMaterial();
  const around = new THREE.Mesh(beamGeometry, material);
  /** A light at the end of the barrel. */
  const lamp = (color: number) => {
    const sprite = new THREE.Sprite(halo(color));
    // Or the road would cut it off in a straight line.
    sprite.material.depthTest = false;
    return sprite;
  };
  const light = lamp(LASER_COLOR);
  const ball = lamp(0xffffff);
  const ringMaterial = glow(LASER_COLOR, 0.8);
  const rings = Array.from(
    { length: RINGS },
    () => new THREE.Mesh(ringGeometry, ringMaterial),
  );
  const bits = new THREE.InstancedMesh(bitGeometry, bitMaterial, BITS);
  const root = new THREE.Group().add(
    around,
    light,
    ball,
    bits,
    ...rings,
  );
  root.rotation.order = "YXZ";
  // Its parts are stretched, which confuses the check for being in view.
  root.traverse((o) => o.frustumCulled = false);
  return { root, material, around, ball, light, bits, rings };
}

/** For warm_up.ts. */
export const createLaserSample = () => createBeam().root;

const beams = Array.from({ length: MAX_PLAYERS }, () => {
  const beam = createBeam();
  beam.root.visible = false;
  scene.add(beam.root);
  return beam;
});
type Beam = typeof beams[number];

function aim(
  { root, around, material }: Beam,
  from: THREE.Vector3Like,
  to: THREE.Vector3Like,
  width: number,
  time: number,
) {
  const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z];
  const length = Math.max(0.01, Math.hypot(dx, dy, dz));
  root.visible = true;
  root.position.copy(from);
  root.rotation.set(
    Math.atan2(-dy, Math.hypot(dx, dz)),
    Math.atan2(dx, dz),
    0,
  );
  around.scale.set(width * GLOW_WIDTH, width * GLOW_WIDTH, length);
  material.uniforms.length.value = length;
  material.uniforms.time.value = time;
  return length;
}

const place = new THREE.Matrix4();

/** Bits of light spiral into the barrel, ever faster. */
function drawIn({ bits }: Beam, charge: number, time: number) {
  const turn = time * (1.2 + 1.5 * charge);
  for (let i = 0; i < BITS; i++) {
    const t = (turn + i * 0.618) % 1;
    const away = BITS_FROM * (1 - t) ** 1.5;
    const angle = i * 1.7 + t * 4;
    const size = (0.6 + charge) * Math.min(1, t * 4);
    place.makeScale(size, size, size).setPosition(
      Math.sin(angle) * away,
      Math.cos(angle) * away,
      ((i * 0.37) % 1 - 0.3) * away,
    );
    bits.setMatrixAt(i, place);
  }
  bits.instanceMatrix.needsUpdate = true;
}

function showCharging(
  beam: Beam,
  from: THREE.Vector3Like,
  to: THREE.Vector3Like,
  charge: number,
  time: number,
) {
  // It trembles more and more.
  const tremble = 1 + spread(0.5) * charge;
  const width = (THINNEST + (THICKEST - THINNEST) * charge ** 2) * tremble;
  aim(beam, from, to, width, time);
  beam.material.uniforms.strength.value = 1.1 + 0.6 * charge;
  beam.ball.scale.setScalar((0.4 + 1.6 * charge) * tremble);
  beam.light.scale.setScalar((0.8 + 3.4 * charge) * tremble);
  beam.light.material.opacity = 0.5 + 0.5 * charge;
  beam.bits.visible = true;
  drawIn(beam, charge, time);
  for (const ring of beam.rings) ring.visible = false;
}

/** t: how far through the shot, from 0 to 1. */
function showShot(
  beam: Beam,
  from: THREE.Vector3Like,
  to: THREE.Vector3Like,
  t: number,
  time: number,
) {
  const room = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
  // Slams open, holds, and then collapses.
  const open = Math.min(1, 0.4 + t * 15) * Math.min(1, room / SHRINKS_FROM);
  const left = t < FULL ? 1 : (1 - (t - FULL) / (1 - FULL)) ** 2;
  const width = LASER_RADIUS * open * left * (1 + spread(0.16));
  const length = aim(beam, from, to, width, time);
  beam.material.uniforms.strength.value = 1.7 * Math.sqrt(left);
  beam.ball.scale.setScalar(width * 4.5);
  beam.light.scale.setScalar(9 * open * left);
  beam.light.material.opacity = left;
  beam.bits.visible = false;
  beam.rings.forEach((ring, i) => {
    const age = t * 2.2 - i * 0.1;
    ring.visible = age > 0 && age < 1;
    ring.position.z = Math.min(length, (4 + i * 9) * (0.4 + age));
    ring.scale.setScalar(LASER_RADIUS * (1.2 + 2.6 * Math.sqrt(age)));
    ring.scale.multiplyScalar(Math.min(1, room / SHRINKS_FROM));
    ring.scale.multiplyScalar(ring.visible ? 1 - age ** 3 : 0.001);
  });
}

/**
 * Where a shot is now: still at the barrel, and pointing the same way as when it
 * was fired. Only its start moving would turn it, more so the shorter it is. It
 * ends level with where it did, or is null once the car has got that far.
 */
function carried(shot: LaserShot, mouth: THREE.Vector3Like) {
  const way = new THREE.Vector3(shot.toX, shot.toY, shot.toZ).sub(shot);
  const length = way.length();
  way.normalize();
  const driven = new THREE.Vector3().copy(mouth).sub(shot).dot(way);
  if (driven >= length) return null;
  return way.multiplyScalar(length - driven).add(mouth);
}

/** Whatever flies off as a shot is fired. */
function scatter(shot: LaserShot, game: Prediction) {
  const from = new THREE.Vector3(shot.x, shot.y, shot.z);
  const way = new THREE.Vector3(shot.toX, shot.toY, shot.toZ).sub(from);
  const length = way.length();
  way.normalize();
  const across = new THREE.Vector3(way.z, 0, -way.x).normalize();
  const up = way.clone().cross(across);
  /** A place on the outside of the beam, and which way is out. */
  const edge = (along: number) => {
    const angle = Math.random() * 2 * Math.PI;
    const out = across.clone().multiplyScalar(Math.cos(angle))
      .addScaledVector(up, Math.sin(angle));
    const at = from.clone().addScaledVector(way, along)
      .addScaledVector(out, LASER_RADIUS * 0.7);
    return { at, out };
  };
  /** Most of it near the car, where it's easiest to see. */
  const somewhere = () => length * Math.random() ** 1.6;

  flash(from, 13, LASER_COLOR, 0.3);
  flash(from, 6, 0xffffff, 0.14);
  for (let i = 0; i < 150; i++) {
    const { at, out } = edge(somewhere());
    const speed = out.multiplyScalar(4 + Math.random() * 11)
      .addScaledVector(way, 8 + Math.random() * 28);
    addSpark(at, speed, 0.3 + Math.random() * 0.6, COLOR);
  }
  // These hang in the air after the beam has gone.
  for (let i = 0; i < 260; i++) {
    const { at, out } = edge(somewhere());
    const speed = out.multiplyScalar(0.5 + Math.random() * 2.5)
      .addScaledVector(way, Math.random() * 5);
    motes.add({
      ...{ x: at.x, y: at.y, z: at.z },
      ...{ vx: speed.x, vy: speed.y, vz: speed.z },
      size: 0.5 + Math.random(),
      color: COLOR.clone().lerp(PALE, Math.random()),
    });
  }
  if (length < LASER_RANGE - 3) {
    const end = { x: shot.toX, y: shot.toY, z: shot.toZ };
    flash(end, 8, LASER_COLOR, 0.35);
    burst(end, 40, 16, COLOR);
  }
  const shooter = game.racers.find((r) => r.id === shooterOf(shot));
  for (const { car } of shooter ? laserHits(game.world, shooter) : []) {
    const at = { x: car.x, y: car.y + 0.8, z: car.z };
    flash(at, 7, LASER_COLOR, 0.3);
    burst(at, 30, 15, COLOR);
  }
}

let shots = new Map<number, { shot: LaserShot; age: number }>();
onLeave(() => shots.clear());

export function updateLaserCannons(
  game: Prediction | null,
  effects: Effect[],
  alpha: number,
  dt: number,
) {
  if (!game) shots = new Map();
  for (const effect of effects) {
    if (effect.kind !== "laser" || !game) continue;
    shots.set(shooterOf(effect), { shot: effect, age: 0 });
    scatter(effect, game);
    // From a car in the air, it goes over the road.
    const end = { x: effect.toX, y: effect.toY, z: effect.toZ };
    if (heightAbove(end) < BURNS_BELOW) burnLine(effect, end);
  }
  const time = performance.now() / 1000 % 100;
  beams.forEach((beam, id) => {
    beam.root.visible = false;
    const racer = game?.racers.find((r) => r.id === id);
    const pose = racer && game!.pose(id, alpha);
    const mouth = pose && spotOn(pose, MOUTHS.laser);
    const fired = shots.get(id);
    if (fired) {
      const { shot } = fired;
      const t = fired.age / SHOT_SECONDS;
      fired.age += dt;
      if (t >= 1) shots.delete(id);
      else {
        // It moves along with the car, unless that has gone somewhere else.
        const moved = mouth &&
          Math.hypot(mouth.x - shot.x, mouth.z - shot.z) < LASER_RANGE / 2;
        const from = moved ? mouth : shot;
        const to = carried(shot, from);
        if (to) showShot(beam, from, to, t, time);
      }
    } else if (racer && racer.charge > 0 && isAlive(racer)) {
      const to = laserEnd(game!.world, pose!);
      showCharging(beam, mouth!, to, racer.charge / CHARGE_TICKS, time);
    }
  });
}
