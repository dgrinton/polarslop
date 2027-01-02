/** Drawing for weapons, pickups and explosions. */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { spotOn } from "../shared/body.ts";
import { isAirborne, isStranded } from "../shared/sim.ts";
import { heightAbove, isOverRoad, MAX_PLAYERS } from "../shared/track.ts";
import {
  aimGun,
  aimMortar,
  barrelsOf,
  castRay,
  GUN_RANGE,
  mortarDistance,
  SHOTGUN_RANGE,
} from "../shared/weapons.ts";
import { type Effect, isAlive, type Mine } from "../shared/world.ts";
import type { Pose, Prediction } from "./prediction.ts";
import { carColor } from "./colors.ts";
import { showBlink } from "./blink.ts";
import { EXHAUSTS } from "./car_parts.ts";
import { showBreak, showStomp } from "./fave.ts";
import { onLeave } from "./leftovers.ts";
import { scorch } from "./marks.ts";
import { onMirror } from "./mirror.ts";
import { glowsAtNight } from "./night.ts";
import { objectPerItem } from "./objects.ts";
import { fire, NOISE, smoke } from "./particles.ts";
import { createDraped, drape, heightInAir, inFront } from "./drape.ts";
import { lieOn, NOT_REFLECTED, scene } from "./scene.ts";
import { showBite, showSplat } from "./snake.ts";
import { addSpark, burst } from "./sparks.ts";
import { createWeaponModel } from "./weapon_models.ts";

/** How steeply shotguns fire down at the cars around them, in radians. */
const SHOTGUN_DIP = 0.16;
/** Length of the flame from each exhaust of a car that's getting a boost. */
const BOOST_FLAME = 0.7;

export const glow = (color: number, opacity = 1) =>
  new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent: opacity < 1,
    depthWrite: opacity === 1,
    side: THREE.DoubleSide,
  });

/** White in the middle, fading out to nothing. */
function softDisc() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(255,255,255,1)");
  gradient.addColorStop(0.2, "rgba(255,255,255,0.75)");
  gradient.addColorStop(0.5, "rgba(255,255,255,0.22)");
  gradient.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}
const disc = softDisc();

/** Light around something bright. Always faces the camera. */
export const halo = (color: number, opacity = 1) =>
  new THREE.SpriteMaterial({
    map: disc,
    color,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    // Or it would add the fog's own colour, right out to its corners.
    fog: false,
  });

/** Fire out of a nozzle: the tip is at the origin, and it narrows towards -z. */
export const plumeGeometry = new THREE.CylinderGeometry(
  0.5,
  0.08,
  1,
  16,
  6,
  true,
)
  .rotateX(Math.PI / 2).translate(0, 0, -0.5);
export const plumeMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  uniforms: { time: { value: 0 } },
  vertexShader: `
    varying float vAlong;
    varying float vAround;
    varying float vFacing;
    void main() {
      vAlong = -position.z;
      vAround = atan(position.x, position.y);
      vec4 seen = modelViewMatrix * vec4(position, 1.0);
      vFacing = abs(dot(normalize(normalMatrix * normal), normalize(seen.xyz)));
      gl_Position = projectionMatrix * seen;
    }`,
  fragmentShader: `
    uniform float time;
    varying float vAlong;
    varying float vAround;
    varying float vFacing;
    ${NOISE}
    void main() {
      float lick = noise(vec2(sin(vAround) * 2.0 + cos(vAround),
        vAlong * 4.0 - time * 22.0));
      float strength = (1.0 - vAlong) * (0.45 + 0.9 * lick) *
        smoothstep(0.0, 0.7, vFacing);
      vec3 color = mix(vec3(1.0, 0.25, 0.02), vec3(1.0, 0.72, 0.2),
        smoothstep(0.15, 0.5, strength));
      color = mix(color, vec3(0.8, 0.92, 1.0),
        smoothstep(0.55, 0.9, strength + 0.35 * (1.0 - vAlong) - 0.2));
      gl_FragColor = vec4(color, min(1.0, strength * 1.5));
      #include <colorspace_fragment>
    }`,
});

