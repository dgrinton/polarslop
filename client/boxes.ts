/** Scenery out of many boxes, and flat pictures, that are drawn together. */
// @ts-types="@types/three"
import * as THREE from "three";
import { onMirror } from "./mirror.ts";
import { NOT_REFLECTED } from "./scene.ts";

export type Place = [x: number, y: number, z: number];

/** Collects boxes, to draw them all at once. */
export class Boxes {
  #matrices: THREE.Matrix4[] = [];
  #colors: THREE.Color[] = [];
  #object = new THREE.Object3D();

  /** Wide, high and long, around its middle. */
  add(
    size: Place,
    at: Place,
    color: number,
    { heading = 0, pitch = 0, roll = 0 } = {},
  ) {
    const object = this.#object;
    object.position.set(...at);
    object.rotation.set(pitch, heading, roll, "YXZ");
    object.scale.set(...size);
    object.updateMatrix();
    this.#matrices.push(object.matrix.clone());
    this.#colors.push(new THREE.Color(color));
  }

  /** A long thin one, from one place to another. */
  beam(a: Place, b: Place, thick: number, color: number) {
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const flat = Math.hypot(dx, dz);
    const middle = a.map((v, i) => (v + b[i]) / 2) as Place;
    this.add([thick, thick, Math.hypot(flat, dy)], middle, color, {
      heading: Math.atan2(dx, dz),
      pitch: -Math.atan2(dy, flat),
    });
  }

  build(material: THREE.Material) {
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      material,
      this.#matrices.length,
    );
    this.#matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    this.#colors.forEach((color, i) => mesh.setColorAt(i, color));
    mesh.layers.set(NOT_REFLECTED);
    return mesh;
  }
}

/** Collects flat shapes with four corners. */
export class Quads {
  #points: number[] = [];
  #uvs: number[] = [];
  #extras: number[] = [];

  /**
   * Counterclockwise, as seen from the front. Starts at the bottom left, as far
   * as the picture is concerned: that's a part of it, from 0 to 1.
   */
  add(
    corners: readonly [Place, Place, Place, Place],
    [u1, v1, u2, v2] = [0, 0, 1, 1],
    extras?: readonly (readonly number[])[],
  ) {
    const uvs = [[u1, v1], [u2, v1], [u2, v2], [u1, v2]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      this.#points.push(...corners[i]);
      this.#uvs.push(...uvs[i]);
      if (extras) this.#extras.push(...extras[i]);
    }
  }

  /** The extras are three numbers for each corner, for the shader. */
  build(material: THREE.Material) {
    const geometry = new THREE.BufferGeometry()
      .setAttribute(
        "position",
        new THREE.Float32BufferAttribute(this.#points, 3),
      )
      .setAttribute("uv", new THREE.Float32BufferAttribute(this.#uvs, 2));
    if (this.#extras.length > 0) {
      geometry.setAttribute(
        "extras",
        new THREE.Float32BufferAttribute(this.#extras, 3),
      );
    }
    geometry.computeVertexNormals();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.layers.set(NOT_REFLECTED);
    return mesh;
  }
}

/**
 * Several pictures in one, in rows of so many. Each is drawn from its middle, and the
 * right way round when everything is mirrored.
 */
export function pictures(
  wide: number,
  high: number,
  draw: ((ctx: CanvasRenderingContext2D) => void)[],
  columns = draw.length,
) {
  const rows = Math.ceil(draw.length / columns);
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [wide * columns, high * rows];
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  onMirror((mirrored) => {
    draw.forEach((one, i) => {
      const [x, y] = [i % columns * wide, Math.floor(i / columns) * high];
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, wide, high);
      ctx.clip();
      ctx.clearRect(x, y, wide, high);
      ctx.translate(x + wide / 2, y + high / 2);
      if (mirrored) ctx.scale(-1, 1);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      one(ctx);
      ctx.restore();
    });
    texture.needsUpdate = true;
  });
  /** From its bottom left to its top right. */
  const part = (i: number): [number, number, number, number] => {
    const [column, row] = [i % columns, Math.floor(i / columns)];
    return [
      column / columns,
      1 - (row + 1) / rows,
      (column + 1) / columns,
      1 - row / rows,
    ];
  };
  return { texture, part };
}

/** Always the same number from 0 to 1 for the same place. */
export function luck(a: number, b = 0, c = 0) {
  const n = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453;
  return n - Math.floor(n);
}

/** Wide characters that Japanese signs are written in, in any browser. */
export const SIGN_FONT = `"Noto Sans CJK JP", "Hiragino Sans", "Yu Gothic",
  "Meiryo", "Noto Sans JP", sans-serif`;
