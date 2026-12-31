/**
 * Gets the graphics card ready for things that only turn up during a race.
 * Browsers compile a shader when something first needs it, which would make the
 * game stutter just as a weapon fires. Shaders are also thrown away along with
 * the last thing that used them, so one of each is kept here.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { createBlinkSample } from "./blink.ts";
import { createFuseSample } from "./fuse.ts";
import { createSamples } from "./effects.ts";
import { createFaveModel } from "./fave.ts";
import { TURN_RADIUS } from "../shared/track.ts";
import { createLaserSample } from "./laser.ts";
import { createSlick } from "./marks.ts";
import { createMissile } from "./projectiles.ts";
import { camera, scene } from "./scene.ts";
import { createSnakeModel } from "./snake.ts";
import { createWeaponModel } from "./weapon_models.ts";

/** Too small to see, but still drawn. */
const TINY = 1e-6;

/** Draw one of everything, by calling render(). */
export function warmUp(render: () => void) {
  const samples = new THREE.Group().add(
    // These have both of the materials that weapons are made of.
    createWeaponModel("mine")!,
    createWeaponModel("flamethrower")!,
    // And this one has blurred rotors too.
    createWeaponModel("quadcopter")!,
    createSlick(),
    createMissile(),
    createLaserSample(),
    createBlinkSample(),
    createFaveModel().root,
    createSnakeModel().root,
    createFuseSample(),
    ...createSamples(),
  );
  samples.scale.setScalar(TINY);
  samples.traverse((o) => o.frustumCulled = false);
  scene.add(samples);
  // Reflections need shaders of their own, so look down at the ice.
  const { position, quaternion } = camera.clone();
  camera.position.set(TURN_RADIUS, 20, 0);
  camera.lookAt(TURN_RADIUS, 0, 1);
  render();
  camera.position.copy(position);
  camera.quaternion.copy(quaternion);
  samples.visible = false;
}
