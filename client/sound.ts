/** Decides what should be heard, and from where. */
import { onRoad } from "../shared/track.ts";
import {
  DT,
  hasFallen,
  isAirborne,
  isFlipped,
  topSpeed,
} from "../shared/sim.ts";
import { isLaunched, planFlight } from "../shared/quadcopter.ts";
import { CHARGE_TICKS, isFlaming } from "../shared/weapons.ts";
import { COUNT_TICKS, type Effect, isAlive } from "../shared/world.ts";
import { heardFrom, heardInMenus } from "./camera.ts";
import { Gearbox } from "./engine.ts";
import { Music } from "./music.ts";
import type { Point } from "../shared/view.ts";
import type { Prediction } from "./prediction.ts";
import { Rubs, skidOf } from "./rubbing.ts";
import { type Scene, updateSoundtrack } from "./soundtrack.ts";
import { rushOf } from "./speed_lines.ts";
import { type EngineVoice, type Place, Synth, type Voice } from "./synth.ts";

const ENGINE_VOLUME = 0.36;
/** Our own engine stands out. */
const OWN_ENGINE = 2.1;
const MISSILE_VOLUME = 0.6;
const ROTOR_VOLUME = 0.7;
const FLAME_VOLUME = 0.6;
const BOOST_VOLUME = 0.4;
const CHARGE_VOLUME = 0.7;
const WIND_VOLUME = 0.6;
const CRASH_VOLUME = 0.8;
const GRIND_VOLUME = 0.7;
const SKID_VOLUME = 0.45;
const FUSE_VOLUME = 0.5;
const ROLL_VOLUME = 0.9;
/** Iron balls are at their loudest at this speed. */
const ROLL_FULL = 30;
/** Changes in a ball's speed: just heard, and loudest. */
const KNOCK_FROM = 1.5;
const KNOCK_FULL = 12;
const HELICOPTER_VOLUME = 0.8;
/** In metres per second. */
const SPEED_OF_SOUND = 340;
/** The real thing is hard to notice at the speed of a helicopter. */
const DOPPLER = 3;
const LONELY_VOLUME = 1.4;
/** How quickly the wind picks up and dies down. */
const WIND_SPEED = 3;
let ctx: AudioContext | null = null;
let synth: Synth | null = null;
let music: Music | null = null;

// Browsers allow no sound until a click or a key press. Some keys, such as
// arrows, may not count, so keep trying.
function unlock() {
  if (ctx?.state === "running") return;
  ctx ??= new AudioContext();
  if (!synth) {
    synth = new Synth(ctx);
    synth.setVolume(loudness());
    music = new Music(ctx, synth.music);
    music.setVolume(loudnessOf(musicEl));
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

/** Browsers can refuse to store anything. Never mind. */
function recall(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Never mind.
  }
}

/** A slider that remembers where it was. */
function setUpSlider(id: string, key: string, changed: () => void) {
  const slider = document.getElementById(id) as HTMLInputElement;
  slider.value = recall(key) ?? slider.value;
  slider.addEventListener("input", () => {
    unlock();
    changed();
    remember(key, slider.value);
  });
  // Don't also fire.
  slider.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    unlock();
  });
  // Or else the driving keys would do nothing, as if typing.
  slider.addEventListener("pointerup", () => slider.blur());
  slider.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === "Escape") slider.blur();
  });
  return slider;
}

/** Ears hear small changes better when it's quiet, so it isn't linear. */
const loudnessOf = (slider: HTMLInputElement) =>
  (slider.valueAsNumber / 100) ** 2;

/** Of everything, the music too. */
const volumeEl = setUpSlider(
  "volume",
  "polarslop.volume",
  () => synth?.setVolume(loudness()),
);
const loudness = () => loudnessOf(volumeEl);

const MUTE_KEY = "polarslop.musicMuted";
let isMuted = recall(MUTE_KEY) === "true";
const musicEl = setUpSlider("music", "polarslop.music", () => {
  // Whoever turns it up wants to hear it.
  setMuted(false);
  music?.setVolume(loudnessOf(musicEl));
});
const muteEl = document.getElementById("mute-music")!;

function setMuted(muted: boolean) {
  isMuted = muted;
  muteEl.setAttribute("aria-pressed", String(muted));
  remember(MUTE_KEY, String(muted));
}
setMuted(isMuted);
muteEl.addEventListener("click", () => setMuted(!isMuted));
// Don't also fire, or take the keyboard focus.
muteEl.addEventListener("pointerdown", (e) => {
  e.stopPropagation();
  unlock();
});
muteEl.addEventListener("mousedown", (e) => e.preventDefault());

