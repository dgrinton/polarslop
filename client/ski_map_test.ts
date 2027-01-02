import { assert } from "@std/assert";
import { edgesAt, landHeight, PASS } from "../shared/mountain.ts";
import { LIFTS, PISTES } from "./ski_map.ts";

const far = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);
/** As far as anyone would slide or walk between a lift and a piste. */
const NEAR = 25;

/** Spots all the way down a piste. */
const along = (path: typeof PISTES[number]["path"]) =>
  path.slice(1).flatMap((b, i) =>
    Array.from({ length: 10 }, (_, n): [number, number] => {
      const a = path[i];
      return [a[0] + (b[0] - a[0]) * n / 10, a[1] + (b[1] - a[1]) * n / 10];
    })
  );

Deno.test("every piste goes down to a lift, and doesn't cross the road", () => {
  for (const { path, half } of PISTES) {
    assert(LIFTS.some(({ from }) => far(from, path.at(-1)!) < NEAR));
    let last = Infinity;
    for (const [x, z] of along(path)) {
      const y = landHeight(x, z);
      assert(y < last + 0.3, `up at ${x}, ${z}`);
      last = y;
      const { progress, aside } = PASS.beside(x, z);
      const { left, right } = edgesAt(progress);
      const isOff = aside < -left.to - half || aside > right.to;
      assert(isOff, `on the road at ${x}, ${z}`);
    }
  }
});

Deno.test("there's a piste down from the top of every lift, and the lifts cross the road", () => {
  for (const { from, to } of LIFTS) {
    const top = landHeight(...to);
    // Nobody has to climb up to it.
    const isJoined = PISTES.some(({ path }) =>
      along(path).some((spot) =>
        far(spot, to) < NEAR && landHeight(...spot) < top + 1
      )
    );
    assert(isJoined, `${to}`);
    const isOver = Array.from({ length: 100 }, (_, i) => i / 100).some((t) => {
      const { progress, aside } = PASS.beside(
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t,
      );
      return Math.abs(aside) < edgesAt(progress).left.to;
    });
    assert(isOver, `${from}`);
  }
});
