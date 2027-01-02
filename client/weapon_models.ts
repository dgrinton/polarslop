/**
 * What cars carry on their roofs. MOUTHS in weapons.ts has to match where
 * things come out of them.
 */
// @ts-types="@types/three"
import * as THREE from "three";
// @ts-types="@types/three/addons/utils/BufferGeometryUtils.js"
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { MINE_RADIUS, type Weapon } from "../shared/weapons.ts";
import { envMap } from "./car_model.ts";
import { dimmed, reflectsDay } from "./night.ts";
import { box, part, type Position, strut, tube } from "./car_parts.ts";

/** Where they sit on a car, from the ground under its middle. */
export const MOUNT = { y: 1.3, z: -0.3 };

const BLACK = 0x14161a;
const GUNMETAL = 0x343a43;
const STEEL = 0x9aa3ae;
const IRON = 0x23262b;
const BRASS = 0xc99a3c;
const RED = 0xc42f1e;
const YELLOW = 0xf2b61e;
const ORANGE = 0xff6a1a;
const OLIVE = 0x5f6d3c;
const WOOD = 0x7d4a26;
const WHITE = 0xe9edf1;
const BLUE = 0x2f8fff;
const TEAL = 0x18f0a0;
const VIOLET = 0xb060ff;
const CYAN = 0x50e8ff;

const SIDES = [-1, 1];
/** Evenly spaced angles, all the way round. */
const around = (count: number) =>
  Array.from({ length: count }, (_, i) => i * 2 * Math.PI / count);

/** Round and standing upright, with a radius for the top and the bottom. */
const can = (
  top: number,
  bottom: number,
  height: number,
  color: number,
  at: Position,
  sides = 20,
) => part(new THREE.CylinderGeometry(top, bottom, height, sides), color, at);

/** Round and lying along z, with a radius for the front and the back. */
const pipe = (
  front: number,
  back: number,
  length: number,
  color: number,
  at: Position,
) =>
  part(
    new THREE.CylinderGeometry(front, back, length, 20).rotateX(Math.PI / 2),
    color,
    at,
  );

/** Round and lying along z, with rounded ends. */
const tank = (radius: number, length: number, color: number, at: Position) =>
  part(
    new THREE.CapsuleGeometry(radius, length - 2 * radius, 6, 18)
      .rotateX(Math.PI / 2),
    color,
    at,
  );

/** A ring about the z axis. */
const ring = (radius: number, thick: number, color: number, at: Position) =>
  part(new THREE.TorusGeometry(radius, thick, 8, 22), color, at);

const ball = (radius: number, color: number, at: Position) =>
  part(new THREE.SphereGeometry(radius, 16, 12), color, at);

/** A bent hose through some places. */
const hose = (radius: number, color: number, ...through: Position[]) =>
  part(
    new THREE.TubeGeometry(
      new THREE.CatmullRomCurve3(
        through.map((p) => new THREE.Vector3(...p)),
      ),
      14,
      radius,
      8,
    ),
    color,
  );

/** What holds them to the roof. */
const rack = () => [
  box([0.74, 0.04, 0.7], BLACK, [0, 0.05, 0]),
  ...SIDES.flatMap((x) => [
    box([0.06, 0.06, 0.94], GUNMETAL, [x * 0.36, 0.04, 0]),
    ...SIDES.map((z) =>
      can(0.035, 0.035, 0.03, STEEL, [x * 0.36, 0.085, z * 0.4], 6)
    ),
  ]),
];

interface Shapes {
  solid: THREE.BufferGeometry[];
  /** Lit from inside. */
  glowing?: THREE.BufferGeometry[];
  /** Turns about its own z axis while firing. */
  spinning?: { shapes: THREE.BufferGeometry[]; at: Position };
  /** Lying flat. The blades turn inside the guard. */
  rotors?: {
    guard: THREE.BufferGeometry[];
    blades: THREE.BufferGeometry[];
    at: Position[];
  };
}

