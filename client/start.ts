/** The start screen. */
import { MAX_NAME_LENGTH } from "../shared/protocol.ts";

const screenEl = document.getElementById("start") as HTMLFormElement;
const nameEl = document.getElementById("name") as HTMLInputElement;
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

/** Ask for a name, then hide the start screen and carry on. */
export function start(onPlay: (name: string) => void) {
  nameEl.maxLength = MAX_NAME_LENGTH;
  nameEl.value = remembered();
  nameEl.select();
  screenEl.addEventListener("submit", (e) => {
    e.preventDefault();
    if (screenEl.hidden) return;
    const name = nameEl.value.trim();
    remember(name);
    nameEl.blur();
    screenEl.hidden = true;
    document.body.classList.remove("starting");
    onPlay(name);
  });
}
