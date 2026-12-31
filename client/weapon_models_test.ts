// @ts-types="@types/three"
import * as THREE from "three";
import { assertAlmostEquals } from "@std/assert";
import { spotOn } from "../shared/body.ts";
import { MOUTHS, ROTORS, type Weapon } from "../shared/weapons.ts";
import { createWeaponModel, MOUNT, ROTOR_RADIUS } from "./weapon_models.ts";

/** The space a weapon takes up on a car that's standing at the origin. */
function boundsOf(weapon: Weapon) {
  const model = createWeaponModel(weapon)!;
  model.position.set(0, MOUNT.y, MOUNT.z);
  model.updateMatrixWorld(true);
  return new THREE.Box3().setFromObject(model, true);
}

Deno.test("shots come out of the ends of the weapons", () => {
  const gun = boundsOf("machinegun");
  assertAlmostEquals(MOUTHS.machinegun.z, gun.max.z, 0.02);
  const flames = boundsOf("flamethrower");
  assertAlmostEquals(MOUTHS.flamethrower.z, flames.min.z, 0.02);
  const mortar = boundsOf("mortar");
  assertAlmostEquals(MOUTHS.mortar.y, mortar.max.y, 0.25);
  assertAlmostEquals(MOUTHS.mortar.z, mortar.max.z, 0.35);
  const laser = boundsOf("laser");
  assertAlmostEquals(MOUTHS.laser.z, laser.max.z, 0.02);
  const drone = boundsOf("quadcopter");
  for (const { x, z } of ROTORS) {
    assertAlmostEquals(Math.abs(x) + ROTOR_RADIUS, drone.max.x, 0.1);
    const end = z > MOUNT.z ? drone.max.z : -drone.min.z;
    assertAlmostEquals(Math.abs(z) + ROTOR_RADIUS, end, 0.1);
  }
  const middle = boundsOf("shotgun").getCenter(new THREE.Vector3());
  assertAlmostEquals(MOUTHS.shotgun.z, middle.z, 0.02);
});

Deno.test("spots on a car move and turn with it", () => {
  const level = { x: 5, y: 1, z: 3, heading: 0, pitch: 0, roll: 0, size: 1 };
  const spot = { x: 0.5, y: 1.6, z: 2 };
  const at = (car: typeof level, x: number, y: number, z: number) => {
    const got = spotOn(car, spot);
    assertAlmostEquals(got.x, x, 1e-6);
    assertAlmostEquals(got.y, y, 1e-6);
    assertAlmostEquals(got.z, z, 1e-6);
  };
  at(level, 5.5, 2.6, 5);
  // Facing +x, so its left is towards -z.
  at({ ...level, heading: Math.PI / 2 }, 7, 2.6, 2.5);
  // Upside down, about the middle of the car.
  at({ ...level, roll: Math.PI }, 4.5, 0.6, 5);
  // Further out on a bigger car.
  at({ ...level, size: 2 }, 6, 4.2, 7);
});
