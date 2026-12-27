import { assert, assertAlmostEquals } from "@std/assert";
import { CLEARANCE, frame } from "./framing.ts";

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