// Mines

export const updateMines = objectPerItem<Mine>(
  () => createWeaponModel("mine")!,
  (object, { x, z }) => lieOn(object, x, z, 0),
);

// Pickups

function questionMark() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#7a3fe0";
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = ctx.fillStyle = "#ffffff";
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 120, 120);
  ctx.font = "bold 96px sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("?", 64, 70);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  onMirror((mirrored) => texture.repeat.x = mirrored ? -1 : 1);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
const pickupGeometry = new THREE.BoxGeometry(1.4, 1.4, 1.4);
const pickupMaterial = glowsAtNight(
  new THREE.MeshStandardMaterial({
    map: questionMark(),
    emissive: 0x7a3fe0,
    emissiveIntensity: 0.35,
  }),
  0.5,
);

export const updatePickups = objectPerItem<
  { id: number; x: number; y: number; z: number }
>(() => {
  const m = new THREE.Mesh(pickupGeometry, pickupMaterial);
  m.castShadow = true;
  return m;
}, (object, { x, y, z }) => {
  const t = performance.now() / 1000;
  object.position.set(x, y + 1.3 + Math.sin(t * 2.5) * 0.2, z);
  object.rotation.y = t * 1.5;
});

// The laser sight and flames, which stay attached to a car

interface Beam {
  id: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  length: number;
  /** Level, unless these are given. */
  pitch?: number;
  roll?: number;
}

/** Which way to point something along z, and how long to make it. */
function towards(from: THREE.Vector3Like, to: THREE.Vector3Like) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  return {
    heading: Math.atan2(dx, dz),
    pitch: Math.atan2(-dy, Math.hypot(dx, dz)),
    length: Math.max(0.01, Math.hypot(dx, dy, dz)),
  };
}

const laserGeometry = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true)
  .rotateX(Math.PI / 2).translate(0, 0, 0.5);
const laserCore = glow(0xff5048, 0.85);
const laserGlow = new THREE.MeshBasicMaterial({
  color: 0xff1010,
  opacity: 0.3,
  transparent: true,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  fog: false,
});
const dotGeometry = new THREE.SphereGeometry(0.07, 10, 8);
const dotMaterial = glow(0xffc0b0);
const dotHalo = halo(0xff2020);

const createLaser = () =>
  new THREE.Group().add(
    new THREE.Mesh(laserGeometry, laserCore),
    new THREE.Mesh(laserGeometry, laserGlow),
    new THREE.Mesh(dotGeometry, dotMaterial),
    new THREE.Sprite(dotHalo),
  );

const updateLasers = objectPerItem<Beam>(
  createLaser,
  (object, { x, y, z, heading, length, pitch = 0 }) => {
    object.position.set(x, y, z);
    object.rotation.set(pitch, heading, 0, "YXZ");
    const [core, around, dot, light] = object.children;
    core.scale.set(0.012, 0.012, length);
    around.scale.set(0.05, 0.05, length);
    dot.position.z = light.position.z = length;
    light.scale.setScalar(0.8 + Math.random() * 0.25);
  },
);

/** See inFront. */
const AIM_IN_FRONT = 0.5;
const WAVE_IN_FRONT = 0.3;

/** Round a mortar's target, in the colour of the car that's aiming. */
const aimGeometry = mergeGeometries([
  new THREE.RingGeometry(2.3, 2.42, 40),
  // Four thick pieces outside it, and pointers inwards.
  ...[0, 1, 2, 3].flatMap((i) => [
    new THREE.RingGeometry(2.55, 2.85, 12, 1, i * Math.PI / 2 - 0.4, 0.8),
    new THREE.PlaneGeometry(0.8, 0.12).translate(1.75, 0, 0)
      .rotateZ((i + 0.5) * Math.PI / 2),
  ]),
  new THREE.CircleGeometry(0.14, 12),
]).rotateX(-Math.PI / 2);
const aimMaterials = Array.from(
  { length: MAX_PLAYERS },
  () => inFront(glow(0xffffff, 0.85), AIM_IN_FRONT),
);
const createAim = () => createDraped(aimGeometry, aimMaterials[0]);