function mortar(): Shapes {
  // Built lying along z with its mouth at the origin, then raised.
  const raised = [
    pipe(0.2, 0.22, 1.1, GUNMETAL, [0, 0, -0.55]),
    pipe(0.27, 0.21, 0.16, BLACK, [0, 0, -0.08]),
    ring(0.235, 0.035, ORANGE, [0, 0, -0.005]),
    pipe(0.19, 0.19, 0.02, 0x050506, [0, 0, 0]),
    ...[-0.32, -0.42].map((z) => ring(0.213, 0.018, STEEL, [0, 0, z])),
    pipe(0.255, 0.255, 0.22, BLACK, [0, 0, -0.72]),
    ball(0.225, GUNMETAL, [0, 0, -1.1]),
  ].map((g) => g.rotateX(-Math.PI / 4).translate(0, 1.04, 0.64));
  const shell = (x: number, z: number) => [
    can(0.075, 0.075, 0.24, OLIVE, [x, 0.2, z], 14),
    part(new THREE.ConeGeometry(0.075, 0.13, 14), ORANGE, [x, 0.385, z]),
  ];
  return {
    solid: [
      ...rack(),
      can(0.36, 0.4, 0.08, GUNMETAL, [0, 0.11, 0], 28),
      ...around(8).map((a) =>
        can(0.025, 0.025, 0.03, STEEL, [
          Math.sin(a) * 0.33,
          0.16,
          Math.cos(a) * 0.33,
        ], 6)
      ),
      ...SIDES.flatMap((x) => [
        // The cradle, and the pistons that raise it.
        strut([x * 0.29, 0.12, -0.16], [x * 0.29, 0.56, 0.12], 0.055, STEEL),
        strut([x * 0.29, 0.12, 0.3], [x * 0.29, 0.56, 0.12], 0.04, STEEL),
        strut([x * 0.2, 0.14, 0.36], [x * 0.2, 0.74, 0.4], 0.028, BRASS),
        ball(0.07, BLACK, [x * 0.29, 0.56, 0.12]),
      ]),
      ...SIDES.flatMap((x) => shell(x * 0.33, -0.33)),
      ...raised,
    ],
  };
}

/** Where a minigun's barrels end, from the middle of the mount. */
const MINIGUN_END = 1.75;

function machinegun(): Shapes {
  const y = 0.34;
  const length = 1.2;
  const barrels = [
    ...around(6).flatMap((a) => {
      const x = Math.sin(a) * 0.085;
      const up = Math.cos(a) * 0.085;
      return [
        tube(0.027, length, STEEL, [x, up, length / 2]),
        tube(0.018, 0.004, 0x050506, [x, up, length - 0.001]),
      ];
    }),
    ...[0.12, 0.62, length - 0.08].map((z) =>
      pipe(0.128, 0.128, 0.05, BLACK, [0, 0, z])
    ),
    tube(0.03, length - 0.1, GUNMETAL, [0, 0, length / 2 - 0.05]),
  ];
  // A belt of bullets, from the box up to the gun.
  const belt = Array.from({ length: 9 }, (_, i) => {
    const a = i / 8 * Math.PI * 0.75;
    return tube(0.022, 0.16, BRASS, [
      0.35 - i * 0.026,
      0.34 + Math.sin(a) * 0.15,
      0.02,
    ]);
  });
  return {
    solid: [
      ...rack(),
      can(0.2, 0.24, 0.1, GUNMETAL, [0, 0.12, 0]),
      ...SIDES.map((x) => box([0.05, 0.32, 0.22], STEEL, [x * 0.17, 0.28, 0])),
      box([0.27, 0.27, 0.56], GUNMETAL, [0, y, -0.12]),
      box([0.2, 0.05, 0.4], BLACK, [0, y + 0.15, -0.14]),
      pipe(0.15, 0.17, 0.3, BLACK, [0, y, 0.3]),
      ring(0.155, 0.02, STEEL, [0, y, 0.44]),
      pipe(0.09, 0.06, 0.16, STEEL, [0, y, -0.46]),
      box([0.24, 0.3, 0.42], OLIVE, [0.4, 0.23, -0.02]),
      box([0.25, 0.04, 0.44], GUNMETAL, [0.4, 0.38, -0.02]),
      box([0.02, 0.06, 0.2], YELLOW, [0.525, 0.24, -0.02]),
      ...belt,
    ],
    spinning: { shapes: barrels, at: [0, y, MINIGUN_END - length] },
  };
}

