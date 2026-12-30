/** The start screen. */
import { fillScreen } from "./touch.ts";
import {
  cleanRoom,
  MAX_NAME_LENGTH,
  MAX_ROOM_LENGTH,
} from "../shared/protocol.ts";

const screenEl = document.getElementById("start") as HTMLFormElement;
const nameEl = document.getElementById("name") as HTMLInputElement;
const roomEl = document.getElementById("room") as HTMLInputElement;
const backEl = document.getElementById("back") as HTMLAnchorElement;
/** Shared with the other games in the slop bucket, which are on the same site. */
const NAME_KEY = "bucket.name";
const OLD_NAME_KEY = "polarslop.name";

/** Browsers can refuse to store anything, which only costs some typing. */
function remembered() {
  try {
    return localStorage.getItem(NAME_KEY) ??
      localStorage.getItem(OLD_NAME_KEY) ?? "";
  } catch {
    return "";
  }
}

function remember(name: string) {
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // Never mind.
  }
}

export interface Choices {
  name: string;
  /** Empty for a new one. */
  room: string;
}

/** Put the room in the address, for sharing it and for reloading the page. */
export function showRoom(room: string) {
  const url = new URL(location.href);
  if (room) url.searchParams.set("room", room);
  else url.searchParams.delete("room");
  history.replaceState(null, "", url);
  backEl.search = url.searchParams.has("room")
    ? `?room=${encodeURIComponent(room)}`
    : "";
}

function hide() {
  (document.activeElement as HTMLElement | null)?.blur();
  screenEl.hidden = true;
  document.body.classList.remove("starting");
}

/** What ?demo= is for watching one bot alone. Otherwise it's a whole game. */
const SOLO = "solo";

/** Like the room, the demo is in the address. Null for none. */
function setDemo(demo: string | null) {
  const url = new URL(location.href);
  if (demo !== null) url.searchParams.set("demo", demo);
  else url.searchParams.delete("demo");
  history.replaceState(null, "", url);
}

/** Back to the start screen. */
export function leaveDemo() {
  setDemo(null);
  location.reload();
}

/**
 * Ask for a name and a room, then hide the start screen and carry on. Or watch
 * the demo instead.
 */
export function start(
  onPlay: (choices: Choices) => void,
  onWatch: (isSolo: boolean) => void,
) {
  const watch = (demo: string) => {
    fillScreen();
    setDemo(demo);
    hide();
    onWatch(demo === SOLO);
  };
  for (const [id, demo] of [["watch", ""], ["watch-solo", SOLO]]) {
    document.getElementById(id)!.addEventListener("click", () => watch(demo));
  }
  nameEl.maxLength = MAX_NAME_LENGTH;
  nameEl.value = remembered();
  nameEl.select();
  roomEl.maxLength = MAX_ROOM_LENGTH;
  roomEl.value = cleanRoom(
    new URLSearchParams(location.search).get("room") ?? "",
  );
  showRoom(roomEl.value);
  roomEl.addEventListener("change", () => {
    roomEl.value = cleanRoom(roomEl.value);
    showRoom(roomEl.value);
  });
  // On its own, it's not in the bucket.
  backEl.hidden = location.pathname === "/";
  screenEl.addEventListener("submit", (e) => {
    e.preventDefault();
    if (screenEl.hidden) return;
    const name = nameEl.value.trim();
    remember(name);
    hide();
    fillScreen();
    onPlay({ name, room: roomEl.value });
  });
  const demo = new URLSearchParams(location.search).get("demo");
  if (demo !== null) watch(demo);
}
