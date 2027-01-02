import { assertEquals } from "@std/assert";
import { arriveAt, onLeave } from "./leftovers.ts";

Deno.test("what's left on a track goes when leaving it, and not before", () => {
  let marks = 0;
  let smoke = 0;
  onLeave(() => marks = 0);
  onLeave(() => smoke = 0);
  arriveAt("wharf");
  marks = smoke = 3;
  arriveAt("wharf");
  assertEquals([marks, smoke], [3, 3]);
  arriveAt("mountain");
  assertEquals([marks, smoke], [0, 0]);
  marks = 1;
  arriveAt("wharf");
  assertEquals(marks, 0);
});