/** Call every frame. */
export function updateMusic(scene: Scene) {
  const isOn = ctx?.state === "running" && !isMuted &&
    musicEl.valueAsNumber > 0;
  if (!isOn) music?.stop();
  updateSoundtrack(isOn ? music : null, scene);
}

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
/** How strong it is, from 0 to 1. */
let wind = 0;
/** How far away the helicopter was last time, and how high it sounds. */
let wasAway: number | null = null;
let pitch = 1;
let rubs = new Rubs();
/** How fast each iron ball went, a frame ago. */
let rolling = new Map<number, { vx: number; vy: number; vz: number }>();

export function updateSound(
  current: Prediction | null,
  effects: Effect[],
  alpha: number,
  /** Only there behind the menus. */
  helicopter: Point | null,
  paused: boolean,
) {
  // What's already there when we join makes no sound.
  const joined = current !== game && !!current?.racers.length;
  if (joined || !current) {
    game = current;
    rubs = new Rubs();
    // Another game, or the server after a restart, uses the same ids again.
    heard.clear();
  }
  const now = performance.now() / 1000;
  const dt = Math.min(0.1, now - last);
  last = now;
  wind += (rushOf(game) - wind) * (1 - Math.exp(-WIND_SPEED * dt));
  const playing = ctx?.state === "running" ? synth : null;
  helpEl.hidden = !!playing;
  synth?.prepare();

  const active = new Set<string>();
  if (game) {
    playOneShots(game, effects, joined ? null : playing);
    if (playing && !paused) {
      playVoices(game, playing, active, alpha, dt);
      playEngines(game, playing, alpha, dt);
    }
  }
  if (playing && helicopter) {
    const { pan, volume, distance } = heardInMenus(helicopter);
    // Higher as it comes closer, and lower as it leaves.
    if (wasAway !== null && dt > 0) {
      const leaving = (distance - wasAway) / dt;
      pitch = 1 / (1 + DOPPLER * leaving / SPEED_OF_SOUND);
    }
    wasAway = distance;
    const place = { pan, volume: volume * HELICOPTER_VOLUME };
    sustain(active, "helicopter", () => playing.helicopter(), place, pitch);
    const around = { pan: 0, volume: LONELY_VOLUME };
    sustain(active, "lonely", () => playing.lonelyWind(), around);
  } else {
    wasAway = null;
    pitch = 1;
  }
  for (const [id, { voice }] of machines) {
    const isHeard = playing && !paused;
    if (isHeard && game?.racers.some((r) => r.id === id && isAlive(r))) {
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

/** A car falling into the sea, which isn't one of the game's effects. */
export function playSplash(at: Point) {
  if (ctx?.state === "running") synth?.splash(heardFrom(at));
}

function playOneShots(
  { world, blind: nowBlind }: Prediction,
  effects: Effect[],
  synth: Synth | null,
) {
  for (const e of effects) {
    if (!isNew(e.kind, e.id)) continue;
    const place = heardFrom(e);
    if (e.kind === "boom") synth?.explosion(place);
    else if (e.kind === "stomp") synth?.stomp(place);
    else if (e.kind === "splat") synth?.splat(place);
    else if (e.kind === "break") synth?.bones(place);
    else if (e.kind === "roar") synth?.roar(place);
    else if (e.kind === "bullet") synth?.bullet(place);
    else if (e.kind === "laser") synth?.laser(place);
    else if (e.kind === "hiss") synth?.snake(place);
    else if (e.kind === "bite") synth?.bite(place);
    else if (e.kind === "blink") synth?.blink(place);
    else synth?.shotgun(place);
  }
  for (const s of world.shells) {
    if (isNew("shell", s.id)) synth?.mortar(heardFrom(s));
  }
  for (const s of world.slicks) {
    if (isNew("slick", s.id)) synth?.oil(heardFrom(onRoad(s)));
  }
  for (const m of world.mines) {
    if (isNew("mine", m.id)) synth?.mine(heardFrom(onRoad(m)));
  }
  for (const b of world.balls) {
    if (isNew("ball", b.id)) synth?.knock(heardFrom(b), 1);
  }

  // It counts down, unless there's a new flash.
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
  const { locals } = game;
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
    const sideways = car.vx * Math.cos(car.heading) -
      car.vz * Math.sin(car.heading);
    gearbox.update({
      speed: ahead / topSpeed(),
      sideways: sideways / topSpeed(),
      wheelspin: car.wheelspin,
      throttle: input.throttle,
      isFree: game.world.locked > 0 || isAirborne(car) || isFlipped(car) ||
        hasFallen(car),
    }, dt);

    const { pan, volume } = heardFrom(game.pose(id, alpha));
    const isOwn = locals.includes(r);
    const place = {
      pan,
      volume: volume * ENGINE_VOLUME * (isOwn ? OWN_ENGINE : 1),
    };
    voice.update(place, gearbox.revs, gearbox.load);
  }
}

/** Start a continuous sound, or carry on with it. */
function sustain(
  active: Set<string>,
  key: string,
  create: () => Voice,
  place: Place,
  effort?: number,
) {
  active.add(key);
  if (!voices.has(key)) voices.set(key, create());
  voices.get(key)!.update(place, effort);
}

type Play = (
  key: string,
  create: () => Voice,
  place: Place,
  loudness: number,
  effort?: number,
) => void;

/** Rolling along, and hitting things. */
function playBalls(game: Prediction, synth: Synth, alpha: number, play: Play) {
  const before = rolling;
  rolling = new Map();
  for (const ball of game.inFlight(game.world.balls, alpha)) {
    const { id, vx, vy, vz } = ball;
    rolling.set(id, { vx, vy, vz });
    const place = heardFrom(ball);
    const speed = Math.min(1, Math.hypot(vx, vz) / ROLL_FULL);
    // Not once it's over the edge.
    const loudness = hasFallen(ball) ? 0 : speed * ROLL_VOLUME;
    play(`ball${id}`, () => synth.roll(), place, loudness);
    const last = before.get(id);
    if (!last) continue;
    const knock = Math.hypot(vx - last.vx, vy - last.vy, vz - last.vz);
    if (knock < KNOCK_FROM) continue;
    synth.knock(place, Math.min(1, knock / KNOCK_FULL));
  }
}

function playVoices(
  game: Prediction,
  synth: Synth,
  active: Set<string>,
  alpha: number,
  dt: number,
) {
  const play: Play = (key, create, { pan, volume }, loudness, effort) => {
    const heard = { pan, volume: volume * loudness };
    sustain(active, key, create, heard, effort);
  };

  for (const r of game.racers) {
    if (!isAlive(r)) continue;
    const place = heardFrom(game.pose(r.id, alpha));
    if (isFlaming(game.world, r)) {
      play(`flame${r.id}`, () => synth.flame(), place, FLAME_VOLUME);
    }
    if (r.charge > 0) {
      const left = (CHARGE_TICKS - r.charge) * DT;
      play(`charge${r.id}`, () => synth.charge(left), place, CHARGE_VOLUME);
    }
    if (r.weapon === "quadcopter") {
      const effort = isLaunched(r) ? 2 : planFlight(game.world, r) ? 1 : 0;
      const make = () => synth.rotors();
      play(`rotors${r.id}`, make, place, ROTOR_VOLUME, effort);
    }
    if (r.fuse > 0) {
      play(`fuse${r.id}`, () => synth.fuse(), place, FUSE_VOLUME);
    }
    if (r.boost > 0) {
      play(`boost${r.id}`, () => synth.boost(), place, BOOST_VOLUME);
    }
  }
  for (const snake of game.world.snakes) {
    if (snake.fuse === 0) continue;
    play(`tail${snake.id}`, () => synth.fuse(), heardFrom(snake), FUSE_VOLUME);
  }
  for (const { id, car } of game.racers) {
    const skid = skidOf(car);
    if (skid === 0) continue;
    const place = heardFrom(game.pose(id, alpha));
    play(`skid${id}`, () => synth.skid(), place, skid * SKID_VOLUME);
  }
  playBalls(game, synth, alpha, play);
  const { crashes, grinds } = rubs.update(game.racers, game.world.walls, dt);
  for (const { kind, at, force } of crashes) {
    const { pan, volume } = heardFrom(at);
    synth.crash({ pan, volume: volume * CRASH_VOLUME }, kind, force);
  }
  for (const { key, kind, at, strength } of grinds) {
    const loudness = Math.sqrt(strength) * GRIND_VOLUME;
    play(`grind ${key}`, () => synth.grind(kind), heardFrom(at), loudness);
  }
  if (wind > 0.01) {
    const around = { pan: 0, volume: wind };
    play("wind", () => synth.wind(), around, WIND_VOLUME);
  }
  for (const m of game.inFlight(game.world.missiles, alpha)) {
    play(
      `missile${m.id}`,
      () => synth.missile(),
      heardFrom(m),
      MISSILE_VOLUME,
    );
  }
}
