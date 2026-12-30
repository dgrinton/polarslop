/** Decides what should be heard, and from where. */
import { hasFallen, isAirborne, isFlipped, TOP_SPEED } from "../shared/sim.ts";
import { isFlaming } from "../shared/weapons.ts";
import { COUNT_TICKS, type Effect, isAlive } from "../shared/world.ts";
import { heardFrom } from "./camera.ts";
import { Gearbox } from "./engine.ts";
import type { Prediction } from "./prediction.ts";
import { type EngineVoice, type Place, Synth, type Voice } from "./synth.ts";

const ENGINE_VOLUME = 0.36;
/** Our own engine stands out. */
const OWN_ENGINE = 2.1;
const MISSILE_VOLUME = 0.6;
const FLAME_VOLUME = 0.6;
const BOOST_VOLUME = 0.4;
let ctx: AudioContext | null = null;
let synth: Synth | null = null;

// Browsers allow no sound until a click or a key press. Some keys, such as
// arrows, may not count, so keep trying.
function unlock() {
  if (ctx?.state === "running") return;
  ctx ??= new AudioContext();
  if (!synth) {
    synth = new Synth(ctx);
    synth.setVolume(loudness());
  }
  ctx.resume();
}
addEventListener("pointerdown", unlock);
// Putting a finger down doesn't count, but lifting it does.
addEventListener("pointerup", unlock);
addEventListener("keydown", unlock);

// Nothing gets updated in a hidden tab, so don't let the engines drone on.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) ctx?.suspend();
  else ctx?.resume();
});

const VOLUME_KEY = "polarslop.volume";
const volumeEl = document.getElementById("volume") as HTMLInputElement;
try {
  volumeEl.value = localStorage.getItem(VOLUME_KEY) ?? volumeEl.value;
} catch {
  // Browsers can refuse to store anything. Never mind.
}

/** Ears hear small changes better when it's quiet, so it isn't linear. */
function loudness() {
  return (volumeEl.valueAsNumber / 100) ** 2;
}

volumeEl.addEventListener("input", () => {
  unlock();
  synth?.setVolume(loudness());
  try {
    localStorage.setItem(VOLUME_KEY, volumeEl.value);
  } catch {
    // Never mind.
  }
});
// Don't also fire.
volumeEl.addEventListener("pointerdown", (e) => {
  e.stopPropagation();
  unlock();
});
// Or else the driving keys would do nothing, as if typing.
volumeEl.addEventListener("pointerup", () => volumeEl.blur());
volumeEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === "Escape") volumeEl.blur();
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
/** What we know of each car's sound. */
interface Machine {
  gearbox: Gearbox;
  voice: EngineVoice;
}
const machines = new Map<number, Machine>();
let last = 0;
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
  const now = performance.now() / 1000;
  const dt = Math.min(0.1, now - last);
  last = now;
  const playing = ctx?.state === "running" ? synth : null;
  helpEl.hidden = !!playing;
  synth?.prepare();

  const active = new Set<string>();
  if (game) {
    playOneShots(game, effects, joined ? null : playing);
    if (playing) {
      playVoices(game, playing, active, alpha);
      playEngines(game, playing, alpha, dt);
    }
  }
  for (const [id, { voice }] of machines) {
    if (playing && game?.racers.some((r) => r.id === id && isAlive(r))) {
      continue;
    }
    voice.stop();
    machines.delete(id);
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

function playEngines(
  game: Prediction,
  synth: Synth,
  alpha: number,
  dt: number,
) {
  for (const r of game.racers) {
    if (!isAlive(r)) continue;
    const { id, car, input } = r;
    let machine = machines.get(id);
    if (!machine) {
      // Slightly different engines are easier to tell apart.
      const voice = synth.engine(id, 0.95 + (id * 3 % 8) * 0.014);
      machine = { gearbox: new Gearbox(), voice };
      machines.set(id, machine);
    }
    const { gearbox, voice } = machine;
    const ahead = car.vx * Math.sin(car.heading) +
      car.vz * Math.cos(car.heading);
    gearbox.update({
      speed: ahead / TOP_SPEED,
      throttle: input.throttle,
      isFree: game.world.locked > 0 || isAirborne(car) || isFlipped(car) ||
        hasFallen(car),
    }, dt);

    const { pan, volume } = heardFrom(game.pose(id, alpha));
    const isOwn = id === game.id;
    const place = {
      pan,
      volume: volume * ENGINE_VOLUME * (isOwn ? OWN_ENGINE : 1),
    };
    voice.update(place, gearbox.revs, gearbox.load);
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
  ) => {
    active.add(key);
    if (!voices.has(key)) voices.set(key, create());
    voices.get(key)!.update({ pan, volume: volume * loudness });
  };

  for (const r of game.racers) {
    if (!isAlive(r)) continue;
    const place = heardFrom(game.pose(r.id, alpha));
    if (isFlaming(game.world, r)) {
      sustain(`flame${r.id}`, () => synth.flame(), place, FLAME_VOLUME);
    }
    if (r.boost > 0) {
      sustain(`boost${r.id}`, () => synth.boost(), place, BOOST_VOLUME);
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
