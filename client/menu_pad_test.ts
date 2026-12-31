import { assertEquals } from "@std/assert";
import { type Box, nextOver, Stepper, wayOf } from "./menu_pad.ts";

const box = (left: number, top: number, width: number, height = 40): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

Deno.test("moving through a menu goes row by row, without skipping any", () => {
  // Like the lobby: a wide button, a row of teams, numbers, and two buttons.
  const boxes = [
    box(0, 0, 330),
    box(145, 60, 65),
    box(215, 60, 35),
    box(255, 60, 35),
    box(260, 120, 70),
    box(310, 180, 14, 14),
    box(0, 240, 160),
    box(170, 240, 160),
  ];
  const go = (from: number, way: "up" | "down" | "left" | "right") => {
    const others = boxes.filter((_, i) => i !== from);
    const next = others[nextOver(boxes[from], others, way)];
    return next ? boxes.indexOf(next) : null;
  };
  assertEquals([go(1, "right"), go(2, "right"), go(3, "left")], [2, 3, 2]);
  assertEquals([go(2, "down"), go(4, "down"), go(5, "down")], [4, 5, 7]);
  assertEquals([go(7, "left"), go(6, "right")], [6, 7]);
  assertEquals([go(6, "up"), go(5, "up"), go(4, "up")], [5, 4, 3]);
  assertEquals([go(0, "up"), go(6, "down"), go(6, "left")], [null, null, null]);
});

Deno.test("holding a direction repeats it, but not at once", () => {
  const stepper = new Stepper();
  const count = (way: "up" | null, ticks: number) => {
    let steps = 0;
    for (let i = 0; i < ticks; i++) if (stepper.step(way, 1 / 60)) steps++;
    return steps;
  };
  assertEquals(count("up", 15), 1);
  assertEquals(count("up", 60) > 5, true);
  assertEquals(count(null, 5), 0);
  assertEquals(count("up", 1), 1);
});

Deno.test("sticks have to be pushed well over, and only go one way", () => {
  assertEquals(wayOf({ right: 0.3, up: -0.3 }), null);
  assertEquals(wayOf({ right: 0.6, up: -0.9 }), "down");
  assertEquals(wayOf({ right: -0.9, up: 0.6 }), "left");
});
