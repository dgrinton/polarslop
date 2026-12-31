import { assertAlmostEquals, assertEquals } from "@std/assert";
import { readPad } from "./gamepad.ts";

function pad(mapping: GamepadMappingType, axes: number[], held: number[] = []) {
  const buttons = Array.from({ length: 17 }, (_, i) => {
    const pressed = held.includes(i);
    return { pressed, value: Number(pressed) };
  });
  return readPad({ mapping, axes, buttons });
}
const REST = {
  right: 0,
  up: 0,
  throttle: 0,
  handbrake: false,
  fire: false,
  accept: false,
  back: false,
  menu: false,
};

Deno.test("a controller at rest does nothing, even if its sticks drift", () => {
  const state = pad("standard", [0.1, -0.12, 0, 0])!;
  assertEquals(Math.abs(state.right) + Math.abs(state.up), 0);
  assertEquals(state.throttle, 0);
  assertEquals(pad("", [0, 0, -1, 0, 0, -1, 0, 0]), { ...REST, up: -0 });
  // Before the triggers are first touched.
  assertEquals(pad("", [0, 0, 0, 0, 0, 0, 0, 0])!.throttle, 0);
});

Deno.test("sticks give partial steering, up to full lock", () => {
  const half = pad("standard", [0.575, 0, 0, 0])!;
  assertAlmostEquals(half.right, 0.5);
  assertEquals(pad("standard", [-1, -1, 0, 0])!.right, -1);
  assertEquals(pad("standard", [-1, -1, 0, 0])!.up, 1);
});

Deno.test("triggers, buttons and the D-pad work in both layouts", () => {
  const standard = pad("standard", [0, 0, 0, 0], [7, 0, 5, 14])!;
  const linux = pad("", [0, 0, -1, 0, 0, 1, -1, 0], [0, 5])!;
  for (const state of [standard, linux]) {
    assertEquals([state.right, state.throttle], [-1, 1]);
    assertEquals([state.handbrake, state.fire], [true, true]);
  }
  assertEquals(pad("standard", [0, 0, 0, 0], [6])!.throttle, -1);
});

Deno.test("the menu button is in a different place in each layout", () => {
  for (
    const [mapping, axes, menu] of [
      ["standard", 4, 9],
      ["", 8, 7],
    ] as const
  ) {
    const at = (button: number) => pad(mapping, Array(axes).fill(0), [button])!;
    assertEquals([at(menu).menu, at(0).accept, at(1).back], [true, true, true]);
    assertEquals([at(0).menu, at(menu).accept, at(menu).back], [
      false,
      false,
      false,
    ]);
  }
});

Deno.test("things that aren't controllers are ignored", () => {
  assertEquals(pad("", [0.5, 0.5]), null);
});