function flamethrower(): Shapes {
  const y = 0.3;
  return {
    solid: [
      ...rack(),
      ...SIDES.flatMap((x) => [
        tank(0.2, 1.05, RED, [x * 0.235, 0.29, 0.02]),
        ...[-0.22, 0.28].map((z) =>
          ring(0.203, 0.017, STEEL, [x * 0.235, 0.29, z])
        ),
        box([0.12, 0.012, 0.2], YELLOW, [x * 0.235, 0.488, 0.03]),
        // Valves, and hoses to the gun.
        tube(0.05, 0.1, BRASS, [x * 0.235, 0.29, -0.54]),
        hose(
          0.032,
          BLACK,
          [x * 0.235, 0.29, -0.57],
          [x * 0.22, 0.31, -0.7],
          [x * 0.09, 0.32, -0.76],
          [0, y, -0.86],
        ),
      ]),
      tank(0.09, 0.6, STEEL, [0, 0.5, 0.05]),
      ring(0.05, 0.014, BRASS, [0, 0.5, -0.27]),
      box([0.16, 0.16, 0.26], GUNMETAL, [0, y, -0.66]),
      tube(0.06, 0.8, GUNMETAL, [0, y, -1.12]),
      // To keep the heat in.
      ...[-0.9, -0.99, -1.08, -1.17, -1.26].map((z) =>
        pipe(0.088, 0.088, 0.035, STEEL, [0, y, z])
      ),
      pipe(0.075, 0.15, 0.26, BLACK, [0, y, -1.53]),
      ring(0.14, 0.02, STEEL, [0, y, -1.66]),
      tube(0.018, 0.5, BRASS, [0, y - 0.13, -1.38]),
    ],
    glowing: [
      pipe(0.08, 0.115, 0.01, ORANGE, [0, y, -1.665]),
      ball(0.03, 0xffd060, [0, y - 0.13, -1.64]),
    ],
  };
}

function oil(): Shapes {
  const y = 0.4;
  const spout = -0.55;
  return {
    solid: [
      ...rack(),
      // A cradle, with a drum on its side.
      ...[-0.27, 0.27].flatMap((z) =>
        SIDES.map((x) =>
          strut([x * 0.33, 0.07, z], [x * 0.24, 0.26, z], 0.04, STEEL)
        )
      ),
      pipe(0.32, 0.32, 0.92, 0x23212b, [0, y, 0]),
      ...[-0.45, -0.16, 0.16, 0.45].map((z) =>
        ring(0.32, 0.02, BLACK, [0, y, z])
      ),
      pipe(0.325, 0.325, 0.2, YELLOW, [0, y, 0]),
      ...around(10).map((a) =>
        part(
          new THREE.BoxGeometry(0.07, 0.012, 0.24).rotateY(0.6)
            .translate(0, 0.325, 0).rotateZ(a),
          BLACK,
          [0, y, 0],
        )
      ),
      // The tap that it pours from.
      tube(0.075, 0.12, BRASS, [0, y - 0.16, -0.5]),
      hose(
        0.055,
        GUNMETAL,
        [0, y - 0.16, spout],
        [0, y - 0.15, spout - 0.12],
        [0, y - 0.24, spout - 0.2],
      ),
      strut([0, y - 0.1, spout], [0, y + 0.02, spout], 0.018, STEEL),
      strut([-0.1, y + 0.02, spout], [0.1, y + 0.02, spout], 0.022, RED),
      ball(0.05, 0x08070b, [0, y - 0.27, spout - 0.21]),
    ],
  };
}

