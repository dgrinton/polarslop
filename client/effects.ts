/** Drawing for weapons, pickups and explosions. */
// @ts-types="@types/three"
import * as THREE from "three";
import { isAirborne } from "../shared/sim.ts";
import {
  castRay,
  FLAME_RANGE,
  isFlaming,
  SHOTGUN_RANGE,
  SLICK_RADIUS,
} from "../shared/weapons.ts";
import {
  type Effect,
  isAlive,
  type Rocket,
  type Slick,
} from "../shared/world.ts";
import type { Prediction } from "./prediction.ts";
import { scene } from "./scene.ts";

const MUZZLE_HEIGHT = 0.7;
const NOSE = 1.8;

/**
 * Keeps one object in the scene per item: creates, updates, and removes them.
 * Geometry and materials are expected to be shared, so aren't disposed of.
 */
function objectPerItem<T extends { id: number }>(
  create: () => THREE.Object3D,
  update: (object: THREE.Object3D, item: T) => void,
) {
  const objects = new Map<number, THREE.Object3D>();
  return (items: T[]) => {
    const ids = new Set(items.map((i) => i.id));
    for (const [id, object] of objects) {
      if (ids.has(id)) continue;
      scene.remove(object);
      objects.delete(id);
    }
    for (const item of items) {
      let object = objects.get(item.id);
      if (!object) {
        object = create();
        objects.set(item.id, object);
        scene.add(object);
      }
      update(object, item);
    }
  };
}

const glow = (color: number, opacity = 1) =>
  new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent: opacity < 1,
    depthWrite: opacity === 1,
    side: THREE.DoubleSide,
  });

// Rockets

const rocketGeometry = new THREE.CylinderGeometry(0.12, 0.2, 1.1, 10)
  .rotateX(Math.PI / 2);
const rocketMaterial = new THREE.MeshStandardMaterial({ color: 0x30343c });
const exhaustGeometry = new THREE.ConeGeometry(0.22, 1.6, 10)
  .rotateX(-Math.PI / 2).translate(0, 0, -1.3);
const exhaustMaterial = glow(0xffb040);

export const updateRockets = objectPerItem<Rocket>(() => {
  const body = new THREE.Mesh(rocketGeometry, rocketMaterial);
  body.castShadow = true;
  return new THREE.Group().add(
    body,
    new THREE.Mesh(exhaustGeometry, exhaustMaterial),
  );
}, (object, { x, y, z, vx, vz }) => {
  object.position.set(x, y, z);
  object.rotation.y = Math.atan2(vx, vz);
});

// Oil slicks

const slickGeometry = new THREE.CircleGeometry(SLICK_RADIUS, 24)
  .rotateX(-Math.PI / 2);
const slickMaterial = new THREE.MeshStandardMaterial({
  color: 0x14101c,
  roughness: 0.15,
  metalness: 0.4,
});

