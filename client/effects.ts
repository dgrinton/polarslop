/** Drawing for weapons, pickups and explosions. */
// @ts-types="@types/three"
import * as THREE from "three";
import { spotOn } from "../shared/body.ts";
import { isAirborne } from "../shared/sim.ts";
import { MAX_PLAYERS, ROAD } from "../shared/track.ts";
import {
  aimGun,
  aimMortar,
  barrelsOf,
  castRay,
  FLAME_RANGE,
  isFlaming,
  MORTAR_DISTANCE,
  MOUTHS,
  SHOTGUN_RANGE,
  SLICK_RADIUS,
} from "../shared/weapons.ts";
import {
  type Effect,
  isAlive,
  type Mine,
  type Missile,
  type Shell,
  type Slick,
} from "../shared/world.ts";
import type { Prediction } from "./prediction.ts";
import { carColor } from "./colors.ts";
import { EXHAUSTS } from "./car_parts.ts";
import { NOT_REFLECTED, scene } from "./scene.ts";
import { createWeaponModel } from "./weapon_models.ts";

const MUZZLE_HEIGHT = 0.7;
/** Flamethrowers point down a little: this is where the far end gets to. */
const FLAME_END_HEIGHT = 0.2;
/** How steeply shotguns fire down at the cars around them, in radians. */
const SHOTGUN_DIP = 0.16;
/** Length of the flame from each exhaust of a car that's getting a boost. */
const BOOST_FLAME = 0.7;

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

export const glow = (color: number, opacity = 1) =>
  new THREE.MeshBasicMaterial({
    color,
    opacity,
    transparent: opacity < 1,
    depthWrite: opacity === 1,
    side: THREE.DoubleSide,
  });

// Mortar shells

const shellGeometry = new THREE.SphereGeometry(0.35, 14, 10);
const shellMaterial = new THREE.MeshStandardMaterial({
  color: 0x24262c,
  emissive: 0xff5a10,
  emissiveIntensity: 0.5,
});

export const updateShells = objectPerItem<Shell>(() => {
  const shell = new THREE.Mesh(shellGeometry, shellMaterial);
  shell.castShadow = true;
  return shell;
}, (object, { x, y, z }) => object.position.set(x, y, z));

// Missiles

const missileBody = new THREE.CylinderGeometry(0.3, 0.3, 2.2, 12)
  .rotateX(Math.PI / 2);
const missileNose = new THREE.ConeGeometry(0.3, 0.8, 12)
  .rotateX(Math.PI / 2).translate(0, 0, 1.5);
const missileFin = new THREE.BoxGeometry(1.3, 0.08, 0.6).translate(0, 0, -0.9);
const missileTail = new THREE.BoxGeometry(0.08, 1.3, 0.6)
  .translate(0, 0, -0.9);
const missileExhaust = new THREE.ConeGeometry(0.35, 2.6, 12)
  .rotateX(-Math.PI / 2).translate(0, 0, -2.4);
const missileWhite = new THREE.MeshStandardMaterial({ color: 0xf0f2f4 });
const missileRed = new THREE.MeshStandardMaterial({
  color: 0xe02020,
  emissive: 0x801010,
});
const missileFlame = glow(0xffa030, 0.9);

export const updateMissiles = objectPerItem<Missile>(() => {
  const missile = new THREE.Group().add(
    new THREE.Mesh(missileBody, missileWhite),
    new THREE.Mesh(missileNose, missileRed),
    new THREE.Mesh(missileFin, missileRed),
    new THREE.Mesh(missileTail, missileRed),
    new THREE.Mesh(missileExhaust, missileFlame),
  );
  missile.children.forEach((m, i) => m.castShadow = i < 4);
  return missile;
}, (object, { x, y, z, heading }) => {
  object.position.set(x, y + 0.2, z);
  // Nose down, until it levels off beside its target.
  const dive = Math.min(1, Math.max(0, y - MUZZLE_HEIGHT)) * 0.29;
  object.rotation.set(dive, heading, 0, "YXZ");
  object.children[4].scale.z = 0.8 + Math.random() * 0.4;
});

// Oil slicks

const slickGeometry = new THREE.CircleGeometry(SLICK_RADIUS, 24)
  .rotateX(-Math.PI / 2);