function flashbang(): Shapes {
  const holes = [0.3, 0.5, 0.7].flatMap((y, row) =>
    around(6).map((a) =>
      part(
        new THREE.CylinderGeometry(0.045, 0.045, 0.02, 12)
          .rotateX(Math.PI / 2).translate(0, 0, 0.198)
          .rotateY(a + row * Math.PI / 6),
        0x050506,
        [0, y, 0],
      )
    )
  );
  return {
    solid: [
      ...rack(),
      can(0.27, 0.31, 0.08, GUNMETAL, [0, 0.11, 0], 6),
      can(0.2, 0.2, 0.62, WHITE, [0, 0.47, 0], 24),
      ...holes,
      can(0.235, 0.235, 0.07, BLACK, [0, 0.18, 0], 6),
      can(0.235, 0.235, 0.07, BLACK, [0, 0.8, 0], 6),
      can(0.08, 0.1, 0.12, STEEL, [0, 0.89, 0], 12),
      box([0.12, 0.05, 0.12], GUNMETAL, [0, 0.97, 0]),
      // The lever and the pin.
      strut([0, 0.98, -0.02], [0, 0.95, -0.24], 0.025, STEEL),
      strut([0, 0.95, -0.24], [0, 0.5, -0.27], 0.025, STEEL),
      ring(0.075, 0.014, BRASS, [0.14, 0.93, 0]),
      ...SIDES.map((x) =>
        strut([x * 0.34, 0.07, 0], [x * 0.2, 0.4, 0], 0.03, STEEL)
      ),
    ],
    glowing: [0.4, 0.6].map((y) =>
      can(0.206, 0.206, 0.035, BLUE, [0, y, 0], 24)
    ),
  };
}

function shotgun(): Shapes {
  const y = 0.3;
  const arms = around(4).flatMap((quarter) =>
    [
      ...SIDES.flatMap((x) => [
        tube(0.062, 0.86, GUNMETAL, [x * 0.066, y, 0.6]),
        ring(0.062, 0.014, STEEL, [x * 0.066, y, 1.03]),
        tube(0.046, 0.006, 0x050506, [x * 0.066, y, 1.03]),
      ]),
      box([0.05, 0.03, 0.7], BLACK, [0, y + 0.06, 0.62]),
      box([0.2, 0.1, 0.34], WOOD, [0, y - 0.07, 0.56]),
      ball(0.018, BRASS, [0, y + 0.09, 0.98]),
    ].map((g) => g.rotateY(quarter))
  );
  return {
    solid: [
      ...rack(),
      can(0.2, 0.26, 0.12, GUNMETAL, [0, 0.12, 0]),
      can(0.27, 0.27, 0.24, BLACK, [0, y, 0], 8),
      can(0.21, 0.27, 0.06, STEEL, [0, y + 0.15, 0], 8),
      // Spare shells on top.
      ...around(6).flatMap((a) => {
        const [x, z] = [Math.sin(a) * 0.12, Math.cos(a) * 0.12];
        return [
          can(0.036, 0.036, 0.12, RED, [x, y + 0.24, z], 12),
          can(0.038, 0.038, 0.035, BRASS, [x, y + 0.19, z], 12),
        ];
      }),
      ...arms,
    ],
  };
}

