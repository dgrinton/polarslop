/** Lets game controllers use the start screen, the lobby and the menu. */
import { type PadState, readPads } from "./gamepad.ts";

type Way = "up" | "down" | "left" | "right";
/** Where something is on the screen. */
export type Box = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

/** How far a stick has to be pushed. */
const PUSHED = 0.5;
/** Holding a direction repeats it, after a moment. In seconds. */
const REPEAT_AFTER = 0.4;
const REPEAT_EVERY = 0.09;
/**
 * How much it counts against something that it's off to one side. Little for up
 * and down, so as not to skip rows, but a lot for left and right.
 */
const ASIDE = { vertical: 0.3, horizontal: 5 };

/** Which of these is next in some direction, or -1 if there's nothing there. */
export function nextOver(from: Box, others: Box[], way: Way) {
  const isVertical = way === "up" || way === "down";
  /** From one side to the other, along the way we're going, and across it. */
  const along = (b: Box): [number, number] =>
    way === "down"
      ? [b.top, b.bottom]
      : way === "up"
      ? [-b.bottom, -b.top]
      : way === "right"
      ? [b.left, b.right]
      : [-b.right, -b.left];
  const across = (b: Box): [number, number] =>
    isVertical ? [b.left, b.right] : [b.top, b.bottom];
  const gap = (a: [number, number], b: [number, number]) =>
    Math.max(0, b[0] - a[1], a[0] - b[1]);
  const middle = ([a, b]: [number, number]) => (a + b) / 2;
  let best = -1, least = Infinity;
  others.forEach((other, i) => {
    // Its middle has to be beyond our edge.
    if (middle(along(other)) <= along(from)[1]) return;
    const distance = gap(along(from), along(other)) +
      gap(across(from), across(other)) *
        (isVertical ? ASIDE.vertical : ASIDE.horizontal) +
      // Out of several in a row, the closest.
      Math.abs(middle(across(from)) - middle(across(other))) * 0.01;
    if (distance < least) [best, least] = [i, distance];
  });
  return best;
}

export function wayOf({ right, up }: Pick<PadState, "right" | "up">) {
  if (Math.max(Math.abs(right), Math.abs(up)) < PUSHED) return null;
  if (Math.abs(up) >= Math.abs(right)) return up > 0 ? "up" : "down";
  return right > 0 ? "right" : "left";
}

/** Turns a direction that's held down into single steps. */
export class Stepper {
  #way: Way | null = null;
  #wait = 0;

  step(way: Way | null, dt: number): Way | null {
    if (way !== this.#way) {
      this.#way = way;
      this.#wait = REPEAT_AFTER;
      return way;
    }
    this.#wait -= dt;
    if (!way || this.#wait > 0) return null;
    this.#wait = REPEAT_EVERY;
    return way;
  }
}

const el = (id: string) => document.getElementById(id)!;
const isShown = (e: HTMLElement) => e.getClientRects().length > 0;

/** Everything to choose from in the menu that's open, if there is one. */
function choices() {
  const menu = [el("start"), el("lobby")].find(isShown);
  if (!menu) return [];
  return [...menu.querySelectorAll<HTMLElement>("button, input")]
    .filter((e) => isShown(e) && !(e as HTMLButtonElement).disabled);
}

/** While it is, controllers don't drive. The scores after a round don't count. */
export const isMenuOpen = () => choices().length > 0;

/** Press the first of these buttons that's there. */
function press(...ids: string[]) {
  ids.map(el).find(isShown)?.click();
}

const stepper = new Stepper();
/** What was held down the last time. */
let held = { accept: false, back: false, menu: false };
/** The latest choice, and where it was, in case it's replaced. */
let latest: HTMLElement | null = null;
let place: Box | null = null;

function choose(e: HTMLElement) {
  e.focus();
  latest = e;
  place = e.getBoundingClientRect();
}

/** What's chosen now. If that has gone, choose whatever is closest to it. */
function chosen(all: HTMLElement[]) {
  const active = all.find((e) => e === document.activeElement);
  if (active) return active;
  if (latest && all.includes(latest)) return latest;
  const away = (e: HTMLElement) => {
    const { left, top } = e.getBoundingClientRect();
    return Math.hypot(left - place!.left, top - place!.top);
  };
  if (place) return all.reduce((a, b) => away(b) < away(a) ? b : a);
  // Most likely what they're after.
  return all.find((e) => ["start-game", "close-lobby"].includes(e.id)) ??
    all[0];
}

function move(from: HTMLElement, all: HTMLElement[], way: Way) {
  const isNumber = from instanceof HTMLInputElement && from.type === "number";
  if (isNumber && (way === "left" || way === "right")) {
    if (way === "right") from.stepUp();
    else from.stepDown();
    from.dispatchEvent(new Event("change", { bubbles: true }));
    return;
  }
  const others = all.filter((e) => e !== from);
  const boxes = others.map((e) => e.getBoundingClientRect());
  choose(others[nextOver(from.getBoundingClientRect(), boxes, way)] ?? from);
}

function accept(e: HTMLElement) {
  if (e instanceof HTMLButtonElement) e.click();
  else if (e instanceof HTMLInputElement) {
    if (e.type === "checkbox") e.click();
    // There's no typing with a controller, so go on without.
    else e.form?.requestSubmit();
  }
}

// Only show what's chosen to those who need it.
const setInUse = (on: boolean) => document.body.classList.toggle("pad", on);
addEventListener("pointerdown", () => setInUse(false));

/** Call every frame, before driving. */
export function updateMenuPad(dt: number) {
  const pads = readPads();
  const now = {
    accept: pads.some((p) => p.accept),
    back: pads.some((p) => p.back),
    menu: pads.some((p) => p.menu),
  };
  const pressed = {
    accept: now.accept && !held.accept,
    back: now.back && !held.back,
    menu: now.menu && !held.menu,
  };
  held = now;
  const ways = pads.map(wayOf);
  const way = stepper.step(ways.find((w) => w) ?? null, dt);

  const all = choices();
  if (all.length === 0) {
    latest = place = null;
    if (pressed.menu) press("open-lobby");
    if (pressed.back) press("leave-demo");
    return;
  }
  if (way || Object.values(pressed).includes(true)) setInUse(true);
  if (!document.body.classList.contains("pad")) return;
  if (pressed.back) return press("close-weapons", "close-lobby");
  if (pressed.menu) {
    if (isShown(el("start"))) {
      (el("start") as HTMLFormElement).requestSubmit();
    } else press("start-game", "close-lobby");
    return;
  }
  const from = chosen(all);
  choose(from);
  if (pressed.accept) accept(from);
  else if (way) move(from, all, way);
}
