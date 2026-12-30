import { assert, assertEquals } from "@std/assert";
import { MAX_HEALTH } from "../shared/world.ts";
import { bendAt, lostAt } from "./car_model.ts";
import { PANELS } from "./car_parts.ts";

Deno.test("cars lose their panels bit by bit, and all of them in the end", () => {
  for (let id = 0; id < 8; id++) {
    assertEquals(lostAt(MAX_HEALTH, id), []);
    assertEquals(lostAt(0, id).length, PANELS.length);
    let before: string[] = [];
    for (let health = MAX_HEALTH; health >= 0; health--) {
      const lost = lostAt(health, id);
      assert(before.every((p) => lost.some((l) => l === p)));
      assert(lost.length - before.length <= 3, `${health} on car ${id}`);
      before = lost;
    }
  }
});

Deno.test("wheels get bent one by one, and more with more damage", () => {
  const wheels = [0, 1, 2, 3];
  const firsts = new Set<number>();
  for (let id = 0; id < 8; id++) {
    let before = wheels.map((w) => bendAt(MAX_HEALTH, id, w));
    assertEquals(before, [0, 0, 0, 0]);
    for (let health = MAX_HEALTH; health >= 0; health--) {
      const bends = wheels.map((w) => bendAt(health, id, w));
      assert(bends.every((bend, w) => bend >= before[w] && bend <= 1));
      const newly = wheels.filter((w) => bends[w] > 0 && before[w] === 0);
      assert(newly.length <= 1, `${health} on car ${id}`);
      if (newly.length && before.every((b) => b === 0)) firsts.add(newly[0]);
      before = bends;
    }
    assertEquals(before, [1, 1, 1, 1]);
  }
  assertEquals(firsts.size, 4, "not the same wheel first on every car");
});