/** This one also lies on the road. */
function mine(): Shapes {
  const r = MINE_RADIUS;
  const outline = [
    [0, 0.02],
    [r * 0.82, 0.02],
    [r * 0.92, 0.08],
    [r * 0.92, 0.13],
    [r * 0.78, 0.2],
    [r * 0.45, 0.25],
    [0, 0.26],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const spikes = around(8).flatMap((a) => [
    part(
      new THREE.ConeGeometry(0.05, 0.2, 10).translate(0, 0.1, 0)
        .rotateX(0.7).translate(0, 0.17, r * 0.66).rotateY(a),
      STEEL,
    ),
    part(
      new THREE.CylinderGeometry(0.07, 0.085, 0.05, 10)
        .rotateX(0.7).translate(0, 0.18, r * 0.67).rotateY(a),
      BLACK,
    ),
  ]);
  return {
    solid: [
      part(new THREE.LatheGeometry(outline, 28), GUNMETAL),
      part(
        new THREE.TorusGeometry(r * 0.93, 0.028, 8, 32).rotateX(Math.PI / 2),
        YELLOW,
        [0, 0.105, 0],
      ),
      ...spikes,
      can(0.17, 0.2, 0.06, BLACK, [0, 0.27, 0]),
    ],
    glowing: [
      part(
        new THREE.SphereGeometry(0.125, 16, 8, 0, 2 * Math.PI, 0, Math.PI / 2),
        0xff2418,
        [0, 0.29, 0],
      ),
    ],
  };
}

function laser(): Shapes {
  const y = 0.38;
  const coils = [0.3, 0.52, 0.74, 0.96, 1.18];
  return {
    solid: [
      ...rack(),
      can(0.24, 0.3, 0.12, GUNMETAL, [0, 0.12, 0]),
      ...SIDES.flatMap((x) => [
        box([0.06, 0.34, 0.3], STEEL, [x * 0.23, 0.27, -0.05]),
        // Rails along the barrel, which hold the coils.
        box([0.045, 0.09, 1.25], WHITE, [x * 0.19, y, 0.82]),
        tank(0.085, 0.62, GUNMETAL, [x * 0.33, 0.36, -0.22]),
        hose(
          0.025,
          BLACK,
          [x * 0.33, 0.4, 0.08],
          [x * 0.3, 0.56, 0.2],
          [x * 0.12, 0.54, 0.3],
        ),
      ]),
      tank(0.24, 0.95, WHITE, [0, y, -0.12]),
      ...[-0.36, 0.12].map((z) => ring(0.24, 0.022, BLACK, [0, y, z])),
      pipe(0.1, 0.13, 1.25, GUNMETAL, [0, y, 0.92]),
      ...coils.map((z) => ring(0.145, 0.03, STEEL, [0, y, z])),
      pipe(0.2, 0.13, 0.16, BLACK, [0, y, 1.5]),
      ring(0.185, 0.018, STEEL, [0, y, 1.582]),
    ],
    glowing: [
      ...coils.slice(1).map((z) => tube(0.142, 0.07, TEAL, [0, y, z - 0.11])),
      pipe(0.13, 0.13, 0.01, TEAL, [0, y, 1.58]),
      box([0.05, 0.02, 0.5], TEAL, [0, y + 0.235, -0.12]),
    ],
  };
}

/** From the middle of a rotor to the ends of its blades. */
export const ROTOR_RADIUS = 0.42;

function quadcopter(): Shapes {
  // Where ROTORS in weapons.ts are, from the MOUNT.
  const y = 0.5;
  const corners = SIDES.flatMap((x) =>
    SIDES.map((z): Position => [x * 0.78, y, z * 0.72])
  );
  /** A flat piece of a strap, across the car. */
  const strap = (from: [number, number], to: [number, number], z: number) => {
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    return part(
      new THREE.BoxGeometry(Math.hypot(dx, dy) + 0.02, 0.022, 0.1)
        .rotateZ(Math.atan2(dy, dx)),
      YELLOW,
      [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, z],
    );
  };
  return {
    solid: [
      box([0.4, 0.17, 0.72], WHITE, [0, 0.27, 0]),
      box([0.3, 0.07, 0.5], GUNMETAL, [0, 0.385, -0.04]),
      box([0.24, 0.1, 0.36], BLACK, [0, 0.14, 0]), // battery
      // A camera, looking ahead.
      ball(0.08, BLACK, [0, 0.24, 0.41]),
      tube(0.045, 0.05, STEEL, [0, 0.24, 0.48]),
      // Skids, which stand on the roof.
      ...SIDES.flatMap((x) => [
        strut([x * 0.33, 0.03, -0.42], [x * 0.33, 0.03, 0.42], 0.025, BLACK),
        ...SIDES.map((z) =>
          strut(
            [x * 0.33, 0.03, z * 0.2],
            [x * 0.17, 0.22, z * 0.2],
            0.02,
            BLACK,
          )
        ),
      ]),
      ...corners.flatMap(([x, , z]) => [
        strut([x * 0.2, 0.3, z * 0.4], [x, 0.36, z], 0.042, GUNMETAL),
        can(0.075, 0.085, 0.13, STEEL, [x, 0.38, z], 14),
      ]),
      // Ratchet straps over its back, hooked on below the windows.
      ...[-0.2, 0.2].flatMap((z) => [
        strap([-0.21, 0.43], [0.21, 0.43], z),
        ...SIDES.flatMap((x) => [
          strap([x * 0.21, 0.43], [x * 0.6, 0.02], z),
          strap([x * 0.6, 0.02], [x * 0.76, -0.42], z),
          box([0.04, 0.09, 0.12], STEEL, [x * 0.77, -0.44, z]),
        ]),
        box([0.1, 0.05, 0.13], RED, [0.41, 0.24, z]),
      ]),
    ],
    glowing: [
      // Red on the left and green on the right, like aircraft.
      ...SIDES.flatMap((x) =>
        SIDES.map((z) =>
          ball(0.032, x > 0 ? 0xff3020 : 0x30ff60, [x * 0.78, 0.3, z * 0.72])
        )
      ),
      box([0.12, 0.012, 0.05], 0x60d0ff, [0, 0.425, -0.05]),
    ],
    rotors: {
      guard: [
        part(
          new THREE.TorusGeometry(ROTOR_RADIUS + 0.03, 0.022, 8, 28)
            .rotateX(Math.PI / 2),
          ORANGE,
        ),
        ...[0, Math.PI / 2].map((a) =>
          part(
            new THREE.BoxGeometry(2 * ROTOR_RADIUS + 0.05, 0.014, 0.022)
              .rotateY(a),
            BLACK,
            [0, -0.05, 0],
          )
        ),
      ],
      blades: [
        ...SIDES.map((x) =>
          part(
            new THREE.BoxGeometry(ROTOR_RADIUS, 0.012, 0.075).rotateX(x * 0.3)
              .translate(x * ROTOR_RADIUS / 2, 0, 0),
            BLACK,
          )
        ),
        can(0.045, 0.05, 0.06, STEEL, [0, 0, 0], 12),
      ],
      at: corners,
    },
  };
}

/** A gyroscope round a bright core, with the electronics that drive it. */
function blink(): Shapes {
  const middle = 0.66;
  /** A ring round the core, turned in two directions. */
  const hoop = (
    radius: number,
    thick: number,
    color: number,
    [tilt, turn]: [number, number],
  ) =>
    part(
      new THREE.TorusGeometry(radius, thick, 8, 36).rotateX(tilt).rotateY(turn),
      color,
      [0, middle, 0],
    );
  /** Something on the outside of the biggest ring, which stands upright. */
  const onHoop = (shape: THREE.BufferGeometry, color: number, angle: number) =>
    part(shape.translate(0, 0.4, 0).rotateZ(angle), color, [0, middle, 0]);
  const corners = SIDES.flatMap((x) => SIDES.map((z) => [x, z]));
  return {
    solid: [
      ...rack(),
      can(0.3, 0.36, 0.1, GUNMETAL, [0, 0.12, 0], 8),
      can(0.22, 0.27, 0.07, BLACK, [0, 0.2, 0], 8),
      // Three rings inside each other, each at its own angle.
      hoop(0.37, 0.034, WHITE, [0, 0]),
      hoop(0.29, 0.02, STEEL, [1.1, 0.5]),
      hoop(0.225, 0.016, BRASS, [0.5, -0.9]),
      ...around(8).map((a) =>
        onHoop(new THREE.BoxGeometry(0.1, 0.06, 0.12), BLACK, a + Math.PI / 8)
      ),
      ...SIDES.map((x) =>
        strut([x * 0.33, 0.1, 0], [x * 0.38, 0.5, 0], 0.035, GUNMETAL)
      ),
      // Capacitors at the corners, with cables to the ring.
      ...corners.flatMap(([x, z]) => [
        can(0.075, 0.075, 0.26, WHITE, [x * 0.3, 0.21, z * 0.33], 16),
        can(0.05, 0.075, 0.03, STEEL, [x * 0.3, 0.355, z * 0.33], 16),
        hose(
          0.014,
          z > 0 ? RED : BLACK,
          [x * 0.3, 0.36, z * 0.33],
          [x * 0.33, 0.46, z * 0.27],
          [x * 0.38, 0.48, z * 0.12],
          [x * 0.36, 0.56, z * 0.03],
        ),
      ]),
      // A circuit board at the back, with chips on it.
      box([0.4, 0.26, 0.02], 0x0f5a3c, [0, 0.23, -0.42]),
      box([0.12, 0.1, 0.03], BLACK, [-0.09, 0.25, -0.435]),
      ...[0.04, 0.1, 0.16].map((x) =>
        box([0.035, 0.08, 0.03], BLACK, [x, 0.28, -0.435])
      ),
      ...[0.05, 0.11, 0.17].map((x) =>
        tube(0.018, 0.03, BRASS, [x, 0.17, -0.44])
      ),
      // Fins at the front, to cool it.
      ...[-0.15, -0.09, -0.03, 0.03, 0.09, 0.15].map((x) =>
        box([0.018, 0.16, 0.14], STEEL, [x, 0.17, 0.4])
      ),
      // Aerials.
      ...SIDES.map((x) =>
        strut([x * 0.17, 0.3, -0.42], [x * 0.24, 0.86, -0.5], 0.01, STEEL)
      ),
    ],
    glowing: [
      ball(0.115, 0xf0e0ff, [0, middle, 0]),
      hoop(0.165, 0.012, VIOLET, [1.4, 0.2]),
      ...around(8).map((a) =>
        onHoop(
          new THREE.BoxGeometry(0.05, 0.075, 0.06),
          VIOLET,
          a + Math.PI / 8,
        )
      ),
      can(0.275, 0.29, 0.018, CYAN, [0, 0.178, 0], 8),
      ...corners.flatMap(([x, z]) =>
        [0.16, 0.22, 0.28].map((y) =>
          can(0.079, 0.079, 0.018, CYAN, [x * 0.3, y, z * 0.33], 16)
        )
      ),
      ...SIDES.map((x) => ball(0.024, VIOLET, [x * 0.24, 0.87, -0.5])),
      // Lights on the board.
      ...[TEAL, TEAL, ORANGE].map((color, i) =>
        box([0.022, 0.022, 0.012], color, [-0.15 + i * 0.05, 0.15, -0.434])
      ),
    ],
  };
}

/** A plain iron ball, round the origin. */
export const ironBall = (radius: number) =>
  part(new THREE.SphereGeometry(radius, 48, 32), IRON);

function heavyBall(): Shapes {
  const [radius, middle] = [0.46, 0.56];
  return {
    solid: [
      ...rack(),
      can(0.26, 0.32, 0.12, GUNMETAL, [0, 0.12, 0], 8),
      ironBall(radius).translate(0, middle, 0),
      // Held at the back by an arm that lets go of it.
      ...SIDES.map((x) =>
        strut([x * 0.33, 0.08, 0.3], [x * 0.47, middle, 0], 0.04, RED)
      ),
    ],
  };
}

/** Those with files of their own, or that nobody can hold. */
type NotHere = "fave" | "snake" | "bomb";
const BUILD: Record<Exclude<Weapon, NotHere>, () => Shapes> = {
  mortar,
  machinegun,
  flamethrower,
  oil,
  flashbang,
  shotgun,
  mine,
  laser,
  quadcopter,
  blink,
  ball: heavyBall,
};

export const solidMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.42,
  metalness: 0.45,
  envMap,
  envMapIntensity: 0.8,
});
reflectsDay(solidMaterial);
const glowingMaterial = new THREE.MeshBasicMaterial({ vertexColors: true });

