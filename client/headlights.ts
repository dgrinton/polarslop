/**
 * Real light from the headlights of cars on this screen, at night. Those of
 * others are only painted on the road: see lights.ts.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import { MAX_GUESTS } from "../shared/protocol.ts";
import { scene } from "./scene.ts";

/** How bright they are with both headlights working. */
const BRIGHTNESS = 7;
/** How much dimmer it gets further off: real light has 2. */
const FADING = 0.12;
/** In metres. The last part of that is nearly dark. */
const REACH = 75;
/** From the middle of the beam to its edge, in radians, and how soft that is. */
const HALF_ANGLE = 0.55;
const SOFTNESS = 0.9;
/** How far ahead the middle of the beam meets the road. */
const AIMED_AT = 34;
const COLOR = 0xfff0cc;
/**
 * Headlights shine along the road, so it would hardly catch any of their light,
 * while walls would be far too bright. So this much of it comes from wherever
 * the surface faces instead.
 */
const FROM_ABOVE = 0.55;

/**
 * One for each player here, and for whoever is in the lead, and was before. They
 * only get brighter or darker: with any more or fewer lights, three.js would
 * have to compile every shader again.
 */
export const MOST_BEAMS = 3 + MAX_GUESTS;

// Besides that, lights that are out, or don't reach there, cost next to nothing.
const LIT = `getSpotLightInfo( spotLight, geometryPosition, directLight );`;
const SHINE =
  `RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );`;
const chunk = THREE.ShaderChunk.lights_fragment_begin;
const from = chunk.indexOf(SHINE, chunk.indexOf(LIT));
if (from < 0) throw new Error("This version of three.js has other shaders");
THREE.ShaderChunk.lights_fragment_begin = chunk.slice(0, from) +
  `if (directLight.visible) {
    directLight.direction = normalize(
      directLight.direction + float(${FROM_ABOVE}) * geometryNormal);
    ${SHINE}
  }` + chunk.slice(from + SHINE.length);

const lights = Array.from({ length: MOST_BEAMS }, () => {
  const light = new THREE.SpotLight(
    ...[COLOR, 0, REACH, HALF_ANGLE, SOFTNESS, FADING] as const,
  );
  scene.add(light, light.target);
  return light;
});

export interface Beam {
  /** Between those that work. */
  from: THREE.Vector3;
  front: THREE.Vector3;
  /** How many of the two do. */
  working: number;
  /** From 0 to 1, while it takes over from the painted one. */
  part: number;
}

/** For every frame. */
export function shine(beams: Beam[]) {
  lights.forEach((light, i) => {
    const beam = beams[i];
    light.intensity = beam ? BRIGHTNESS * beam.part * beam.working / 2 : 0;
    if (!beam) return;
    light.position.copy(beam.from);
    light.target.position.copy(beam.from)
      .addScaledVector(beam.front, AIMED_AT);
    light.target.position.y -= 1;
  });
}
