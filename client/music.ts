/**
 * Plays the music from score.ts, making every sound from scratch. Knows nothing
 * of the game: soundtrack.ts tells it what's going on.
 *
 * Notes are planned slightly ahead, on the clock of the sound card, as timers are
 * too sloppy to play them on time. Changes wait for the next bar.
 */
import { type Drum, DRUMS, recordDrum } from "./drums.ts";
import {
  type Bar,
  barOf,
  type Extra,
  type Intensity,
  MENU_THEME,
  type Note,
  type Stab,
  STEPS,
  stingOf,
  type ThemeName,
  themeOf,
} from "./score.ts";

/** Seconds to plan ahead: longer than any frame should take. */
const LOOKAHEAD = 0.2;
const PLAN_EVERY_MS = 40;
/** Seconds before the first note. */
const HEAD_START = 0.06;
const STEPS_PER_BEAT = 4;

/** The game's sounds matter more, so it stays well below them. */
const LEVEL = 0.42;
const DRUM_LEVELS: Record<Drum, number> = {
  kick: 0.8,
  snare: 0.62,
  ghost: 0.4,
  hat: 0.3,
  open: 0.26,
  crash: 0.3,
  conga: 0.42,
  bell: 0.17,
  shaker: 0.2,
  tom: 0.55,
};
const PANS: Partial<Record<Drum, number>> = {
  hat: 0.15,
  open: 0.15,
  conga: -0.4,
  bell: 0.4,
  shaker: -0.25,
  tom: -0.15,
  crash: 0.2,
};
const BASS_LEVEL = 0.2;
const STAB_LEVEL = 0.5;
const RIFF_LEVEL = 0.3;
/** The growl is what makes the bass a tune, even on small speakers. */
const GROWL = { above: 300, level: 0.55 };
/** Little of the bass is lower than this, in hertz: that's for the kick. */
const BASS_FLOOR = 60;
const EXTRA_LEVELS: Record<Extra["kind"], number> = {
  scratch: 0.6,
  siren: 0.09,
  riser: 0.2,
};
/** How far the filters open with each intensity, from 1 to 3. */
const OPEN = [0.8, 1.2, 2.2];
/** And how loud everything is. */
const LOUDNESS = [0.72, 0.85, 1];

/** Match point: higher, in semitones, and faster, in beats per minute. */
const MATCH_POINT = { pitch: 1, bpm: 4 };

/** While a missile is coming, only what's below this many hertz is left. */
const MUFFLED = 380;
const CLEAR = 18000;
/** Its warning tone climbs this many octaves, for this many seconds. */
const TENSION = { level: 0.055, octaves: 2, seconds: 6 };
/** Room for the engines, in hertz and decibels. */
const DIP = { frequency: 450, gain: -3 };

const hertz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

interface Tension {
  gain: GainNode;
  sources: OscillatorNode[];
}

export class Music {
  readonly #ctx: BaseAudioContext;
  readonly #drums = new Map<Drum, AudioBuffer>();
  readonly #noise: AudioBuffer;
  /** Fades it all out when stopping. */
  readonly #fader: GainNode;
  readonly #volume: GainNode;
  /** What gets muffled, which is all but the warning tone. */
  readonly #muffle: BiquadFilterNode;
  readonly #mix: GainNode;
  readonly #bass: AudioNode;
  readonly #riff: AudioNode;
  readonly #stabs: AudioNode;
  readonly #panners = new Map<Drum, AudioNode>();
  #timer: ReturnType<typeof setInterval> | undefined;

  /** What was asked for. It takes effect at the next bar. */
  #theme: ThemeName | null = null;
  #intensity: Intensity = 1;
  #isMatchPoint = false;
  #isAirstrike = false;
  #sting: "win" | "lose" | null = null;
  /** Don't wait for the end of the bar: a new one starts at the next beat. */
  #cut = false;