/** What blades look like when they turn too fast to see. */
const blurMaterial = dimmed(
  new THREE.MeshBasicMaterial({
    color: 0xc4d2dc,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
    side: THREE.DoubleSide,
  }),
  "color",
);
const blurGeometry = new THREE.CircleGeometry(ROTOR_RADIUS, 28)
  .rotateX(-Math.PI / 2);

const ROTOR = "rotor";
/** How fast blades turn, in radians per second, and how quickly that changes. */
const IDLE_SPIN = 14;
const FULL_SPIN = 75;
const SPIN_UP = 12;
const BLUR_SPIN = 30;

const SPINNING = "spinning";
/** In radians per second. */
const SPIN_SPEED = 28;

function build({ solid, glowing, spinning, rotors }: Shapes) {
  const add = (shapes: THREE.BufferGeometry[], material: THREE.Material) => {
    const m = new THREE.Mesh(mergeGeometries(shapes), material);
    m.castShadow = true;
    model.add(m);
    return m;
  };
  const model = new THREE.Group();
  add(solid, solidMaterial);
  if (glowing) add(glowing, glowingMaterial).castShadow = false;
  if (spinning) {
    const m = add(spinning.shapes, solidMaterial);
    m.position.set(...spinning.at);
    m.name = SPINNING;
  }
  if (rotors) {
    const [guard, blades] = [rotors.guard, rotors.blades].map((shapes) =>
      mergeGeometries(shapes)
    );
    for (const at of rotors.at) {
      const rotor = new THREE.Group();
      rotor.name = ROTOR;
      rotor.position.set(...at);
      rotor.add(
        new THREE.Mesh(blades, solidMaterial),
        new THREE.Mesh(blurGeometry, blurMaterial),
        new THREE.Mesh(guard, solidMaterial),
      );
      rotor.children[2].castShadow = true;
      model.add(rotor);
    }
  }
  return model;
}

