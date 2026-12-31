import { assert, assertAlmostEquals } from "@std/assert";
import { LOOP, pathAt } from "./flight_path.ts";

Deno.test("the helicopter faces where it flies, all the way round", () => {
  const step = 0.01;
  let turned = 0;
  for (let s = 0; s < LOOP; s += 0.5) {
    const [a, b] = [pathAt(s), pathAt(s + step)];
    // No jumps, not even where the straights meet the turns.
    assertAlmostEquals(b.x - a.x, Math.sin(a.heading) * step, 1e-4);
    assertAlmostEquals(b.z - a.z, Math.cos(a.heading) * step, 1e-4);
    const turn = pathAt(s + 0.5).heading - a.heading;
    turned += Math.atan2(Math.sin(turn), Math.cos(turn));
  }
  // Once round to the left, like the cars.
  assertAlmostEquals(turned, 2 * Math.PI, 0.05);
  assert(pathAt(0).x < 0);
});
