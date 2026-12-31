import { assert } from "@std/assert";
import { Color } from "three";
import type { Racer } from "../shared/world.ts";
import { carColor, setColorblind, updateColors } from "./colors.ts";

/** How others see linear red, green and blue: Machado et al., 2009. */
const EYES = {
  usual: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopia: [
    ...[0.152286, 1.052583, -0.204868],
    ...[0.114503, 0.786281, 0.099216],
    ...[-0.003882, -0.048116, 1.051998],
  ],
  deuteranopia: [
    ...[0.367322, 0.860646, -0.227968],
    ...[0.280085, 0.672501, 0.047413],
    ...[-0.011820, 0.042940, 0.968881],
  ],
  tritanopia: [
    ...[1.255528, -0.076749, -0.178779],
    ...[-0.078411, 0.930809, 0.147602],
    ...[0.004733, 0.691367, 0.303900],
  ],
};

/** In Oklab, where distances are about how different colours look. */
function seen(color: number, eyes: number[]) {
  const rgb = new Color(color).toArray();
  const [r, g, b] = [0, 3, 6].map((row) =>
    Math.max(0, Math.min(1, rgb.reduce((s, v, i) => s + v * eyes[row + i], 0)))
  );
  const l = Math.cbrt(0.4122 * r + 0.5363 * g + 0.0515 * b);
  const m = Math.cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b);
  const s = Math.cbrt(0.0883 * r + 0.2817 * g + 0.63 * b);
  return [
    0.2105 * l + 0.7936 * m - 0.0041 * s,
    1.978 * l - 2.4286 * m + 0.4506 * s,
    0.026 * l + 0.7828 * m - 0.8087 * s,
  ];
}

/** Between the two most alike cars of different teams. */
function closest(teams: number, eyes: number[]) {
  const cars = Array.from({ length: 8 }, (_, id) => ({ id, team: id % teams }));
  updateColors(cars as Racer[]);
  let least = Infinity;
  for (const a of cars) {
    for (const b of cars.filter((c) => c.team !== a.team)) {
      const [p, q] = [a, b].map(({ id }) => seen(carColor(id), eyes));
      least = Math.min(least, Math.hypot(...p.map((v, i) => v - q[i])));
    }
  }
  return least;
}

Deno.test("colorblind mode keeps teams apart, whoever is looking", () => {
  try {
    for (const teams of [2, 3, 4]) {
      for (const [name, eyes] of Object.entries(EYES)) {
        setColorblind(true);
        const distance = closest(teams, eyes);
        assert(distance > 0.15, `${teams} teams, ${name}: ${distance}`);
      }
    }
    // Otherwise there'd be no need for it.
    setColorblind(false);
    assert(closest(4, EYES.deuteranopia) < 0.08);
  } finally {
    setColorblind(false);
  }
});
