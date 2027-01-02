import { assert, assertEquals } from "@std/assert";
import { keepLaps } from "./lap_file.ts";
import { BestLaps } from "./laps.ts";

/** With a file that isn't there yet, in a folder that isn't either. */
async function withFile(test: (path: string, folder: string) => Promise<void>) {
  const top = await Deno.makeTempDir();
  try {
    await test(`${top}/data/laps.json`, `${top}/data`);
  } finally {
    await Deno.remove(top, { recursive: true });
  }
}

const filesIn = (folder: string) =>
  [...Deno.readDirSync(folder)].map((f) => f.name).sort();

Deno.test("best laps are still there after a restart", () =>
  withFile(async (path, folder) => {
    const before = new BestLaps();
    const saved = await keepLaps(before, path);
    // Several rooms at once, while the first is still being saved.
    before.add("wharf", false, "Dan", 300);
    before.add("speedway", true, "Eve", 200);
    await Promise.resolve();
    before.add("wharf", false, "Eve", 250);
    await saved();
    assertEquals(filesIn(folder), ["laps.json"]);

    const after = new BestLaps();
    await keepLaps(after, path);
    assertEquals(after.text, before.text);
    assertEquals(after.of("wharf", false).map((l) => l.name), ["Eve", "Dan"]);
  }));

Deno.test("a crash while saving leaves the old times", () =>
  withFile(async (path) => {
    const best = new BestLaps();
    const saved = await keepLaps(best, path);
    best.add("wharf", false, "Dan", 300);
    await saved();
    await Deno.writeTextFile(`${path}.new`, '{"wharf": [{"na');
    const after = new BestLaps();
    await keepLaps(after, path);
    assertEquals(after.text, best.text);
  }));

Deno.test("a damaged file is put aside, and a new one started", () =>
  withFile(async (path, folder) => {
    await Deno.mkdir(folder);
    await Deno.writeTextFile(path, "{damaged");
    const best = new BestLaps();
    const saved = await keepLaps(best, path);
    best.add("wharf", false, "Dan", 300);
    await saved();
    const [file, aside] = filesIn(folder);
    assertEquals(await Deno.readTextFile(`${folder}/${file}`), best.text);
    assert(aside.startsWith("laps.json.bad-"));
    assertEquals(await Deno.readTextFile(`${folder}/${aside}`), "{damaged");
  }));

Deno.test({
  name: "without leave to write, times last until a restart",
  permissions: { read: false, write: false },
  async fn() {
    const best = new BestLaps();
    const saved = await keepLaps(best, "data/laps.json");
    best.add("wharf", false, "Dan", 300);
    await saved();
    assertEquals(best.of("wharf", false).length, 1);
  },
});