const updateMortarAims = objectPerItem<
  { id: number; x: number; y: number; z: number }
>(
  createAim,
  (object, { id, x, y, z }) => {
    aimMaterials[id].color.set(carColor(id));
    const mesh = object as THREE.Mesh;
    mesh.material = aimMaterials[id];
    const heading = performance.now() / 1000;
    drape(mesh, { x, z, heading, height: 0.08 + heightInAir({ x, y, z }) });
  },
);

/** From exhausts, during a starting boost. */
const updateBoosts = objectPerItem<Beam>(
  () => new THREE.Mesh(plumeGeometry, plumeMaterial),
  (object, { x, y, z, heading, length, pitch = 0, roll = 0 }) => {
    object.position.set(x, y, z);
    object.rotation.set(pitch, heading, roll, "YXZ");
    const flicker = length * (0.85 + Math.random() * 0.3);
    object.scale.set(length * 0.4, length * 0.4, flicker);
  },
);

export function updateWeapons(game: Prediction | null, alpha: number) {
  const lasers: Beam[] = [];
  const boosts: Beam[] = [];
  const mortarAims: { id: number; x: number; y: number; z: number }[] = [];
  for (const racer of game?.racers ?? []) {
    const { id, weapon, car } = racer;
    const pose = game!.pose(id, alpha);
    const { x, y, z, heading } = pose;
    if (
      weapon === "machinegun" && isAlive(racer) && !isAirborne(car)
    ) {
      const { world } = game!;
      const way = aimGun(world, racer, { x, y, z, heading });
      const hit = castRay(world, racer, { x, y, z, heading: way });
      const from = barrelsOf(pose);
      const to = { x: hit.x, y: hit.y, z: hit.z };
      lasers.push({ id, ...from, ...towards(from, to) });
    }
    if (weapon === "mortar" && isAlive(racer) && !isStranded(car)) {
      const target = aimMortar(game!.world, racer);
      const at = target ? game!.pose(target.id, alpha) : {
        x: x + Math.sin(heading) * mortarDistance(car),
        // On the ground, however high that is.
        y: -Infinity,
        z: z + Math.cos(heading) * mortarDistance(car),
      };
      mortarAims.push({ id, x: at.x, y: at.y, z: at.z });
    }
    if (racer.boost > 0) {
      EXHAUSTS.forEach((end, side) =>
        boosts.push({
          ...pose,
          ...spotOn(pose, end),
          id: id * EXHAUSTS.length + side,
          length: BOOST_FLAME * pose.size,
        })
      );
    }
  }
  updateLasers(lasers);
  updateMortarAims(mortarAims);
  plumeMaterial.uniforms.time.value = performance.now() / 1000 % 100;
  updateBoosts(boosts);
}

// Arrows over our own cars

const markerGeometry = new THREE.ConeGeometry(0.45, 0.9, 4).rotateX(Math.PI);

const markerMaterials = Array.from(
  { length: MAX_PLAYERS },
  () => glow(0xffffff),
);

const updateMarkers = objectPerItem<Pose & { id: number }>(
  () => {
    const marker = new THREE.Mesh(markerGeometry, markerMaterials[0]);
    marker.layers.set(NOT_REFLECTED);
    return marker;
  },
  (object, { id, x, y, z, size }) => {
    const material = markerMaterials[id];
    material.color.set(carColor(id));
    (object as THREE.Mesh).material = material;
    const t = performance.now() / 1000;
    object.position.set(x, y + 2.9 * size + Math.sin(t * 5) * 0.15, z);
    object.rotation.y = t * 2;
  },
);

export function updateMarker(game: Prediction | null, alpha: number) {
  const ours = game?.locals.filter(isAlive) ?? [];
  updateMarkers(ours.map(({ id }) => ({ ...game!.pose(id, alpha), id })));
}

// One-off effects that play and vanish

interface Playing {
  object: THREE.Object3D;
  material: THREE.Material;
  age: number;
  seconds: number;
  animate: (t: number) => void;
}
let playing: Playing[] = [];