export const updateSlicks = objectPerItem<Slick>(
  () => new THREE.Mesh(slickGeometry, slickMaterial),
  (object, { x, z, ticks }) => {
    object.position.set(x, 0.03, z);
    // Dries up over its last second.
    object.scale.setScalar(Math.min(1, ticks / 60));
  },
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
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
const pickupGeometry = new THREE.BoxGeometry(1.4, 1.4, 1.4);
const pickupMaterial = new THREE.MeshStandardMaterial({
  map: questionMark(),
  emissive: 0x7a3fe0,
  emissiveIntensity: 0.35,
});

export const updatePickups = objectPerItem<
  { id: number; x: number; z: number }
>(() => {
  const m = new THREE.Mesh(pickupGeometry, pickupMaterial);
  m.castShadow = true;
  return m;
}, (object, { x, z }) => {
  const t = performance.now() / 1000;
  object.position.set(x, 1.3 + Math.sin(t * 2.5) * 0.2, z);
  object.rotation.y = t * 1.5;
});

// Laser sights and flames, which stay attached to a car

interface Beam {
  id: number;
  x: number;
  y: number;
  z: number;
  heading: number;
  length: number;
}

const laserGeometry = new THREE.BoxGeometry(0.05, 0.05, 1)
  .translate(0, 0, 0.5);
const laserMaterial = glow(0xff2020, 0.6);
const dotGeometry = new THREE.SphereGeometry(0.16, 10, 8);
const dotMaterial = glow(0xff2020);

const updateLasers = objectPerItem<Beam>(
  () =>
    new THREE.Group().add(
      new THREE.Mesh(laserGeometry, laserMaterial),
      new THREE.Mesh(dotGeometry, dotMaterial),
    ),
  (object, { x, y, z, heading, length }) => {
    object.position.set(x, y, z);
    object.rotation.y = heading;
    object.children[0].scale.z = length;
    object.children[1].position.z = length;
  },
);

// The tip is at the origin, widening towards -z.
const flameGeometry = new THREE.ConeGeometry(0.32, 1, 14, 1, true)
  .rotateX(Math.PI / 2).translate(0, 0, -0.5);
const flameMaterials = [glow(0xff5a10, 0.45), glow(0xffd040, 0.65)];

const updateFlames = objectPerItem<Beam>(
  () =>
    new THREE.Group().add(
      ...flameMaterials.map((m) => new THREE.Mesh(flameGeometry, m)),
    ),
  (object, { x, y, z, heading, length }) => {
    object.position.set(x, y, z);
    object.rotation.y = heading;
    object.children.forEach((flame, i) => {
      const size = length * (i === 0 ? 1 : 0.65);
      const flicker = 0.85 + Math.random() * 0.15;
      flame.scale.set(size * flicker, size * flicker * 0.6, size * flicker);
    });
  },
);

export function updateWeapons(game: Prediction | null, alpha: number) {
  const lasers: Beam[] = [];
  const flames: Beam[] = [];
  for (const racer of game?.racers ?? []) {
    const { id, weapon, car } = racer;
    const { x, y, z, heading } = game!.pose(id, alpha);
    const beam = (offset: number, length: number): Beam => ({
      id,
      x: x + Math.sin(heading) * offset,
      y: y + MUZZLE_HEIGHT,
      z: z + Math.cos(heading) * offset,
      heading,
      length,
    });
    const aims = weapon === "rocket" || weapon === "machinegun";
    if (aims && isAlive(racer) && !isAirborne(car)) {
      const { distance } = castRay(game!.world, racer, { x, y, z, heading });
      lasers.push(beam(NOSE, Math.max(0.01, distance - NOSE)));
    }
    if (isFlaming(game!.world, racer)) flames.push(beam(-NOSE, FLAME_RANGE));
  }
  updateLasers(lasers);
  updateFlames(flames);
}

// One-off effects that play and vanish

interface Playing {
  object: THREE.Object3D;
  material: THREE.MeshBasicMaterial;
  age: number;
  seconds: number;
  animate: (t: number) => void;
}
let playing: Playing[] = [];

function play(
  object: THREE.Object3D,
  material: THREE.MeshBasicMaterial,
  seconds: number,
  animate: (t: number) => void,
) {
  scene.add(object);
  playing.push({ object, material, age: 0, seconds, animate });
  animate(0);
}

const ballGeometry = new THREE.SphereGeometry(1, 20, 14);
const tracerGeometry = new THREE.BoxGeometry(0.12, 0.12, 1)
  .translate(0, 0, 0.5);
/** A slice of a circle, lying flat and pointing towards +z. */
const spreadGeometry = new THREE.CircleGeometry(SHOTGUN_RANGE, 8, -0.4, 0.8)
  .rotateX(-Math.PI / 2).rotateY(-Math.PI / 2);

export function showEffect(effect: Effect) {
  const { x, y, z } = effect;
  if (effect.kind === "boom") {
    const material = glow(0xffa030, 0.9);
    const ball = new THREE.Mesh(ballGeometry, material);
    ball.position.set(x, y, z);
    play(ball, material, 0.45, (t) => {
      ball.scale.setScalar(0.5 + 5 * (1 - (1 - t) ** 3));
      material.opacity = 0.9 * (1 - t);
    });
  } else if (effect.kind === "bullet") {
    const dx = effect.toX - x;
    const dz = effect.toZ - z;
    const material = glow(0xffe890, 0.9);
    const tracer = new THREE.Mesh(tracerGeometry, material);
    tracer.position.set(x, y, z);
    tracer.rotation.y = Math.atan2(dx, dz);
    tracer.scale.z = Math.max(0.01, Math.hypot(dx, dz));
    play(tracer, material, 0.08, (t) => material.opacity = 0.9 * (1 - t));
  } else {
    const material = glow(0xffc860, 0.8);
    const blast = new THREE.Group();
    for (let quarter = 0; quarter < 4; quarter++) {
      const spread = new THREE.Mesh(spreadGeometry, material);
      spread.rotation.y = quarter * Math.PI / 2;
      blast.add(spread);
    }
    blast.position.set(x, y + MUZZLE_HEIGHT, z);
    blast.rotation.y = effect.heading;
    play(blast, material, 0.25, (t) => {
      blast.scale.setScalar(0.4 + 0.6 * Math.min(1, t * 3));
      material.opacity = 0.8 * (1 - t);
    });
  }
}

export function updateEffects(dt: number) {
  playing = playing.filter((p) => {
    p.age += dt;
    const t = p.age / p.seconds;
    if (t < 1) {
      p.animate(t);
      return true;
    }
    scene.remove(p.object);
    p.material.dispose();
    return false;
  });
}