const slickMaterial = new THREE.MeshStandardMaterial({
  color: 0x14101c,
  roughness: 0.15,
  metalness: 0.4,
});
/** For the shader: whether a place is on any of the road's rectangles. */
const ON_ROAD = ROAD.map(({ x1, z1, x2, z2 }) => {
  const corner = (pick: (a: number, b: number) => number) =>
    `vec2(${pick(x1, x2).toFixed(3)}, ${pick(z1, z2).toFixed(3)})`;
  return `(all(greaterThanEqual(vRoad, ${corner(Math.min)})) &&
    all(lessThanEqual(vRoad, ${corner(Math.max)})))`;
}).join(" || ");
// Don't let them stick out over the edge.
slickMaterial.onBeforeCompile = (shader) => {
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec2 vRoad;")
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      vRoad = (modelMatrix * vec4(position, 1.0)).xz;`,
    );
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nvarying vec2 vRoad;")
    .replace(
      "#include <clipping_planes_fragment>",
      `#include <clipping_planes_fragment>
      if (!(${ON_ROAD})) discard;`,
    );
};

export const updateSlicks = objectPerItem<Slick>(
  () => new THREE.Mesh(slickGeometry, slickMaterial),
  (object, { x, z, ticks }) => {
    object.position.set(x, 0.03, z);
    // Dries up over its last second.
    object.scale.setScalar(Math.min(1, ticks / 60));
  },
);

// Mines

export const updateMines = objectPerItem<Mine>(
  () => createWeaponModel("mine"),
  (object, { x, z }) => object.position.set(x, 0, z),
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
  (object, { x, y, z, heading, length, pitch = 0 }) => {
    object.position.set(x, y, z);
    object.rotation.set(pitch, heading, 0, "YXZ");
    object.children[0].scale.z = length;
    object.children[1].position.z = length;
  },
);

/** Round a mortar's target, in the colour of the car that's aiming. */
const aimGeometry = new THREE.RingGeometry(2.3, 2.8, 32).rotateX(-Math.PI / 2);
const aimMaterials = Array.from(
  { length: MAX_PLAYERS },
  () => glow(0xffffff, 0.85),
);

const updateMortarAims = objectPerItem<
  { id: number; x: number; y: number; z: number }
>(
  () => new THREE.Mesh(aimGeometry),
  (object, { id, x, y, z }) => {
    aimMaterials[id].color.set(carColor(id));
    (object as THREE.Mesh).material = aimMaterials[id];
    object.position.set(x, y + 0.08, z);
  },
);

// The tip is at the origin, widening towards -z.
const flameGeometry = new THREE.ConeGeometry(0.32, 1, 14, 1, true)
  .rotateX(Math.PI / 2).translate(0, 0, -0.5);
const flameMaterials = [glow(0xff5a10, 0.45), glow(0xffd040, 0.65)];

/** One set for flamethrowers, and one for exhausts during a starting boost. */
const [updateFlames, updateBoosts] = [1, 2].map(() =>
  objectPerItem<Beam>(
    () =>
      new THREE.Group().add(
        ...flameMaterials.map((m) => new THREE.Mesh(flameGeometry, m)),
      ),
    (object, { x, y, z, heading, length, pitch = 0, roll = 0 }) => {
      object.position.set(x, y, z);
      object.rotation.set(pitch, heading, roll, "YXZ");
      object.children.forEach((flame, i) => {
        const size = length * (i === 0 ? 1 : 0.65);
        const flicker = 0.85 + Math.random() * 0.15;
        flame.scale.set(size * flicker, size * flicker * 0.6, size * flicker);
      });
    },
  )
);

export function updateWeapons(game: Prediction | null, alpha: number) {
  const lasers: Beam[] = [];
  const flames: Beam[] = [];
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
      const to = { x: hit.x, y: y + MUZZLE_HEIGHT, z: hit.z };
      lasers.push({ id, ...from, ...towards(from, to) });
    }
    if (weapon === "mortar" && isAlive(racer)) {
      const target = aimMortar(game!.world, racer);
      const at = target ? game!.pose(target.id, alpha) : {
        x: x + Math.sin(heading) * MORTAR_DISTANCE,
        y: 0,
        z: z + Math.cos(heading) * MORTAR_DISTANCE,
      };
      mortarAims.push({ id, x: at.x, y: Math.max(0, at.y), z: at.z });
    }
    if (isFlaming(game!.world, racer)) {
      const from = spotOn(pose, MOUTHS.flamethrower);
      const to = spotOn(pose, {
        y: FLAME_END_HEIGHT,
        z: MOUTHS.flamethrower.z - FLAME_RANGE,
      });
      // Flames are drawn backwards.
      flames.push({ id, ...towards(to, from), ...from });
    }
    if (racer.boost > 0) {
      EXHAUSTS.forEach((end, side) =>
        boosts.push({
          ...pose,
          ...spotOn(pose, end),
          id: id * EXHAUSTS.length + side,
          length: BOOST_FLAME,
        })
      );
    }
  }
  updateLasers(lasers);
  updateMortarAims(mortarAims);
  updateFlames(flames);
  updateBoosts(boosts);
}

// An arrow over our own car

const marker = new THREE.Mesh(
  new THREE.ConeGeometry(0.45, 0.9, 4).rotateX(Math.PI),
  glow(0xffffff),
);
marker.layers.set(NOT_REFLECTED);
scene.add(marker);

export function updateMarker(game: Prediction | null, alpha: number) {
  const me = game?.me;
  marker.visible = !!me && isAlive(me);
  if (!marker.visible) return;
  marker.material.color.set(carColor(me!.id));
  const { x, y, z } = game!.pose(me!.id, alpha);
  const t = performance.now() / 1000;
  marker.position.set(x, y + 2.9 + Math.sin(t * 5) * 0.15, z);
  marker.rotation.y = t * 2;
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

/** Show something for a while. Only its material is disposed of after. */
export function play(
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
    const { heading, pitch, length } = towards(
      effect,
      { x: effect.toX, y: effect.toY, z: effect.toZ },
    );
    const material = glow(0xffe890, 0.9);
    const tracer = new THREE.Mesh(tracerGeometry, material);
    tracer.position.set(x, y, z);
    tracer.rotation.set(pitch, heading, 0, "YXZ");
    tracer.scale.z = length;
    play(tracer, material, 0.08, (t) => material.opacity = 0.9 * (1 - t));
  } else {
    const material = glow(0xffc860, 0.8);
    const blast = new THREE.Group();
    for (let quarter = 0; quarter < 4; quarter++) {
      const spread = new THREE.Mesh(spreadGeometry, material);
      spread.rotation.set(SHOTGUN_DIP, quarter * Math.PI / 2, 0, "YXZ");
      blast.add(spread);
    }
    blast.position.set(x, y, z);
    blast.rotation.set(effect.pitch, effect.heading, effect.roll, "YXZ");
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