/** Show something for a while. Only its material is disposed of after. */
export function play(
  object: THREE.Object3D,
  material: THREE.Material,
  seconds: number,
  animate: (t: number) => void,
) {
  scene.add(object);
  playing.push({ object, material, age: 0, seconds, animate });
  animate(0);
}

/** A flash of light. */
export function flash(
  at: THREE.Vector3Like,
  size: number,
  color: number,
  seconds: number,
) {
  const material = halo(color);
  // Or the road would cut it off in a straight line.
  material.depthTest = false;
  const light = new THREE.Sprite(material);
  light.position.copy(at);
  play(light, material, seconds, (t) => {
    light.scale.setScalar(size * (0.7 + 0.3 * t));
    material.opacity = (1 - t) ** 2;
  });
}

const EMBER = new THREE.Color(0xff5a0c);
const FLAME = new THREE.Color(0xffa524);
const SOOT = new THREE.Color(0x2c2b2d);
const GREY = new THREE.Color(0x9aa0a6);
const between = (a: THREE.Color, b: THREE.Color) =>
  a.clone().lerp(b, Math.random());

/** The wave that explosions send out along the road. */
const waveGeometry = new THREE.RingGeometry(0.5, 1, 48, 4)
  .rotateX(-Math.PI / 2);
{
  // Only its middle shows, so both of its edges are soft.
  const at = waveGeometry.getAttribute("position");
  const colors = Array.from({ length: at.count }, (_, i) => {
    const out = Math.hypot(at.getX(i), at.getZ(i));
    return [1, 1, 1, 1 - Math.abs(out - 0.75) / 0.25];
  });
  waveGeometry.setAttribute(
    "color",
    new THREE.Float32BufferAttribute(colors.flat(), 4),
  );
}

function createWave() {
  const material = inFront(glow(0xffe6c0, 0.6), WAVE_IN_FRONT);
  material.vertexColors = true;
  return { wave: createDraped(waveGeometry, material), material };
}

/** One of each kind, for warm_up.ts. */
export const createSamples = () => [
  createLaser(),
  createWave().wave,
  createAim(),
];

function explode({ x, y, z }: THREE.Vector3Like) {
  flash({ x, y: y + 0.6, z }, 15, 0xffc070, 0.22);
  const throwOut = (speed: number) => {
    const way = new THREE.Vector3().randomDirection()
      .multiplyScalar(speed * (0.3 + 0.7 * Math.random()));
    return { vx: way.x, vy: Math.abs(way.y), vz: way.z };
  };
  for (let i = 0; i < 34; i++) {
    const v = throwOut(11);
    fire.add({
      x: x + v.vx * 0.06,
      y: y + 0.4 + v.vy * 0.06,
      z: z + v.vz * 0.06,
      ...v,
      size: 1.8 + Math.random() * 2,
      color: between(EMBER, FLAME),
    });
  }
  for (let i = 0; i < 20; i++) {
    const v = throwOut(6);
    smoke.add({
      x: x + v.vx * 0.15,
      y: y + 0.6 + v.vy * 0.15,
      z: z + v.vz * 0.15,
      ...v,
      size: 1.4 + Math.random() * 1.6,
      color: between(SOOT, GREY).lerp(SOOT, 0.5),
    });
  }
  burst({ x, y: y + 0.3, z }, 45, 20);
  // In the air, or in the sea, there's no road to mark.
  const above = heightAbove({ x, y, z });
  if (above > 2 || above < -1 || !isOverRoad(x, z)) return;
  scorch(x, z);
  const { wave, material } = createWave();
  play(wave, material, 0.4, (t) => {
    drape(wave, { x, z, height: 0.12, size: 1 + 6 * (1 - (1 - t) ** 2) });
    material.opacity = 0.6 * (1 - t) ** 2;
  });
}

const tracerCore = new THREE.CylinderGeometry(0.03, 0.03, 1, 6)
  .rotateX(Math.PI / 2).translate(0, 0, 0.5);
