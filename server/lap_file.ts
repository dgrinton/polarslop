/** Keeps the best laps in a file, so that they're still there after a restart. */
import type { BestLaps } from "./laps.ts";

/**
 * Load what's in the file, and save every change from then on. If the file
 * can't be used, says why and plays on: the times then last until a restart.
 * The function it returns waits for what's still being saved.
 */
export async function keepLaps(
  best: BestLaps,
  path: string,
): Promise<() => Promise<void>> {
  const folder = path.replace(/[^/\\]*$/, "") || ".";
  const nothing = () => Promise.resolve();
  // Without asking, which would hold up the server.
  for (const name of ["read", "write"] as const) {
    const { state } = await Deno.permissions.query({ name, path: folder });
    if (state === "granted") continue;
    console.warn(`Lap times won't be saved: needs --allow-${name}=${folder}`);
    return nothing;
  }
  try {
    await Deno.mkdir(folder, { recursive: true });
    await load(best, path);
  } catch (e) {
    // Writing might destroy what we couldn't read.
    console.error(`Lap times won't be saved in ${path}:`, e);
    return nothing;
  }

  let isChanged = false;
  let saving: Promise<void> | null = null;
  /** One at a time. Each has all the laps, so a later one never has fewer. */
  async function save() {
    while (isChanged) {
      isChanged = false;
      try {
        await replace(path, best.text);
      } catch (e) {
        console.error(`Couldn't save the lap times in ${path}:`, e);
      }
    }
    saving = null;
  }
  best.onChange = () => {
    isChanged = true;
    saving ??= save();
  };
  return async () => {
    await saving;
  };
}

async function load(best: BestLaps, path: string) {
  let text;
  try {
    text = await Deno.readTextFile(path);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return;
    throw e;
  }
  try {
    best.load(text);
  } catch (e) {
    // Someone may still be able to repair it.
    const aside = `${path}.bad-${Date.now()}`;
    await Deno.rename(path, aside);
    console.error(`The lap times were damaged, and are now in ${aside}:`, e);
  }
}

/** All at once: after a crash halfway, the old file is still there. */
async function replace(path: string, text: string) {
  const next = `${path}.new`;
  await Deno.writeTextFile(next, text);
  using file = await Deno.open(next, { write: true });
  await file.sync();
  await Deno.rename(next, path);
}
