/**
 * Night mode: the same track in the dark. It's only for show, so the simulation
 * knows nothing about it. Scenery that the scene's lights don't reach, or that
 * should glow more at night, says so here. See also lamps.ts and headlights.ts.
 */
// @ts-types="@types/three"
import * as THREE from "three";
import type { TrackName } from "../shared/track.ts";

/** How bright things that take no light look at night, compared to by day. */
const SHADE = 0.3;
/** Night mode makes no difference here. */
export const ALWAYS_NIGHT: TrackName = "freeway";

/** What the host chose. */
let wanted = false;
/** What it is on this track. */
let isDark = false;
const changing: ((isDark: boolean) => void)[] = [];

/** For shaders: 1 at night, and 0 by day. */
export const night = { value: 0 };
/** For shaders: what to multiply colours with that don't glow. 1 by day. */
export const shade = { value: 1 };

export function setNight(on: boolean) {
  wanted = on;
}
export const isNight = () => wanted;

/** For every frame. Returns whether it's dark on that track. */
export function darken(track: TrackName) {
  const dark = wanted && track !== ALWAYS_NIGHT;
  if (dark !== isDark) {
    isDark = dark;
    night.value = dark ? 1 : 0;
    shade.value = dark ? SHADE : 1;
    changing.forEach((change) => change(dark));
  }
  return dark;
}

/** Call this to change something at night, and to put it back by day. */
export function onNight(change: (isDark: boolean) => void) {
  if (isDark) change(true);
  changing.push(change);
}

/** Have a colour be darker at night, for materials that take no light. */
export function dimmed<
  K extends "color" | "emissive",
  M extends THREE.Material & Record<K, THREE.Color>,
>(material: M, which: K, part = SHADE) {
  const usual = material[which].clone();
  onNight((isDark) =>
    material[which].copy(usual).multiplyScalar(isDark ? part : 1)
  );
  return material;
}

/** For shiny things: what they reflect is the sky by day. */
export function reflectsDay<
  M extends THREE.Material & { envMapIntensity: number },
>(material: M) {
  const usual = material.envMapIntensity;
  onNight(() => material.envMapIntensity = usual * shade.value);
  return material;
}

/** Lamps that a shader knows about: it gets the nearest ones. */
export const MOST_LAMPS = 24;
const lamps = {
  /** The middle of what each lights up, and how far from there it reaches. */
  pools: {
    value: Array.from({ length: MOST_LAMPS }, () => new THREE.Vector4()),
  },
  lampCount: { value: 0 },
  /** And how bright they are. */
  lampLight: { value: new THREE.Color() },
};

export function setPools(pools: THREE.Vector4[], light: THREE.Color) {
  lamps.lampCount.value = Math.min(MOST_LAMPS, pools.length);
  lamps.lampLight.value.copy(light);
  for (let i = 0; i < lamps.lampCount.value; i++) {
    lamps.pools.value[i].copy(pools[i]);
  }
}

/**
 * For materials of things that stand near lamps. Those aren't real lights, which
 * would be slow: they only make whatever is near them brighter. Call it after
 * anything else that changes the material's shader.
 */
export function lampLit<
  M extends
    | THREE.MeshStandardMaterial
    | THREE.MeshLambertMaterial
    | THREE.MeshPhongMaterial,
>(material: M) {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `lamps ${key}`;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, lamps);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vByLamp;")
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        vec4 byLamp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          byLamp = instanceMatrix * byLamp;
        #endif
        vByLamp = (modelMatrix * byLamp).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vByLamp;
        uniform vec4 pools[${MOST_LAMPS}];
        uniform int lampCount;
        uniform vec3 lampLight;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        float lamplit = 0.0;
        for (int i = 0; i < lampCount; i++) {
          vec3 away = vByLamp - pools[i].xyz;
          float near = max(0.0, 1.0 - dot(away, away) /
            (pools[i].w * pools[i].w));
          lamplit += near * near;
        }
        totalEmissiveRadiance += min(lamplit, 1.3) * lampLight *
          diffuseColor.rgb;`,
      );
  };
  return material;
}

/** For materials that take light, but should also glow a bit at night. */
export function glowsAtNight(
  material: THREE.MeshStandardMaterial,
  strength: number,
) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.night = night;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float night;")
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        totalEmissiveRadiance += night * float(${strength}) * diffuseColor.rgb;`,
      );
  };
  material.customProgramCacheKey = () => `glows at night ${strength}`;
  return material;
}