const tracerGlow = new THREE.CylinderGeometry(0.1, 0.02, 1, 8, 1, true)
  .rotateX(Math.PI / 2).translate(0, 0, 0.5);
/** The part of a bullet's path that's lit up at once. */
const TRACER = 0.4;

function shoot(
  from: THREE.Vector3Like,
  to: THREE.Vector3Like,
) {
  const { heading, pitch, length } = towards(from, to);
  const material = glow(0xffa020, 0.5);
  const tracer = new THREE.Group().add(
    new THREE.Mesh(tracerCore, WHITE_HOT),
    new THREE.Mesh(tracerGlow, material),
  );
  tracer.rotation.set(pitch, heading, 0, "YXZ");
  const way = new THREE.Vector3().copy(to).sub(from);
  play(tracer, material, 0.09, (t) => {
    tracer.position.copy(from).addScaledVector(way, t * (1 - TRACER));
    tracer.scale.z = length * TRACER;
    material.opacity = 0.5 * (1 - t * 0.5);
  });
  flash(from, 1.5 + Math.random() * 0.7, 0xffb040, 0.05);
  // Unless it got to the end of its range without hitting anything.
  if (length < GUN_RANGE - 3) {
    burst(to, 5, 8);
    flash(to, 0.9, 0xffb040, 0.07);
  }
}
const WHITE_HOT = glow(0xfff6d0);

const PELLETS = 20;
const PELLET_SECONDS = 0.13;

function fireShotgun(effect: Extract<Effect, { kind: "shotgun" }>) {
  const { x, y, z, heading, pitch, roll } = effect;
  const middle = new THREE.Vector3(x, y, z);
  const turned = new THREE.Euler(pitch, heading, roll, "YXZ");
  for (let quarter = 0; quarter < 4; quarter++) {
    const way = (aside: number, up: number) =>
      new THREE.Vector3(0, 0, 1).applyEuler(
        new THREE.Euler(
          SHOTGUN_DIP + up,
          quarter * Math.PI / 2 + aside,
          0,
          "YXZ",
        ),
      ).applyEuler(turned);
    const muzzle = way(0, 0).add(middle);
    flash(muzzle, 2.4, 0xffb850, 0.09);
    for (let i = 0; i < PELLETS; i++) {
      const speed = way((Math.random() - 0.5) * 0.75, (Math.random() - 0.5) / 8)
        .multiplyScalar(SHOTGUN_RANGE / PELLET_SECONDS);
      addSpark(muzzle, speed, PELLET_SECONDS * (0.7 + Math.random() * 0.3));
    }
    for (let i = 0; i < 5; i++) {
      const v = way((Math.random() - 0.5) * 0.5, 0)
        .multiplyScalar(2 + Math.random() * 6);
      smoke.add({
        ...{ x: muzzle.x, y: muzzle.y, z: muzzle.z },
        vx: v.x,
        vy: v.y - 1.5,
        vz: v.z,
        size: 0.6 + Math.random() * 0.4,
        color: GREY,
      });
    }
  }
}

/** All but lasers, which are in laser.ts. */
export function showEffect(effect: Effect) {
  if (effect.kind === "boom") explode(effect);
  else if (effect.kind === "stomp") showStomp(effect);
  else if (effect.kind === "bite") showBite(effect);
  else if (effect.kind === "splat") showSplat(effect);
  else if (effect.kind === "break") showBreak(effect);
  else if (effect.kind === "roar" || effect.kind === "hiss") return;
  else if (effect.kind === "bullet") {
    shoot(effect, { x: effect.toX, y: effect.toY, z: effect.toZ });
  } else if (effect.kind === "shotgun") fireShotgun(effect);
  else if (effect.kind === "blink") showBlink(effect);
}

function stop({ object, material }: Playing) {
  scene.remove(object);
  material.dispose();
}

onLeave(() => {
  playing.forEach(stop);
  playing = [];
});

export function updateEffects(dt: number) {
  playing = playing.filter((p) => {
    p.age += dt;
    const t = p.age / p.seconds;
    if (t < 1) {
      p.animate(t);
      return true;
    }
    stop(p);
    return false;
  });
}
