/** A rescue helicopter that circles the track behind the menus. Only for show. */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { envMap } from "./car_model.ts";
import { box, part, type Position, strut, tube } from "./car_parts.ts";
import { pathAt, turningAt } from "./flight_path.ts";
import { dimmed, reflectsDay } from "./night.ts";
import { scene } from "./scene.ts";

/** Metres per second. */
const SPEED = 17;
/** Above the cranes. */
const HEIGHT = 19;
const BANK = 0.55; // radians
const NOSE_DOWN = 0.12;
/** In radians per second. */
const ROTOR_SPIN = 23;
const TAIL_SPIN = 41;
const ROTOR_RADIUS = 5.4;
const TAIL_RADIUS = 0.95;

const ORANGE = 0xf0541e;
const WHITE = 0xf1f4f6;
const DARK = 0x20262d;
const STEEL = 0x8d96a3;
const GLASS = 0x16232e;

const SIDES = [-1, 1];

/** A ball, stretched to these half sizes. */
const egg = (size: Position, color: number, at: Position) =>
  part(new THREE.SphereGeometry(1, 20, 14).scale(...size), color, at);

/** Its nose is towards +z, and the origin is the middle of the cabin. */
function body() {
  return [
    egg([1.05, 1.1, 2.3], ORANGE, [0, 0, 0]),
    egg([0.97, 0.86, 1.35], GLASS, [0, 0.2, 1.12]),
    // Frames between the windows.
    box([0.08, 0.08, 1.1], ORANGE, [0, 1.03, 1]),
    box([1.95, 0.5, 1.6], WHITE, [0, -0.35, -0.5]),
    ...SIDES.map((x) => box([0.06, 0.62, 0.95], GLASS, [x * 0.99, 0.35, -0.6])),
    // The engine, and what holds up the rotor.
    egg([0.62, 0.5, 1.5], WHITE, [0, 1.1, -0.6]),
    ...SIDES.map((x) => tube(0.17, 0.7, DARK, [x * 0.42, 1.15, -1.8])),
    strut([0, 1.2, -0.3], [0, 2, -0.3], 0.11, STEEL),
    // The tail.
    part(
      new THREE.CylinderGeometry(0.17, 0.48, 4.6, 14).rotateX(-Math.PI / 2),
      ORANGE,
      [0, 0.45, -3.9],
    ),
    tube(0.29, 0.6, WHITE, [0, 0.45, -4.6]),
    box([0.12, 1.7, 0.75], ORANGE, [0, 1.1, -6.2]),
    box([0.13, 0.35, 0.76], WHITE, [0, 1.78, -6.2]),
    box([2.2, 0.08, 0.55], WHITE, [0, 0.5, -5.4]),
    // Skids.
    ...SIDES.flatMap((x) => [
      strut([x * 1.15, -1.75, -1.7], [x * 1.15, -1.75, 1.7], 0.07, DARK),
      strut([x * 1.15, -1.75, 1.7], [x * 1.15, -1.5, 2.1], 0.07, DARK),
      ...[-0.9, 0.9].map((z) =>
        strut([x * 0.6, -0.8, z], [x * 1.15, -1.75, z], 0.06, STEEL)
      ),
    ]),
  ];
}

/** Lying flat around the origin. */
function blades(count: number, radius: number, wide: number) {
  return [
    part(new THREE.CylinderGeometry(wide, wide, 0.16, 12), STEEL),
    ...Array.from({ length: count }, (_, i) =>
      part(
        new THREE.BoxGeometry(radius, 0.05, wide)
          .translate(radius / 2, 0, 0)
          .rotateY(i * 2 * Math.PI / count),
        DARK,
      )),
  ];
}

const material = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.4,
  metalness: 0.2,
  envMap,
  envMapIntensity: 0.6,
});
reflectsDay(material);
/** What the blades look like when they turn too fast to see. */
const blur = dimmed(
  new THREE.MeshBasicMaterial({
    color: 0xc4d2dc,
    transparent: true,
    opacity: 0.17,
    depthWrite: false,
    side: THREE.DoubleSide,
  }),
  "color",
);

function solid(shapes: THREE.BufferGeometry[]) {
  const m = new THREE.Mesh(mergeGeometries(shapes), material);
  m.castShadow = true;
  return m;
}

function createRotor(count: number, radius: number, wide: number) {
  const disc = new THREE.CircleGeometry(radius, 40).rotateX(-Math.PI / 2);
  const rotor = new THREE.Group();
  rotor.add(solid(blades(count, radius, wide)), new THREE.Mesh(disc, blur));
  return rotor;
}

/** Red on the left and green on the right, and white and red ones that flash. */
const LAMPS: { color: number; at: Position; flashes?: number }[] = [
  { color: 0xff3020, at: [1.1, 0.5, -5.4] },
  { color: 0x30ff60, at: [-1.1, 0.5, -5.4] },
  { color: 0xffffff, at: [0, 2.05, -6.2], flashes: 0 },
  { color: 0xff2010, at: [0, -1.15, 0], flashes: 0.5 },
];
/** Seconds between flashes, and how much of that they last. */
const FLASH_GAP = 1.1;
const FLASH_PART = 0.12;

const helicopter = new THREE.Group();
helicopter.rotation.order = "YXZ";
const rotor = createRotor(4, ROTOR_RADIUS, 0.26);
rotor.position.set(0, 2, -0.3);
const tailRotor = createRotor(3, TAIL_RADIUS, 0.14);
tailRotor.position.set(0.22, 1.2, -6.35);
tailRotor.rotation.order = "ZYX";
tailRotor.rotation.z = Math.PI / 2;
helicopter.add(solid(body()), rotor, tailRotor);
const lamps = LAMPS.map(({ color, at, flashes }) => {
  const lamp = new THREE.Mesh(
    new THREE.SphereGeometry(flashes === undefined ? 0.1 : 0.17, 10, 8),
    new THREE.MeshBasicMaterial({ color, fog: false }),
  );
  lamp.position.set(...at);
  helicopter.add(lamp);
  return { lamp, flashes };
});
scene.add(helicopter);

/**
 * Fly on, or stay out of the way while there's a game to watch. Returns where it
 * is, if it's there.
 */
export function updateHelicopter(isShown: boolean, seconds: number) {
  helicopter.visible = isShown;
  if (!isShown) return null;
  const distance = seconds * SPEED;
  const { x, z, heading } = pathAt(distance);
  const bob = Math.sin(seconds * 0.9) * 0.5 + Math.sin(seconds * 1.7) * 0.2;
  helicopter.position.set(x, HEIGHT + bob, z);
  helicopter.rotation.set(
    NOSE_DOWN + Math.sin(seconds * 0.7) * 0.02,
    heading,
    -BANK * turningAt(distance) + Math.sin(seconds * 1.1) * 0.03,
  );
  rotor.rotation.y = seconds * ROTOR_SPIN % (2 * Math.PI);
  tailRotor.rotation.y = seconds * TAIL_SPIN % (2 * Math.PI);
  for (const { lamp, flashes } of lamps) {
    lamp.visible = flashes === undefined ||
      (seconds / FLASH_GAP + flashes) % 1 < FLASH_PART;
  }
  return helicopter.position;
}
