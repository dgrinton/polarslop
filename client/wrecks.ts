/** What earlier rounds left on the road, behind the menus. Only for show. */
// @ts-types="@types/three"
import * as THREE from "three";
import { MAX_PLAYERS, TURN_RADIUS } from "../shared/track.ts";
import { createCarModel, looseCoat, SPARE_CARS } from "./car_model.ts";
import { LOOSE, type Panel, PIVOT } from "./car_parts.ts";
import { leaveScorches } from "./marks.ts";
import { fire, Pacer, plume, spread } from "./particles.ts";
import { wharf } from "./scene.ts";

interface Wreck {
  /** Which straight, how far to its left, and how far along. */
  side: 1 | -1;
  aside: number;
  z: number;
  heading: number;
  lies?: "roof" | "side";
  color: number;
  /** At 0 it's burnt out. Otherwise there's some paint left. */
  health: number;
  /** Puffs of smoke per second. */
  smoke: number;
  burns?: boolean;
}
const WRECKS: readonly Wreck[] = [
  {
    side: -1,
    aside: 2.5,
    z: 12,
    heading: 0.7,
    color: 0xe23b3b,
    health: 0,
    smoke: 9,
    burns: true,
  },
  {
    side: -1,
    aside: -3.5,
    z: 47,
    heading: 2.4,
    lies: "roof",
    color: 0xf2b01e,
    health: 14,
    smoke: 5,
  },
  {
    side: -1,
    aside: -4.5,
    z: -38,
    heading: -1.2,
    color: 0x2fa35a,
    health: 8,
    smoke: 5,
  },
  {
    side: 1,
    aside: -2,
    z: -14,
    heading: 1.9,
    lies: "side",
    color: 0x2f7de1,
    health: 14,
    smoke: 6,
  },
  {
    side: 1,
    aside: 3.5,
    z: 31,
    heading: -2.6,
    color: 0x8d4fd6,
    health: 0,
    smoke: 8,
  },
  {
    side: 1,
    aside: 1,
    z: -64,
    heading: 0.4,
    lies: "roof",
    color: 0xf07a24,
    health: 0,
    smoke: 8,
    burns: true,
  },
];
if (WRECKS.length > SPARE_CARS) throw new Error("Too many wrecks");

/** Scorch marks besides the ones under the wrecks: x, z and size. */
const BLASTS = [
  [-9, 26, 1.1],
  [-15.5, -12, 1],
  [-11, -72, 1.2],
  [-16, 78, 1.1],
  [9.5, 8, 1.2],
  [16, -36, 0.9],
  [10, 62, 1.1],
  [14.5, 90, 1],
];
const PANELS_EACH = 6;
/** How far from their wreck they lie. */
const NEAREST_PANEL = 2.2;
const FARTHEST_PANEL = 7;

/** The same numbers every time, so that it always looks as intended. */
let seed = 11;
const random = () => (seed = seed * 48271 % 2147483647) / 2147483647;

const SOOT = new THREE.Color(0x1d1e21);
const ASH = new THREE.Color(0x4b4e53);
const EMBER = new THREE.Color(0xff5a0c);
const FLAME = new THREE.Color(0xffa524);

const group = new THREE.Group();
wharf.add(group);

function lay(wreck: Wreck, index: number) {
  const { side, aside, z, heading, lies, health, color } = wreck;
  const model = createCarModel(MAX_PLAYERS + index);
  const { root } = model;
  root.rotation.order = "YXZ";
  const x = side * TURN_RADIUS + aside;
  // Resting on the cage or the doors, and not quite straight.
  const [height, roll] = lies === "roof"
    ? [0.68, Math.PI - 0.1]
    : lies === "side"
    ? [0.92, Math.PI / 2 + 0.06]
    : [PIVOT, 0];
  root.position.set(x, height, z);
  root.rotation.set(lies === "roof" ? 0.07 : 0, heading, roll);
  model.update({
    color,
    health,
    steer: random() - 0.5,
    rolled: 0,
    spun: 0,
    handbrake: true,
    alarm: 0,
  }, 1);
  group.add(root);
  return { ...wreck, x, model };
}
const wrecks = WRECKS.map(lay);

