/** Burning ground behind flamethrowers, and burning oil. Only for show. */
// @ts-types="@types/three"
import * as THREE from "three";
import { isAirborne } from "../shared/sim.ts";
import { heightNear, isOverRoad } from "../shared/track.ts";
import {
  FLAME_RANGE,
  isFlaming,
  MOUTHS,
  SLICK_RADIUS,
} from "../shared/weapons.ts";
import { spotOn } from "../shared/body.ts";
import { onLeave } from "./leftovers.ts";
import { fire, jet, JET_SECONDS, Pacer, smoke, spread } from "./particles.ts";
import type { Prediction } from "./prediction.ts";

/** Spots set alight per second, by each flamethrower. */
const SPOT_RATE = 24;
const BURN_SECONDS = 2.2;
/** Smouldering takes up this last part of that. */
const SMOULDER = 0.45;
/** Per second, from each spot. */
const FIRE_RATE = 9;
const SMOKE_RATE = 2.5;
/** The same, from each slick of burning oil. */
const OIL_FIRE_RATE = 45;
const OIL_SMOKE_RATE = 12;
/** Where the flame meets the ground, behind the middle of the car. */
const NEAREST = 5;
const FARTHEST = FLAME_RANGE - MOUTHS.flamethrower.z;

const YELLOW = new THREE.Color(0xffc830);
const RED = new THREE.Color(0xff4208);
const SOOT = new THREE.Color(0x3a3634);

/** Puffs of fire per second out of each flamethrower. */
const JET_RATE = 170;
/** They point down a little: this is how high the far end is. */
const JET_END_HEIGHT = 0.4;
const jets = new Pacer();

interface Spot {
  x: number;
  z: number;
  age: number;
}
let spots: Spot[] = [];
onLeave(() => spots = []);
const pacer = new Pacer();

interface Place {
  x: number;
  z: number;
}

const near = ({ x, z }: Place, width: number) => ({
  x: x + spread(width),
  z: z + spread(width),
  vx: spread(0.6),
  vz: spread(0.6),
});

function flame(place: Place, width: number) {
  fire.add({
    ...near(place, width),
    y: heightNear(place.x, place.z) + 0.2,
    size: 0.7 + Math.random() * 0.6,
    color: YELLOW.clone().lerp(RED, Math.random()),
  });
}

const smoulder = (place: Place, width: number) =>
  smoke.add({
    ...near(place, width),
    y: heightNear(place.x, place.z) + 0.5,
    size: 0.8,
    color: SOOT,
  });

export function emitBurning(
  game: Prediction | null,
  alpha: number,
  dt: number,
) {
  for (const r of game?.racers ?? []) {
    if (!isFlaming(game!.world, r)) continue;
    const pose = game!.pose(r.id, alpha);
    const from = spotOn(pose, MOUTHS.flamethrower);
    const to = spotOn(pose, {
      // It reaches as far from any car.
      y: JET_END_HEIGHT / pose.size,
      z: MOUTHS.flamethrower.z - FLAME_RANGE / pose.size,
    });
    for (let due = jets.due(r.id, JET_RATE * dt); due > 0; due--) {
      const v = {
        vx: r.car.vx + (to.x - from.x) / JET_SECONDS + spread(3),
        vy: (to.y - from.y) / JET_SECONDS + spread(1.5),
        vz: r.car.vz + (to.z - from.z) / JET_SECONDS + spread(3),
      };
      // Some left earlier in this frame, or they'd come out in clumps.
      const since = Math.random() * dt;
      jet.add({
        x: from.x + (v.vx - r.car.vx) * since,
        y: from.y + v.vy * since,
        z: from.z + (v.vz - r.car.vz) * since,
        ...v,
        size: 0.8 + Math.random() * 0.4,
        color: YELLOW.clone().lerp(RED, Math.random()),
      });
    }
    if (isAirborne(r.car)) continue;
    for (let due = pacer.due(r.id, SPOT_RATE * dt); due > 0; due--) {
      const longer = -MOUTHS.flamethrower.z * (pose.size - 1);
      const behind = longer + NEAREST + Math.random() * (FARTHEST - NEAREST);
      const x = pose.x - Math.sin(pose.heading) * behind + spread(behind / 4);
      const z = pose.z - Math.cos(pose.heading) * behind + spread(behind / 4);
      if (isOverRoad(x, z)) spots.push({ x, z, age: 0 });
    }
  }

  for (const s of spots) {
    s.age += dt;
    const left = 1 - s.age / BURN_SECONDS;
    if (left > SMOULDER && Math.random() < FIRE_RATE * dt) flame(s, 0.8);
    if (Math.random() < SMOKE_RATE * dt) smoulder(s, 0.8);
  }
  spots = spots.filter((s) => s.age < BURN_SECONDS);

  for (const s of game?.world.slicks ?? []) {
    if (!s.burning) continue;
    const width = SLICK_RADIUS * 1.5;
    const at = { x: s.x + spread(width), z: s.z + spread(width) };
    // Slicks are cut off at the edge of the road.
    if (!isOverRoad(at.x, at.z)) continue;
    if (Math.random() < OIL_FIRE_RATE * dt) flame(at, 0);
    if (Math.random() < OIL_SMOKE_RATE * dt) smoulder(at, 0);
  }
}