/** Cars get copies of these, which share their geometry and materials. */
const originals = new Map<Weapon, THREE.Group>();

export function createWeaponModel(weapon: Weapon) {
  if (weapon === "fave" || weapon === "snake" || weapon === "bomb") {
    return null;
  }
  let original = originals.get(weapon);
  if (!original) {
    original = build(BUILD[weapon]());
    originals.set(weapon, original);
  }
  return original.clone();
}

/** Turn whatever turns while a weapon fires. */
export function spinWeapon(model: THREE.Object3D, dt: number) {
  const part = model.getObjectByName(SPINNING);
  if (part) {
    part.rotation.z = (part.rotation.z + SPIN_SPEED * dt) % (2 * Math.PI);
  }
}

/** Turn a quadcopter's blades, faster while it's working. */
export function spinRotors(
  model: THREE.Object3D,
  isWorking: boolean,
  dt: number,
) {
  const wanted = isWorking ? FULL_SPIN : IDLE_SPIN;
  const last = model.userData.spin ?? IDLE_SPIN;
  const spin = wanted + (last - wanted) * Math.exp(-SPIN_UP * dt);
  model.userData.spin = spin;
  const rotors = model.children.filter((c) => c.name === ROTOR);
  rotors.forEach(({ children: [blades, blur] }, i) => {
    // Neighbours turn opposite ways, as on real ones.
    const way = i === 0 || i === 3 ? 1 : -1;
    blades.rotation.y = (blades.rotation.y + way * spin * dt) % (2 * Math.PI);
    blur.visible = spin > BLUR_SPIN;
  });
}
