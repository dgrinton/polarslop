import { assertEquals } from "@std/assert";
import { Devices } from "./devices.ts";

const ME = 0, ANN = 3, BOB = 5;
const KEYBOARD = { keyboard: true, pads: [] as number[] };
const NOTHING = { keyboard: false, pads: [] as number[] };
const pad = (...pads: number[]) => ({ keyboard: false, pads });

function devices(guests: number[], pads: number[]) {
  const all = new Devices();
  all.update(ME, guests, pads);
  return all;
}

Deno.test("on your own, you can play with everything", () => {
  assertEquals(devices([], [0, 2]).handsOf(ME), {
    keyboard: true,
    pads: [0, 2],
  });
});

Deno.test("the only controller goes to the guest", () => {
  const all = devices([ANN], [0]);
  assertEquals(all.handsOf(ANN), pad(0));
  assertEquals(all.handsOf(ME), KEYBOARD);
});

Deno.test("with enough controllers, everyone has one", () => {
  const all = devices([ANN], [0, 1, 2]);
  all.update(ME, [ANN, BOB], [0, 1, 2]);
  assertEquals(all.handsOf(ANN), pad(1));
  assertEquals(all.handsOf(BOB), pad(2));
  assertEquals(all.handsOf(ME), { keyboard: true, pads: [0] });
});

Deno.test("a guest waits for a controller, and then keeps it", () => {
  const all = devices([ANN], []);
  assertEquals(all.handsOf(ANN), NOTHING);
  all.update(ME, [ANN], [1]);
  assertEquals(all.handsOf(ANN), pad(1));
  // Its battery runs out, and somebody else's turns up.
  all.update(ME, [ANN], [0]);
  assertEquals(all.handsOf(ANN), pad(1));
  assertEquals(all.handsOf(ME), { keyboard: true, pads: [0] });
});

Deno.test("changing to a device in use swaps", () => {
  const all = devices([ANN, BOB], [0, 1]);
  all.next(ANN);
  assertEquals(all.handsOf(ANN), pad(1));
  assertEquals(all.handsOf(BOB), pad(0));
  all.next(ANN);
  assertEquals(all.handsOf(ANN), KEYBOARD);
  assertEquals(all.handsOf(ME), pad(1));
  assertEquals(all.mouseUser, ANN);
});

Deno.test("we can swap our keyboard for a guest's controller", () => {
  const all = devices([ANN], [0]);
  all.next(ME);
  assertEquals(all.handsOf(ME), pad(0));
  assertEquals(all.handsOf(ANN), KEYBOARD);
  // And have it all back once they've gone.
  all.update(ME, [], [0]);
  assertEquals(all.handsOf(ME), { keyboard: true, pads: [0] });
});

Deno.test("we can swap with a guest while another has the keyboard", () => {
  const all = devices([ANN, BOB], [0, 1, 2]);
  while (!all.handsOf(ANN).keyboard) all.next(ANN);
  for (let i = 0; i < 4; i++) {
    all.next(ME);
    const hands = [ME, ANN, BOB].map((id) => all.handsOf(id));
    assertEquals(hands.filter((h) => h.keyboard).length, 1);
  }
});

Deno.test("we can swap before the browser has seen any controller", () => {
  const all = devices([ANN], []);
  all.next(ME);
  assertEquals(all.handsOf(ME), pad(0));
  assertEquals(all.handsOf(ANN), KEYBOARD);
  // It's ours once it turns up, and not the guest's.
  all.update(ME, [ANN], [0]);
  assertEquals(all.handsOf(ME), pad(0));
  all.next(ME);
  assertEquals(all.handsOf(ME), KEYBOARD);
  assertEquals(all.handsOf(ANN), pad(0));
});

Deno.test("nobody ever shares a device", () => {
  const all = devices([ANN, BOB], [0, 1]);
  for (const id of [ANN, ME, BOB, BOB, ME, ANN, ANN, ME, BOB]) {
    all.next(id);
    const hands = [ME, ANN, BOB].map((who) => all.handsOf(who));
    const pads = hands.flatMap((h) => h.pads);
    assertEquals(new Set(pads).size, pads.length);
    assertEquals(hands.filter((h) => h.keyboard).length <= 1, true);
  }
});
