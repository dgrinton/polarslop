import { assert, assertAlmostEquals, assertEquals } from "@std/assert";
import { CLEARANCE, FIT_ASPECT, follow, frame } from "../shared/view.ts";
import { Glide } from "./framing.ts";

const lens = { across: 1, up: 0.5, down: 0.6 };

Deno.test("every point fits in view, with some touching the edge", () => {
  for (let i = 0; i < 200; i++) {
    const heading = Math.random() * 7;
    const pitch = 0.3 + Math.random() * 0.8;
    const points = Array.from({ length: 1 + i % 8 }, () => ({
      x: Math.random() * 40,
      y: Math.random() * 4,
      z: Math.random() * 80,
    }));
    const eye = frame(points, heading, pitch, lens, 10);
    let tightest = 0, nearest = Infinity, furthest = 0;
    for (const p of points) {
      const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z;
      const flat = dx * Math.sin(heading) + dz * Math.cos(heading);
      const across = dx * Math.cos(heading) - dz * Math.sin(heading);
      const depth = flat * Math.cos(pitch) - dy * Math.sin(pitch);
      const up = flat * Math.sin(pitch) + dy * Math.cos(pitch);
      nearest = Math.min(nearest, depth);
      furthest = Math.max(furthest, depth);
      tightest = Math.max(
        tightest,
        Math.abs(across) / depth / lens.across,
        up / depth / lens.up,
        -up / depth / lens.down,
      );
    }
    const middle = (nearest + furthest) / 2;
    assert(nearest >= CLEARANCE - 1e-6 && middle >= 10 - 1e-6);
    assert(tightest <= 1 + 1e-6);
    // Never further back than necessary.
    if (nearest > CLEARANCE + 1e-6 && middle > 10 + 1e-6) {
      assertAlmostEquals(tightest, 1, 1e-6);
    }
  }
});

Deno.test("a sudden change to the view is glided over", () => {
  const glide = new Glide(4);
  const dt = 1 / 60;
  const from = { x: 20, y: 0, z: -5 }, to = { x: 0, y: 3, z: 0 };
  const shown = () => ({
    x: to.x + glide.offset.x,
    y: to.y + glide.offset.y,
    z: to.z + glide.offset.z,
  });
  glide.jump(from, to);
  assertEquals(shown(), from);
  let last = shown(), lastStep = 0;
  for (let i = 0; i < 180; i++) {
    glide.update(dt);
    const now = shown();
    const step = last.x - now.x;
    assert(step >= 0 && now.x >= to.x, "straight there, and no further");
    assert(Math.abs(step - lastStep) < 0.1, "without a jolt");
    [last, lastStep] = [now, step];
  }
  assertAlmostEquals(last.x, to.x, 0.01);
  glide.jump(from, to);
  glide.cut();
  assertEquals(shown(), to);
});

Deno.test("wide screens are as close as 4:3, and narrow ones further back", () => {
  // Side by side, so that the width of the screen is what matters.
  const cars = [-15, 15].map((x) => ({ x, y: 0, z: 0 }));
  const at = (aspect: number) => follow(cars, cars[0], 0, aspect).at;
  const usual = at(FIT_ASPECT);
  for (const aspect of [16 / 9, 21 / 9, 32 / 9]) {
    assertEquals(at(aspect), usual);
  }
  assert(at(9 / 16).y > usual.y);
});
