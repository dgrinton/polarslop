/** The start screen. */
import { fillScreen } from "./touch.ts";
import {
  cleanRoom,
  MAX_NAME_LENGTH,
  MAX_ROOM_LENGTH,
  ownRoom,
} from "../shared/protocol.ts";

const screenEl = document.getElementById("start") as HTMLFormElement;
const nameEl = document.getElementById("name") as HTMLInputElement;
const roomEl = document.getElementById("room") as HTMLInputElement;
const privateEl = document.getElementById("private") as HTMLInputElement;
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
  /** Keep it off the list, if we open it. */
  isPrivate: boolean;
}

/** Put the room in the address, for sharing it and for reloading the page. */
export function showRoom(room: string, isPrivate: boolean) {
  const url = new URL(location.href);
  if (room) url.searchParams.set("room", room);
  else url.searchParams.delete("room");
  if (isPrivate) url.searchParams.set("private", "1");
  else url.searchParams.delete("private");
  history.replaceState(null, "", url);
  const back = new URLSearchParams();
  if (room) back.set("room", room);
  if (isPrivate) back.set("private", "1");
  backEl.search = back.toString();
}

/**
 * Whether they chose their name and room on the slop bucket's page (?play=1),
 * to go straight in. Only once: reloading shows the start screen.
 */
function takePlay() {
  const url = new URL(location.href);
  const isChosen = url.searchParams.get("play") === "1";
  url.searchParams.delete("play");
  history.replaceState(null, "", url);
  return isChosen;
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
  const query = new URLSearchParams(location.search);
  roomEl.value = cleanRoom(query.get("room") ?? "");
  privateEl.checked = query.get("private") === "1";
  // Until they name a room themselves, it follows their name. But a private one
  // is left for the server to make up, so that nobody can guess it.
  let isUsual = !roomEl.value ||
    (!privateEl.checked && roomEl.value === ownRoom(nameEl.value));
  const update = () => {
    if (isUsual) roomEl.value = privateEl.checked ? "" : ownRoom(nameEl.value);
    showRoom(roomEl.value, privateEl.checked);
  };
  update();
  nameEl.addEventListener("input", update);
  privateEl.addEventListener("change", update);
  roomEl.addEventListener("change", () => {
    roomEl.value = cleanRoom(roomEl.value);
    isUsual = !roomEl.value;
    update();
  });
  // On its own, it's not in the bucket.
  backEl.hidden = location.pathname === "/";
  const play = () => {
    const name = nameEl.value.trim();
    remember(name);
    hide();
    fillScreen();
    onPlay({ name, room: roomEl.value, isPrivate: privateEl.checked });
  };
  screenEl.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!screenEl.hidden) play();
  });
  const demo = new URLSearchParams(location.search).get("demo");
  if (demo !== null) watch(demo);
  else if (takePlay()) play();
}
