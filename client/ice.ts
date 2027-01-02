/** Reflections in the icy road. Only for show. */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/objects/Reflector.js"
import { Reflector } from "three/addons/objects/Reflector.js";
import { BENDS, ROAD } from "../shared/track.ts";
import { SLICK_HEIGHT } from "./marks.ts";
import { camera, wharf } from "./scene.ts";

/** How much the ice reflects when seen from right above, and at a glance. */
const STRENGTH = 0.32;
const GLANCING_STRENGTH = 0.8;
/** Reflections are blurred by this part of the screen's height... */
const BLUR = 0.004;
/** ...and pushed about by this much from a metre away, less from further. */
const RIPPLE = 0.09;
/** Reflections are drawn at this part of the screen's resolution. */
const RESOLUTION = 0.5;
/** Just above the paint, the trails and the oil. */
const HEIGHT = SLICK_HEIGHT + 0.005;

/** All of the road that's icy, as one flat shape. */
function roadShape() {
  const shapes = ROAD.filter((r) => r.material === "ice").map((
    { x1, z1, x2, z2 },
  ) =>
    // Reflectors face along z, so it's drawn upright and then laid down.
    new THREE.Shape([
      new THREE.Vector2(x1, -z1),
      new THREE.Vector2(x2, -z1),
      new THREE.Vector2(x2, -z2),
      new THREE.Vector2(x1, -z2),
    ])
  );
  const bends = BENDS.map((outline) =>
    new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, -z)))
  );
  return new THREE.ShapeGeometry([...shapes, ...bends]);
}

const ice = new Reflector(roadShape(), {
  multisample: 0,
  shader: {
    name: "Ice",
    uniforms: {
      // Reflector fills in these three.
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      aspect: { value: 1 },
    },
    vertexShader: `
      uniform mat4 textureMatrix;
      varying vec4 vPlace;
      varying vec3 vWorld;
      void main() {
        vPlace = textureMatrix * vec4(position, 1.0);
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorld = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader: `
      uniform sampler2D tDiffuse;
      uniform float aspect;
      varying vec4 vPlace;
      varying vec3 vWorld;
      void main() {
        vec2 at = vPlace.xy / vPlace.w;
        vec2 p = vWorld.xz;
        at += float(${RIPPLE}) / vPlace.w * vec2(
          sin(p.x * 2.1 + 1.7 * sin(p.y * 0.9)),
          sin(p.y * 1.7 + 1.3 * sin(p.x * 1.3))
        );
        vec2 blur = float(${BLUR}) * vec2(1.0 / aspect, 1.0);
        vec3 seen = vec3(0.0);
        for (int i = -1; i <= 1; i++) {
          for (int j = -1; j <= 1; j++) {
            seen += texture2D(tDiffuse, at + blur * vec2(i, j)).rgb;
          }
        }
        float steepness = normalize(cameraPosition - vWorld).y;
        float strength = mix(
          float(${STRENGTH}),
          float(${GLANCING_STRENGTH}),
          pow(1.0 - steepness, 3.0)
        );
        gl_FragColor = vec4(seen / 9.0, strength);
        #include <colorspace_fragment>
      }`,
  },
});
const material = ice.material as THREE.ShaderMaterial;
material.transparent = true;
material.depthWrite = false;
ice.rotation.x = -Math.PI / 2;
ice.position.y = HEIGHT;
// Under everything else that's see-through.
ice.renderOrder = -1;
ice.getReflectionCamera(camera).layers.set(0);
wharf.add(ice);

function resize() {
  const scale = Math.min(devicePixelRatio, 2) * RESOLUTION;
  ice.getRenderTarget().setSize(
    Math.max(1, Math.round(innerWidth * scale)),
    Math.max(1, Math.round(innerHeight * scale)),
  );
  material.uniforms.aspect.value = innerWidth / innerHeight;
}
addEventListener("resize", resize);
resize();
