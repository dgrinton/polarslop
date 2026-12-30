/** The start screen. */
import { MAX_NAME_LENGTH, MAX_ROOM_LENGTH } from "../shared/protocol.ts";

const screenEl = document.getElementById("start") as HTMLFormElement;
const nameEl = document.getElementById("name") as HTMLInputElement;
const roomEl = document.getElementById("room") as HTMLInputElement;
const NAME_KEY = "polarslop.name";

/** Browsers can refuse to store anything, which only costs some typing. */
function remembered() {
  try {
    return localStorage.getItem(NAME_KEY) ?? "";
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
  url.searchParams.set("room", room);
  history.replaceState(null, "", url);
}

/** Ask for a name and a room, then hide the start screen and carry on. */
export function start(onPlay: (choices: Choices) => void) {
  nameEl.maxLength = MAX_NAME_LENGTH;
  nameEl.value = remembered();
  nameEl.select();
  roomEl.maxLength = MAX_ROOM_LENGTH;
  roomEl.value = new URLSearchParams(location.search).get("room") ?? "";
  screenEl.addEventListener("submit", (e) => {
    e.preventDefault();
    if (screenEl.hidden) return;
    const name = nameEl.value.trim();
    remember(name);
    (document.activeElement as HTMLElement | null)?.blur();
    screenEl.hidden = true;
    document.body.classList.remove("starting");
    onPlay({ name, room: roomEl.value });
  });
}
