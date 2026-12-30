/**
 * Simple models that sit on a car's roof to show what it's carrying. MOUTHS in
 * weapons.ts has to match where things come out of them.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { MINE_RADIUS, type Weapon } from "../shared/weapons.ts";

/** Where they sit on a car, from the ground under its middle. */
export const MOUNT = { y: 1.3, z: -0.3 };

const DARK = 0x2c3038;
const STEEL = 0x8d96a3;

type Position = [x: number, y: number, z: number];

function part(geometry: THREE.BufferGeometry, color: number, at: Position) {
  const m = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color, roughness: 0.5 }),
  );
  m.position.set(...at);
  m.castShadow = true;
  return m;
}

const box = (size: Position, color: number, at: Position) =>
  part(new THREE.BoxGeometry(...size), color, at);

/** A cylinder standing upright. */
const can = (radius: number, height: number, color: number, at: Position) =>
  part(new THREE.CylinderGeometry(radius, radius, height, 14), color, at);

/** A cylinder lying along z, the direction the car faces. */
function tube(radius: number, length: number, color: number, at: Position) {
  const m = can(radius, length, color, at);
  m.rotation.x = Math.PI / 2;
  return m;
}

function mortar() {
  const barrel = can(0.26, 1.3, DARK, [0, 0.55, 0.15]);
  const rim = can(0.32, 0.16, 0xff5a10, [0, 0.98, 0.58]);
  barrel.rotation.x = rim.rotation.x = Math.PI / 4;
  return [box([0.9, 0.16, 0.9], STEEL, [0, 0.08, 0]), barrel, rim];
}

function machinegun() {
  return [
    box([0.4, 0.36, 0.9], DARK, [0, 0.3, -0.1]),
    box([0.35, 0.3, 0.4], 0x6f7a3a, [0.36, 0.28, -0.1]),
    tube(0.06, 1.5, STEEL, [-0.1, 0.34, 1]),
    tube(0.06, 1.5, STEEL, [0.1, 0.34, 1]),
  ];
}

function flamethrower() {
  return [
    tube(0.24, 1.1, 0xd8402c, [-0.28, 0.26, 0]),
    tube(0.24, 1.1, 0xd8402c, [0.28, 0.26, 0]),
    tube(0.1, 1.3, DARK, [0, 0.3, -0.9]),
    tube(0.17, 0.25, 0xffa030, [0, 0.3, -1.55]),
  ];
}

function oil() {
  return [
    can(0.42, 0.95, 0x17141d, [0, 0.48, 0]),
    can(0.44, 0.22, 0xf2c21e, [0, 0.48, 0]),
  ];
}

function flashbang() {
  return [
    can(0.3, 0.75, 0xf4f6f8, [0, 0.38, 0]),
    can(0.31, 0.14, 0x3aa0ff, [0, 0.38, 0]),
    can(0.14, 0.22, DARK, [0, 0.86, 0]),
    box([0.1, 0.5, 0.06], STEEL, [0.24, 0.72, 0]),
  ];
}

function shotgun() {
  const arms = [0, 1, 2, 3].map((quarter) => {
    const arm = new THREE.Group().add(
      tube(0.13, 0.9, STEEL, [0, 0.3, 0.55]),
      tube(0.16, 0.14, DARK, [0, 0.3, 1]),
    );
    arm.rotation.y = quarter * Math.PI / 2;
    return arm;
  });
  return [box([0.5, 0.45, 0.5], 0x7a4a26, [0, 0.28, 0]), ...arms];
}

function mine() {
  const spikes = [0, 1, 2, 3, 4, 5].map((i) => {
    const angle = i * Math.PI / 3;
    const reach = MINE_RADIUS * 0.8;
    return can(0.07, 0.4, STEEL, [
      Math.sin(angle) * reach,
      0.2,
      Math.cos(angle) * reach,
    ]);
  });
  return [
    can(MINE_RADIUS, 0.25, DARK, [0, 0.13, 0]),
    can(0.2, 0.2, 0xff2020, [0, 0.32, 0]),
    ...spikes,
  ];
}

const BUILD: Record<Weapon, () => THREE.Object3D[]> = {
  mortar,
  machinegun,
  flamethrower,
  oil,
  flashbang,
  shotgun,
  mine,
};

/** Cars get copies of these, which share their geometry and materials. */
const originals = new Map<Weapon, THREE.Group>();

export function createWeaponModel(weapon: Weapon) {
  let original = originals.get(weapon);
  if (!original) {
    original = new THREE.Group().add(...BUILD[weapon]());
    originals.set(weapon, original);
  }
  return original.clone();
}