  /** What's playing. */
  #playing: ThemeName | null = null;
  #level: Intensity = 1;
  #pitch = 0;
  #stepSeconds = 0;
  #score: Bar | null = null;
  #inSting = false;
  #tension: Tension | null = null;
  /** Which bar comes next, and which step of this one, and when. */
  #bar = 0;
  #step = 0;
  #time = 0;

  constructor(ctx: BaseAudioContext, out: AudioNode) {
    this.#ctx = ctx;
    for (const drum of DRUMS) {
      const samples = recordDrum(drum, ctx.sampleRate);
      const buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.copyToChannel(samples, 0);
      this.#drums.set(drum, buffer);
    }
    this.#noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const samples = this.#noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) {
      samples[i] = Math.random() * 2 - 1;
    }

    this.#volume = ctx.createGain();
    this.#volume.gain.value = LEVEL;
    this.#volume.connect(out);
    this.#fader = ctx.createGain();
    this.#fader.connect(this.#volume);
    const dip = this.#filter("peaking", DIP.frequency, 0.6);
    dip.gain.value = DIP.gain;
    dip.connect(this.#fader);
    this.#muffle = this.#filter("lowpass", CLEAR);
    this.#muffle.connect(dip);
    // Glues it together, and keeps the peaks down.
    const glue = this.#drive(1.3);
    glue.connect(this.#muffle);
    this.#mix = ctx.createGain();
    this.#mix.connect(glue);

    const bass = this.#drive(5);
    bass.connect(this.#filter("highpass", BASS_FLOOR))
      .connect(this.#gain(BASS_LEVEL)).connect(this.#mix);
    bass.connect(this.#filter("highpass", GROWL.above))
      .connect(this.#gain(GROWL.level)).connect(this.#mix);
    this.#bass = bass;
    this.#riff = this.#channel(6, RIFF_LEVEL, this.#filter("bandpass", 1700));
    this.#stabs = this.#channel(2.5, STAB_LEVEL);
    for (const drum of DRUMS) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = PANS[drum] ?? 0;
      panner.connect(this.#mix);
      this.#panners.set(drum, panner);
    }
  }

  /** Play a theme, or change to it if it's already playing another. */
  start(theme: ThemeName = MENU_THEME) {
    const isIdle = this.#theme === null;
    // Between the menu and a race there's no time to wait. But let stings end.
    const isMenu = [this.#theme, theme].includes(MENU_THEME);
    if (!isIdle && theme !== this.#theme && isMenu) {
      this.#cut ||= !this.#sting && !this.#inSting;
    }
    this.#theme = theme;
    if (!isIdle) return;
    const now = this.#ctx.currentTime;
    this.#time = now + HEAD_START;
    this.#step = this.#bar = 0;
    this.#playing = null;
    this.#fader.gain.cancelScheduledValues(now);
    this.#fader.gain.setTargetAtTime(1, now, 0.005);
    this.#timer = setInterval(() => this.plan(), PLAN_EVERY_MS);
    this.plan();
  }

  stop() {
    if (this.#theme === null) return;
    clearInterval(this.#timer);
    const now = this.#ctx.currentTime;
    this.#fader.gain.cancelScheduledValues(now);
    this.#fader.gain.setTargetAtTime(0, now, 0.03);
    this.#setTension(false, now);
    this.#theme = null;
    this.#sting = null;
    this.#cut = this.#inSting = false;
  }

  /** 1 is drums and bass, 2 adds stabs and percussion, and 3 is everything. */
  setIntensity(level: Intensity) {
    this.#intensity = level;
  }

  /** Something is coming: muffle the music, until it's over. */
  airstrike(isComing = true) {
    this.#isAirstrike = isComing;
  }

  /** A sting on the next beat. Then it goes on, at the lowest intensity. */
  roundWin(won = true) {
    if (this.#theme === null) return;
    this.#sting = won ? "win" : "lose";
    this.#cut = true;
    this.#intensity = 1;
    this.#isAirstrike = false;
  }

  matchPoint(isIt = true) {
    this.#isMatchPoint = isIt;
  }

  /** From 0 to 1. */
  setVolume(volume: number) {
    const now = this.#ctx.currentTime;
    this.#volume.gain.setTargetAtTime(volume * LEVEL, now, 0.02);
  }

  /** Plan all notes until some time. It does so by itself, while playing. */
  plan(until = this.#ctx.currentTime + LOOKAHEAD) {
    while (this.#theme !== null && this.#time < until) {
      if (this.#cut && this.#step % STEPS_PER_BEAT === 0) this.#step = 0;
      if (this.#step === 0) this.#startBar(this.#theme);
      // After a hiccup, skip what we missed rather than play it all at once.
      if (this.#time >= this.#ctx.currentTime) this.#playStep();
      this.#time += this.#stepSeconds;
      this.#step = (this.#step + 1) % STEPS;
    }
  }

  /** Everything changes here. */
  #startBar(theme: ThemeName) {
    this.#cut = false;
    const sting = this.#sting;
    this.#sting = null;
    this.#inSting = sting !== null && this.#playing !== null;
    if (!this.#inSting && this.#playing !== theme) {
      this.#playing = theme;
      this.#bar = 0;
    }
    const playing = this.#playing!;
    // Stings stay in the key and at the pace of what they end.
    if (!this.#inSting) {
      const { bpm, root } = themeOf(playing);
      const isMatchPoint = this.#isMatchPoint && playing !== MENU_THEME;
      this.#pitch = root + (isMatchPoint ? MATCH_POINT.pitch : 0);
      this.#stepSeconds = 60 / STEPS_PER_BEAT /
        (bpm + (isMatchPoint ? MATCH_POINT.bpm : 0));
    }
    this.#level = this.#inSting ? 3 : this.#intensity;
    if (this.#inSting) {
      this.#score = stingOf(playing, sting === "win");
      this.#bar = 0;
    } else this.#score = barOf(playing, this.#bar++, this.#level);

    this.#mix.gain.setTargetAtTime(
      LOUDNESS[this.#level - 1],
      this.#time,
      0.01,
    );
    if (this.#isAirstrike !== (this.#tension !== null)) {
      this.#setTension(this.#isAirstrike, this.#time);
    }
  }

  #playStep() {
    const { hits, bass, stabs, riff, extras } = this.#score!;
    const { swing } = themeOf(this.#playing!);
    const isLate = this.#step % 2 === 1;
    const time = this.#time + (isLate ? swing * this.#stepSeconds : 0);
    const now = <T extends { step: number }>(all: T[]) =>
      all.filter(({ step }) => step === this.#step);
    now(hits).forEach((h) => this.#playDrum(h.drum, h.level, time));
    now(bass).forEach((n) => this.#playBass(n, time));
    now(riff).forEach((n) => this.#playRiff(n, time));
    now(stabs).forEach((s) => this.#playStab(s, time));
    for (const { kind, steps } of now(extras)) {
      const seconds = steps * this.#stepSeconds;
      if (kind === "scratch") this.#scratch(time, seconds);
      else if (kind === "siren") this.#siren(time, seconds);
      else this.#riser(time, seconds);
    }
  }

  #playDrum(drum: Drum, level: number, time: number) {
    const source = this.#ctx.createBufferSource();
    source.buffer = this.#drums.get(drum)!;
    // No two hits are quite the same.
    source.playbackRate.value = 1 + (Math.random() - 0.5) * 0.03;
    const gain = this.#gain(DRUM_LEVELS[drum] * level);
    source.connect(gain).connect(this.#panners.get(drum)!);
    source.start(time);
  }

  #playBass(note: Note, time: number) {
    const { wave, tone } = themeOf(this.#playing!);
    const seconds = note.steps * this.#stepSeconds * 0.92;
    const pitch = hertz(this.#pitch + note.pitch);
    const bright = tone * OPEN[this.#level - 1] * (note.accent ? 1.8 : 1);
    const filter = this.#filter("lowpass", bright, 9);
    filter.frequency.setValueAtTime(bright, time);
    filter.frequency.exponentialRampToValueAtTime(
      Math.max(260, pitch * 4),
      time + Math.max(0.16, seconds),
    );
    const gain = this.#gate(note.accent ? 1 : 0.8, time, seconds);
    filter.connect(gain).connect(this.#bass);
    for (const detune of [-6, 7]) {
      this.#note(wave, note, time, seconds, detune).connect(filter);
    }
  }

  #playRiff(note: Note, time: number) {
    const seconds = note.steps * this.#stepSeconds * 0.7;
    const gain = this.#gate(note.accent ? 1 : 0.7, time, seconds);
    this.#note("sawtooth", note, time, seconds, 0).connect(gain);
    gain.connect(this.#riff);
  }

  /** An oscillator for a note of the bass or the riff, with its slide. */
  #note(
    wave: OscillatorType,
    { pitch, from }: Note,
    time: number,
    seconds: number,
    detune: number,
  ) {
    const source = this.#oscillator(wave, hertz(this.#pitch + from), time);
    source.detune.value = detune;
    if (from !== pitch) {
      source.frequency.setValueAtTime(hertz(this.#pitch + from), time);
      source.frequency.exponentialRampToValueAtTime(
        hertz(this.#pitch + pitch),
        time + Math.min(0.12, seconds),
      );
    }
    source.stop(time + seconds + 0.05);
    return source;
  }

  /** A chord through something like a wah pedal: "wow". */
  #playStab({ chord, accent }: Stab, time: number) {
    const seconds = accent ? 0.2 : 0.11;
    const open = OPEN[this.#level - 1];
    const wah = this.#filter("bandpass", 500, 2.2);
    wah.frequency.setValueAtTime(500, time);
    wah.frequency.exponentialRampToValueAtTime(1700 * open, time + 0.06);
    wah.frequency.exponentialRampToValueAtTime(600, time + seconds + 0.05);
    const gain = this.#gate(accent ? 0.8 : 0.5, time, seconds);
    for (const pitch of chord) {
      const note = hertz(this.#pitch + pitch);
      const source = this.#oscillator("sawtooth", note, time);
      source.stop(time + seconds + 0.05);
      source.connect(wah);
    }
    wah.connect(gain).connect(this.#stabs);
  }

  /** A hand on a record, going back and forth. */
  #scratch(time: number, seconds: number) {
    const strokes = 4;
    const filter = this.#filter("bandpass", 900, 3);
    const gain = this.#gain(0);
    const voice = this.#oscillator("sawtooth", 200, time);
    const rub = this.#noiseSource(time);
    filter.frequency.setValueAtTime(700, time);
    voice.frequency.setValueAtTime(140, time);
    const length = seconds / strokes;
    for (let i = 0; i < strokes; i++) {
      const start = time + i * length;
      const isForward = i % 2 === 0;
      const end = start + length * 0.85;
      filter.frequency.exponentialRampToValueAtTime(
        isForward ? 2800 : 600,
        end,
      );
      voice.frequency.exponentialRampToValueAtTime(isForward ? 620 : 110, end);
      gain.gain.setTargetAtTime(EXTRA_LEVELS.scratch, start, 0.005);
      gain.gain.setTargetAtTime(0, start + length * 0.7, 0.008);
    }
    const quieter = this.#gain(0.35);
    voice.connect(quieter).connect(filter);
    rub.connect(filter).connect(gain).connect(this.#mix);
    voice.stop(time + seconds + 0.1);
    rub.stop(time + seconds + 0.1);
  }

  /** Two wails, somewhere down the road. */
  #siren(time: number, seconds: number) {
    const [low, high] = [31, 38].map((n) => hertz(this.#pitch + n));
    const source = this.#oscillator("square", low, time);
    source.frequency.setValueAtTime(low, time);
    for (let i = 0; i < 4; i++) {
      source.frequency.exponentialRampToValueAtTime(
        i % 2 === 0 ? high : low,
        time + (i + 1) * seconds / 4,
      );
    }
    const gain = this.#gain(0);
    gain.gain.setTargetAtTime(EXTRA_LEVELS.siren, time, 0.08);
    gain.gain.setTargetAtTime(0, time + seconds * 0.8, 0.1);
    source.connect(this.#filter("lowpass", 1800)).connect(gain)
      .connect(this.#mix);
    source.stop(time + seconds + 0.4);
  }

  /** Into the next time round. */
  #riser(time: number, seconds: number) {
    const source = this.#noiseSource(time);
    const filter = this.#filter("bandpass", 400, 1.8);
    filter.frequency.setValueAtTime(400, time);
    filter.frequency.exponentialRampToValueAtTime(6500, time + seconds);
    const gain = this.#gain(0);
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.exponentialRampToValueAtTime(EXTRA_LEVELS.riser, time + seconds);
    source.connect(filter).connect(gain).connect(this.#mix);
    source.stop(time + seconds);
  }

  /** Muffle the music or not, with a tone that climbs until it's over. */
  #setTension(on: boolean, time: number) {
    const { frequency } = this.#muffle;
    frequency.cancelScheduledValues(time);
    frequency.setTargetAtTime(on ? MUFFLED : CLEAR, time, on ? 0.09 : 0.04);
    if (!on) {
      if (!this.#tension) return;
      const { gain, sources } = this.#tension;
      gain.gain.cancelScheduledValues(time);
      gain.gain.setTargetAtTime(0, time, 0.03);
      sources.forEach((s) => s.stop(time + 0.3));
      this.#tension = null;
      return;
    }
    const { level, octaves, seconds } = TENSION;
    const gain = this.#gain(0);
    gain.gain.setTargetAtTime(level, time, seconds / 4);
    const throb = this.#gain(0.6);
    const pulse = this.#oscillator("sine", 5, time);
    pulse.frequency.setValueAtTime(5, time);
    pulse.frequency.linearRampToValueAtTime(13, time + seconds);
    pulse.connect(this.#gain(0.4)).connect(throb.gain);
    // A semitone apart, so it grates.
    const notes = [24, 25].map((n) => {
      const note = hertz(this.#pitch + n);
      const source = this.#oscillator("sawtooth", note, time);
      source.frequency.setValueAtTime(note, time);
      source.frequency.exponentialRampToValueAtTime(
        note * 2 ** octaves,
        time + seconds,
      );
      source.connect(throb);
      return source;
    });
    throb.connect(this.#filter("lowpass", 2400)).connect(gain)
      .connect(this.#fader);
    this.#tension = { gain, sources: [pulse, ...notes] };
  }

  /** Something to play through: distortion, a filter maybe, and a level. */
  #channel(drive: number, level: number, filter?: AudioNode) {
    const shaper = this.#drive(drive);
    const gain = this.#gain(level);
    (filter ? shaper.connect(filter) : shaper).connect(gain)
      .connect(this.#mix);
    return shaper;
  }

  #drive(amount: number) {
    const shaper = this.#ctx.createWaveShaper();
    shaper.curve = Float32Array.from(
      { length: 1025 },
      (_, i) => Math.tanh((i / 512 - 1) * amount) / Math.tanh(amount),
    );
    return shaper;
  }

  #gain(level: number) {
    const gain = this.#ctx.createGain();
    gain.gain.value = level;
    return gain;
  }

  /** Lets sound through for a while, without clicks. */
  #gate(level: number, time: number, seconds: number) {
    const gain = this.#gain(0);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(level, time + 0.004);
    gain.gain.setTargetAtTime(0, time + seconds, 0.01);
    return gain;
  }

  #filter(type: BiquadFilterType, frequency: number, q = 0.7) {
    const filter = this.#ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    return filter;
  }

  #oscillator(type: OscillatorType, frequency: number, time: number) {
    const source = this.#ctx.createOscillator();
    source.type = type;
    source.frequency.value = frequency;
    source.start(time);
    return source;
  }

  #noiseSource(time: number) {
    const source = this.#ctx.createBufferSource();
    source.buffer = this.#noise;
    source.loop = true;
    source.start(time, Math.random());
    return source;
  }
}
