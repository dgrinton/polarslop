import { assert, assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import type { Effect } from "../shared/world.ts";
import { Inbox, MAX_EFFECTS } from "./inbox.ts";

function setUp() {
  const game = new Game();
  game.join();
  /** One tick later, with these effects. */
  const next = (...ids: number[]) => {
    game.tick();
    const [[, snapshot]] = game.snapshots();
    const effects = ids.map((id) => ({ id, x: 0, z: 0 }) as Effect);
    return structuredClone({ ...snapshot, effects });
  };
  return { inbox: new Inbox(), next };
}
const idsOf = (effects: Effect[] = []) => effects.map(({ id }) => id);

Deno.test("only the newest snapshot counts, but no effect gets lost", () => {
  const { inbox, next } = setUp();
  const all = [next(1, 2), next(), next(3)];
  for (const snapshot of all) inbox.add(snapshot);
  const taken = inbox.take();
  assertEquals(taken?.world, all[2].world);
  assertEquals(idsOf(taken?.effects), [1, 2, 3]);
});

Deno.test("each snapshot is handed out once", () => {
  const { inbox, next } = setUp();
  assertEquals(inbox.take(), null);
  inbox.add(next(1));
  assert(inbox.take());
  assertEquals(inbox.take(), null);
  inbox.add(next(2));
  assertEquals(idsOf(inbox.take()?.effects), [2]);
  inbox.add(next(3));
  inbox.clear();
  assertEquals(inbox.take(), null);
});

Deno.test("effects don't pile up without end", () => {
  const { inbox, next } = setUp();
  for (let id = 0; id < MAX_EFFECTS + 5; id++) inbox.add(next(id));
  const ids = idsOf(inbox.take()?.effects);
  assertEquals(ids.length, MAX_EFFECTS);
  assertEquals(ids.at(-1), MAX_EFFECTS + 4);
});

Deno.test("effects from another track are left behind", () => {
  const { inbox, next } = setUp();
  inbox.add(next(1));
  const { world, ...rest } = next(2);
  inbox.add({ ...rest, world: { ...world, track: "mountain" } });
  assertEquals(idsOf(inbox.take()?.effects), [2]);
});
