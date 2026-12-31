/**
 * Saves which version this is, going by git, for the server to show on the page.
 * It's the number of commits and the last one, like "v125 · a904851", and says if
 * anything has changed since. Without git, it's empty.
 * Options: --watch (to keep it up to date)
 */
const FILE = "client/dist/version.txt";
const WATCH_MS = 2000;

async function git(...args: string[]) {
  const { success, stdout } = await new Deno.Command("git", {
    args: ["--no-optional-locks", ...args],
    stderr: "null",
  }).output();
  if (!success) throw new Error(`git ${args[0]} failed`);
  return new TextDecoder().decode(stdout).trim();
}

async function readVersion() {
  try {
    const [count, commit, changes] = await Promise.all([
      git("rev-list", "--count", "HEAD"),
      git("rev-parse", "--short", "HEAD"),
      git("status", "--porcelain"),
    ]);
    return `v${count} · ${commit}${changes ? " + changes" : ""}`;
  } catch {
    return "";
  }
}

let saved: string | null = null;
do {
  const version = await readVersion();
  if (version !== saved) {
    await Deno.mkdir("client/dist", { recursive: true });
    await Deno.writeTextFile(FILE, version);
    saved = version;
  }
  if (!Deno.args.includes("--watch")) break;
  await new Promise((done) => setTimeout(done, WATCH_MS));
} while (true);
