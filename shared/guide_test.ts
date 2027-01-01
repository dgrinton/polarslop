import { assert, assertAlmostEquals, assertThrows } from "@std/assert";
import { type Corner, createGuide, rightOf } from "./guide.ts";

/** Bends both ways, of every size, and no side along x or z. */
const CORNERS: Corner[] = [
  { x: 10, z: 200, y: 0, radius: 15 },
  { x: 90, z: 150, y: 12, radius: 15 },
  { x: 140, z: 240, y: 20, radius: 40 },
  { x: 260, z: 60, y: 30, radius: 50 },
  { x: 120, z: -40, y: 8, radius: 20 },
];
const guide = createGuide(CORNERS);

Deno.test("the guide line is one smooth loop", () => {
  const STEP = 0.1;
  for (let p = 0; p < guide.length; p += STEP) {
    const [a, b] = [guide.at(p), guide.at(p + STEP)];
    assertAlmostEquals(Math.hypot(b.x - a.x, b.z - a.z), STEP, 1e-3);
    const heading = Math.atan2(b.x - a.x, b.z - a.z);
    assertAlmostEquals(Math.cos(heading - a.heading), 1, 1e-4);
    assert(Math.abs(b.y - a.y) < STEP, `a step at ${p}`);
  }
  assertAlmostEquals(guide.at(-5).x, guide.at(guide.length - 5).x, 1e-9);
});

Deno.test("the guide line finds places beside it again", () => {
  for (let p = 0.05; p < guide.length; p += 0.7) {
    const { x, z, heading } = guide.at(p);
    const right = rightOf(heading);
    for (const aside of [-7, 0, 7]) {
      const found = guide.beside(x + right.x * aside, z + right.z * aside);
      assertAlmostEquals(found.progress, p, 1e-6);
      assertAlmostEquals(found.aside, aside, 1e-6);
    }
  }
});

Deno.test("the guide line finds the nearest place from far away too", () => {
  const places = [];
  for (let p = 0; p < guide.length; p += 0.5) places.push(guide.at(p));
  const xs = CORNERS.map((c) => c.x), zs = CORNERS.map((c) => c.z);
  for (let x = Math.min(...xs) - 150; x < Math.max(...xs) + 150; x += 23) {
    for (let z = Math.min(...zs) - 150; z < Math.max(...zs) + 150; z += 23) {
      const { progress, aside } = guide.beside(x, z);
      const at = guide.at(progress);
      const nearest = Math.min(
        ...places.map((p) => Math.hypot(p.x - x, p.z - z)),
      );
      assertAlmostEquals(Math.hypot(at.x - x, at.z - z), nearest, 0.1);
      // And which side of it that is.
      const right = rightOf(at.heading);
      const across = (x - at.x) * right.x + (z - at.z) * right.z;
      assertAlmostEquals(aside, across, 1e-6);
    }
  }
});

Deno.test("the guide line is as high as its corners, in their bends", () => {
  const heights = [];
  for (let p = 0; p < guide.length; p += 0.5) heights.push(guide.at(p).y);
  const ys = CORNERS.map((c) => c.y!);
  assertAlmostEquals(Math.max(...heights), Math.max(...ys), 0.1);
  assertAlmostEquals(Math.min(...heights), Math.min(...ys), 0.1);
});

Deno.test("the guide line counts down to each bend", () => {
  for (let p = 0; p < guide.length; p += 1) {
    const room = guide.toBend(p);
    const turned = (q: number) =>
      Math.abs(guide.at(q + 0.01).heading - guide.at(q).heading) > 1e-9;
    if (room === 0) assert(turned(p));
    else if (room > 0.1) {
      assert(!turned(p) && !turned(p + room - 0.05) && turned(p + room + 0.05));
    }
  }
});

Deno.test("bends need to fit between their corners", () => {
  assertThrows(() =>
    createGuide(CORNERS.map((corner) => ({ ...corner, radius: 200 })))
  );
});

Deno.test("a guide line can climb between heights anywhere on the lap", () => {
  const heights = [{ at: 20, y: 3 }, { at: 60, y: 9 }, { at: 90, y: 1 }];
  const hilly = createGuide(CORNERS, heights);
  for (const { at, y } of heights) {
    assertAlmostEquals(hilly.heightAt(at).y, y);
    assertAlmostEquals(hilly.heightAt(at + hilly.length).y, y);
  }
  assertAlmostEquals(
    hilly.heightAt(0).y,
    hilly.heightAt(hilly.length - 1e-6).y,
    1e-3,
  );
});
