/** Decides what should be heard, and from where. */
import { isAirborne, TOP_SPEED } from "../shared/sim.ts";
import { isFlaming } from "../shared/weapons.ts";
import {
  COUNT_TICKS,
  type Effect,
  isAlive,
  type Racer,
} from "../shared/world.ts";
import { heardFrom } from "./camera.ts";
import type { Prediction } from "./prediction.ts";
import { type Place, Synth, type Voice } from "./synth.ts";

const ENGINE_VOLUME = 0.07;
/** Our own engine stands out. */
const OWN_ENGINE = 1.8;
const MISSILE_VOLUME = 0.6;
const FLAME_VOLUME = 0.6;
const BOOST_VOLUME = 0.4;
/** The speed each gear is good for, as a fraction of the top speed. */
const GEARS = [0.25, 0.5, 0.75, 1.1];

let ctx: AudioContext | null = null;
let synth: Synth | null = null;

// Browsers allow no sound until a click or a key press. Some keys, such as
// arrows, may not count, so keep trying.
function unlock() {
  if (ctx?.state === "running") return;
  ctx ??= new AudioContext();
  synth ??= new Synth(ctx);
  ctx.resume();
}
addEventListener("pointerdown", unlock);
addEventListener("keydown", unlock);

// Nothing gets updated in a hidden tab, so don't let the engines drone on.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) ctx?.suspend();
  else ctx?.resume();
});

const helpEl = document.getElementById("sound-help")!;

/** Things already heard, latest last. */
const heard = new Set<string>();
const REMEMBERED = 500;

/** Whether this is the first we see of something. */
function isNew(kind: string, id: number) {
  const key = kind + id;
  // Move it to the end, so that things still around aren't forgotten.
  const known = heard.delete(key);
  heard.add(key);
  if (heard.size > REMEMBERED) heard.delete(heard.keys().next().value!);
  return !known;
}

const voices = new Map<string, Voice>();
let game: Prediction | null = null;
let count = 0;
let blind = 0;

export function updateSound(
  current: Prediction | null,
  effects: Effect[],
  alpha: number,
) {
  // What's already there when we join makes no sound.
  const joined = current !== game && !!current?.racers.length;
  if (joined || !current) game = current;
  const playing = ctx?.state === "running" ? synth : null;
  helpEl.hidden = !!playing;

  const active = new Set<string>();
  if (game) {
    playOneShots(game, effects, joined ? null : playing);
    if (playing) playVoices(game, playing, active, alpha);
  }
  for (const [key, voice] of voices) {
    if (active.has(key)) continue;
    voice.stop();
    voices.delete(key);
  }
}

function playOneShots(
  { world, me }: Prediction,
  effects: Effect[],
  synth: Synth | null,
) {
  for (const e of effects) {
    if (!isNew(e.kind, e.id)) continue;
    const place = heardFrom(e);
    if (e.kind === "boom") synth?.explosion(place);
    else if (e.kind === "bullet") synth?.bullet(place);
    else synth?.shotgun(place);
  }
  for (const s of world.shells) {
    if (isNew("shell", s.id)) synth?.mortar(heardFrom(s));
  }
  for (const s of world.slicks) {
    if (isNew("slick", s.id)) synth?.oil(heardFrom({ ...s, y: 0 }));
  }
  for (const m of world.mines) {
    if (isNew("mine", m.id)) synth?.mine(heardFrom({ ...m, y: 0 }));
  }

  // It counts down, unless there's a new flash.
  const nowBlind = me?.blind ?? 0;
  if (nowBlind > blind + 30) synth?.flashbang();
  blind = nowBlind;

  // Snapshots can nudge the count back, so only a full 3 starts a new one.
  const nowCount = Math.ceil(world.locked / COUNT_TICKS);
  if (nowCount < count || (count === 0 && nowCount === 3)) {
    synth?.beep(nowCount === 0);
    count = nowCount;
  }
}

function playVoices(
  game: Prediction,
  synth: Synth,
  active: Set<string>,
  alpha: number,
) {
  const sustain = (
    key: string,
    create: () => Voice,
    { pan, volume }: Place,
    loudness: number,
    level?: number,
  ) => {
    active.add(key);
    if (!voices.has(key)) voices.set(key, create());
    voices.get(key)!.update({ pan, volume: volume * loudness }, level);
  };

  for (const r of game.racers) {
    if (!isAlive(r)) continue;
    const place = heardFrom(game.pose(r.id, alpha));
    const driving = game.world.locked === 0 && r.input.throttle !== 0;
    const loudness = ENGINE_VOLUME * (r.id === game.id ? OWN_ENGINE : 1) *
      (driving ? 1 : 0.6);
    // Slightly different engines are easier to tell apart.
    const detune = 0.92 + (r.id * 3 % 8) * 0.025;
    sustain(
      `engine${r.id}`,
      () => synth.engine(detune),
      place,
      loudness,
      engineSpeed(r, driving),
    );
    if (isFlaming(game.world, r)) {
      sustain(`flame${r.id}`, () => synth.flame(), place, FLAME_VOLUME);
    }
    if (r.boost > 0) {
      sustain(`boost${r.id}`, () => synth.flame(), place, BOOST_VOLUME);
    }
  }
  for (const m of game.inFlight(game.world.missiles, alpha)) {
    sustain(
      `missile${m.id}`,
      () => synth.missile(),
      heardFrom(m),
      MISSILE_VOLUME,
    );
  }
}

/** From 0 to 1, rising through each gear. */
function engineSpeed({ car }: Racer, driving: boolean) {
  // Wheels spin freely in the air.
  if (isAirborne(car)) return driving ? 1 : 0.3;
  const speed = Math.hypot(car.vx, car.vz) / TOP_SPEED;
  const gear = GEARS.findIndex((top) => speed < top);
  if (gear < 0) return 1;
  const from = gear === 0 ? 0 : 0.45;
  const slowest = gear === 0 ? 0 : GEARS[gear - 1];
  const within = (speed - slowest) / (GEARS[gear] - slowest);
  return from + (1 - from) * within;
}
