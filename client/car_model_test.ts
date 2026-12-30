import { assert, assertEquals } from "@std/assert";
import { MAX_HEALTH } from "../shared/world.ts";
import { lostAt } from "./car_model.ts";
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