/** Panels lie flat, whichever way up. */
function strew({ x, z, color, health }: (typeof wrecks)[0]) {
  const coat = looseCoat(color, health > 0 ? 0.25 : 0.5);
  const solid = (Object.keys(LOOSE) as Panel[])
    .filter((p) => LOOSE[p].parts.every(({ kind }) => kind !== "glass"));
  for (let i = 0; i < PANELS_EACH; i++) {
    const { parts, half } = LOOSE[solid[Math.floor(random() * solid.length)]];
    const angle = (i + random()) / PANELS_EACH * 2 * Math.PI;
    const away = NEAREST_PANEL +
      (FARTHEST_PANEL - NEAREST_PANEL) * random() ** 2;
    const thin = Math.min(half.x, half.y, half.z);
    const flat = new THREE.Vector3(
      half.x === thin ? 1 : 0,
      half.x !== thin && half.y === thin ? 1 : 0,
      half.x !== thin && half.y !== thin ? 1 : 0,
    );
    const up = new THREE.Vector3(0, random() < 0.5 ? 1 : -1, 0);
    const piece = new THREE.Group();
    piece.quaternion.setFromUnitVectors(flat, up).premultiply(
      new THREE.Quaternion().setFromAxisAngle(up, random() * 2 * Math.PI),
    );
    // Those that would lie past the edge are pulled back onto the road.
    const middle = Math.sign(x) * TURN_RADIUS;
    const aside = x + Math.sin(angle) * away - middle;
    piece.position.set(
      middle + Math.max(-6, Math.min(6, aside)),
      thin + 0.01,
      z + Math.cos(angle) * away,
    );
    for (const { kind, geometry } of parts) {
      const m = new THREE.Mesh(
        geometry,
        kind === "paint" ? coat.paint : coat.trim,
      );
      m.castShadow = m.receiveShadow = true;
      piece.add(m);
    }
    group.add(piece);
  }
}
wrecks.forEach(strew);

const scorches = [
  ...wrecks.map(({ x, z }) => [x, z, 1.35]),
  ...BLASTS,
].map(([x, z, size]) => ({ x, z, size, turn: random() * 2 * Math.PI }));

const pacer = new Pacer();
const FLAMES = 22;

function smoulder({ x, z, smoke, burns }: (typeof wrecks)[0], i: number) {
  return (dt: number) => {
    for (let due = pacer.due(2 * i, smoke * dt); due > 0; due--) {
      plume.add({
        x: x + spread(1.3),
        y: 0.9,
        z: z + spread(1.3),
        // A light wind.
        vx: 0.9 + spread(0.7),
        vz: 0.5 + spread(0.7),
        size: 0.7 + Math.random() * 0.6,
        color: SOOT.clone().lerp(ASH, Math.random()),
      });
    }
    if (!burns) return;
    for (let due = pacer.due(2 * i + 1, FLAMES * dt); due > 0; due--) {
      fire.add({
        x: x + spread(1.1),
        y: 0.6,
        z: z + spread(1.1),
        vx: spread(0.6),
        vz: spread(0.6),
        size: 0.5 + Math.random() * 0.7,
        color: EMBER.clone().lerp(FLAME, Math.random()),
      });
    }
  };
}
const smoulders = wrecks.map(smoulder);

let wasShown: boolean | null = null;

/** Clear it all away while there's a game to watch. */
export function updateWrecks(isShown: boolean, dt: number) {
  if (isShown) smoulders.forEach((go) => go(dt));
  if (isShown === wasShown) return;
  wasShown = isShown;
  group.visible = isShown;
  leaveScorches(isShown ? scorches : []);
  for (const { model } of wrecks) {
    // All wheels are drawn together, so they need hiding too.
    model.root.scale.setScalar(isShown ? 1 : 0);
    model.placeWheels();
  }
}
