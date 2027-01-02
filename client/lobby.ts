/**
 * Who's in the room. It fills the screen before a game, where the host adds
 * bots and starts it. During the game it opens as a menu, and it shows the
 * scores after each round.
 */
import {
  type ClientMessage,
  type Round,
  type Snapshot,
  TEAM_COUNTS,
} from "../shared/protocol.ts";
import { MAX_PLAYERS, TRACK_NAMES, type TrackName } from "../shared/track.ts";
import { WEAPON_NAMES } from "../shared/weapons.ts";
import { RULE_LIMITS, type Rules, USUAL_RULES } from "../shared/world.ts";
import {
  isMatchPoint,
  isSuddenDeath,
  MAX_GOAL,
  MAX_SUDDEN_DEATH,
  type Rounds,
} from "../shared/scoring.ts";
import {
  countPoints,
  nameOf,
  roundText,
  SUDDEN_DEATH,
  winnerText,
} from "./hud.ts";
import type { Devices } from "./devices.ts";
import { onPress } from "./input.ts";
import {
  DIFFICULTIES,
  type Difficulty,
  MAX_GUESTS,
  USUAL_DIFFICULTY,
} from "../shared/protocol.ts";
import { isMirrored } from "./mirror.ts";
import { messagesFor, type Mode, modeOf, MODES } from "./modes.ts";
import { ALWAYS_NIGHT, isNight } from "./night.ts";
import type { Prediction } from "./prediction.ts";
import { rememberSettings } from "./settings.ts";
import { THUMBNAILS } from "./thumbnails.ts";
import { cssColor, playerDot, TEAM_NAMES, teamColor } from "./colors.ts";

const el = (id: string) => document.getElementById(id)!;
const lobbyEl = el("lobby");
const scoresEl = el("scores");
const buttonsEl = el("lobby-buttons");
const listEl = el("players");
const noteEl = el("lobby-note");
const openEl = el("open-lobby");
const addEl = el("add-bot") as HTMLButtonElement;
const addGuestEl = el("add-guest") as HTMLButtonElement;
const startEl = el("start-game");
const closeEl = el("close-lobby");
const goalEl = el("goal") as HTMLInputElement;
const suddenEl = el("sudden-death") as HTMLInputElement;
const damageEl = el("damage") as HTMLInputElement;
const knockbackEl = el("knockback") as HTMLInputElement;
const sizeEl = el("size") as HTMLInputElement;
const mirrorEl = el("mirror") as HTMLInputElement;
const nightEl = el("night") as HTMLInputElement;
const endWallsEl = el("end-walls") as HTMLInputElement;
const icyEl = el("icy") as HTMLInputElement;
const trackPanelEl = el("track-panel");
const controlsEl = el("controls-panel");
const allWeaponsEl = el("all-weapons");
const deathMissilesEl = el("death-missiles") as HTMLInputElement;
const advancedEl = el("advanced");
const teamsEl = el("teams");
const difficultyEl = el("difficulty");
const backEl = el("back-to-lobby");
const watchEl = el("watch");

/** Settings that only matter here, and to the server. */
export type Options = Pick<Snapshot, "endWalls" | "difficulty" | "banned">;

let send: (message: ClientMessage) => void = () => {};
let isLobby = false;
/** Someone won the game, and the host decides what's next. */
let isFinished = false;
let isOpen = false;
/** What the server knows about that. */
let toldOpen = false;
/** The host is looking at all of the settings. */
let isAdvanced = false;
/** What the list shows, to only change it when needed. */
let shown = "";
/** The scores have slid to where they are since the round ended. */
let hasSlid = false;

/**
 * Settings are remembered while they change just after we changed something.
 * Not at other times, as a bot also leaves when somebody needs its place.
 */
const CHANGING_MS = 2000;
let changingUntil = 0;

/** Send a change to the settings, and remember what comes of it. */
function change(message: ClientMessage) {
  changingUntil = performance.now() + CHANGING_MS;
  send(message);
}

const SLIDE_MS = 1000;
/** To see the old scores first. */
const SLIDE_DELAY_MS = 500;

function toggle(open = !isOpen) {
  isOpen = open;
  letGo();
}

/** Or else the driving keys would press the button again. */
function letGo() {
  if (!isLobby) (document.activeElement as HTMLElement | null)?.blur();
}

for (const e of [lobbyEl, openEl]) {
  // Don't also fire.
  e.addEventListener("pointerdown", (event) => event.stopPropagation());
}
openEl.addEventListener("click", () => toggle());
closeEl.addEventListener("click", () => toggle(false));
startEl.addEventListener("click", () => send({ type: "start" }));
backEl.addEventListener("click", () => send({ type: "lobby" }));
addEl.addEventListener("click", () => {
  change({ type: "addBot" });
  letGo();
});
addGuestEl.addEventListener("click", () => {
  send({ type: "addGuest" });
  letGo();
});
// The start screen comes back, with the same room filled in.
el("leave").addEventListener("click", () => location.reload());

/** Send a number once it's been typed, unless it's too high or too low. */
function onNumber(
  input: HTMLInputElement,
  [least, most]: [least: number, most: number],
  message: (n: number) => ClientMessage,
) {
  input.min = String(least);
  input.max = String(most);
  input.addEventListener("change", () => {
    const n = Math.round(input.valueAsNumber);
    if (n >= least && n <= most) change(message(n));
    shown = ""; // put back what it was, if that's not allowed
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") input.blur();
  });
}
onNumber(goalEl, [0, MAX_GOAL], (points) => ({ type: "goal", points }));
onNumber(
  suddenEl,
  [0, MAX_SUDDEN_DEATH],
  (rounds) => ({ type: "suddenDeath", rounds }),
);
const RULE_INPUTS: [keyof Rules, HTMLInputElement][] = [
  ["damage", damageEl],
  ["knockback", knockbackEl],
  ["size", sizeEl],
];
for (const [rule, input] of RULE_INPUTS) {
  onNumber(
    input,
    RULE_LIMITS[rule],
    (percent) => ({ type: "rule", rule, percent }),
  );
}

mirrorEl.addEventListener("change", () => {
  change({ type: "mirror", on: mirrorEl.checked });
  shown = ""; // put it back if that's not allowed
});

nightEl.addEventListener("change", () => {
  change({ type: "night", on: nightEl.checked });
  shown = "";
});

deathMissilesEl.addEventListener("change", () => {
  change({ type: "deathMissiles", on: deathMissilesEl.checked });
  shown = "";
});

const TRACK_LABELS: Record<TrackName, string> = {
  wharf: "Polar Slop",
  mountain: "Mountain",
  speedway: "Speedway",
  freeway: "Tokyo freeway",
};
/** A picture of each, to choose from. */
const trackCards = TRACK_NAMES.map((track) => {
  const button = document.createElement("button");
  button.type = "button";
  const picture = document.createElement("img");
  picture.alt = "";
  const label = document.createElement("span");
  button.append(picture, label);
  button.addEventListener("click", () => change({ type: "track", track }));
  return { track, button, picture, label };
});
el("tracks").append(...trackCards.map(({ button }) => button));
/** Each of these settings is only for the tracks that it names. */
const trackOptions = [
  ...trackPanelEl.querySelectorAll<HTMLElement>("[data-track]"),
];

/** Others only get to see which track it is. */
function showTracks(current: TrackName, icy: boolean, isHost: boolean) {
  trackPanelEl.hidden = !isLobby;
  for (const { track, button, picture, label } of trackCards) {
    const isFrozen = track === "speedway" && icy;
    const source = THUMBNAILS[isFrozen ? "icySpeedway" : track];
    if (picture.src !== source) picture.src = source;
    label.textContent = (isFrozen ? "Icy " : "") + TRACK_LABELS[track];
    button.ariaPressed = String(track === current);
    button.disabled = !isHost;
    button.hidden = !isHost && track !== current;
  }
  for (const option of trackOptions) {
    option.hidden = !option.dataset.track!.split(" ").includes(current);
  }
}

icyEl.addEventListener("change", () => {
  change({ type: "icy", on: icyEl.checked });
  shown = "";
});

endWallsEl.addEventListener("change", () => {
  change({ type: "endWalls", on: endWallsEl.checked });
  shown = "";
});

const weaponBoxes = WEAPON_NAMES.map((weapon) => {
  const label = document.createElement("label");
  const box = document.createElement("input");
  box.type = "checkbox";
  box.addEventListener("change", () => {
    change({ type: "allow", weapon, on: box.checked });
    shown = "";
  });
  label.append(nameOf(weapon), box);
  el("weapon-list").append(label);
  return box;
});

const MODE_LABELS: Record<Mode, [name: string, about: string]> = {
  chaos: ["Chaos", "All the weapons"],
  race: ["Race", "No weapons, just racing"],
  timeTrial: ["Time Trial", "No weapons and no bots: just you and the clock"],
};
/** Those in the room now. */
let botIds: number[] = [];
/** How many a time trial sent away. They come back for the other modes. */
let sentAway = 0;

const modeButtons = MODES.map((mode) => {
  const button = document.createElement("button");
  button.type = "button";
  [button.textContent, button.title] = MODE_LABELS[mode];
  button.addEventListener("click", () => {
    if (mode === "timeTrial") sentAway = botIds.length || sentAway;
    messagesFor(mode, botIds).forEach(change);
    if (mode === "timeTrial") return;
    if (botIds.length === 0) {
      for (let i = 0; i < sentAway; i++) change({ type: "addBot" });
    }
    sentAway = 0;
  });
  advancedEl.before(button);
  return button;
});

advancedEl.addEventListener("click", () => {
  isAdvanced = !isAdvanced;
  shown = "";
});

/** Allow every weapon, or none if they all are already. */
allWeaponsEl.addEventListener("click", () => {
  const on = !weaponBoxes.every((box) => box.checked);
  weaponBoxes.forEach((box, i) => {
    if (box.checked === on) return;
    change({ type: "allow", weapon: WEAPON_NAMES[i], on });
  });
  shown = "";
});

const countButtons = TEAM_COUNTS.map((count) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = count === 0 ? "None" : String(count);
  button.addEventListener("click", () => change({ type: "teams", count }));
  teamsEl.append(button);
  return button;
});

const DIFFICULTY_NAMES: Record<Difficulty, string> = {
  1: "Easy",
  2: "Medium",
  3: "Hard",
  4: "Insane",
};

const difficultyButtons = DIFFICULTIES.map((level) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = DIFFICULTY_NAMES[level];
  button.addEventListener(
    "click",
    () => change({ type: "difficulty", level }),
  );
  difficultyEl.append(button);
  return button;
});

/** One button for each team, to put a player in it. */
function teamPicker(id: number, name: string, current: number, count: number) {
  const picker = document.createElement("div");
  picker.className = "team-picker";
  for (let team = 0; team < count; team++) {
    const button = document.createElement("button");
    button.type = "button";
    button.style.background = teamColor(team);
    button.title = TEAM_NAMES[team];
    button.ariaLabel = `${name}: ${TEAM_NAMES[team]}`;
    button.ariaPressed = String(team === current);
    button.addEventListener("click", () => send({ type: "team", id, team }));
    picker.append(button);
  }
  return picker;
}

export function enableLobby(sendMessage: typeof send) {
  send = sendMessage;
  onPress("Escape", () => {
    if (document.body.classList.contains("demo")) el("leave-demo").click();
    else if (!isLobby && !isFinished) toggle();
  });
}

/** Whichever is shorter: the weapons there are, or those there aren't. */
function weaponsText(banned: Options["banned"]) {
  const list = (weapons: Options["banned"]) =>
    weapons.map((w) => nameOf(w).toLowerCase()).join(", ");
  const allowed = WEAPON_NAMES.filter((w) => !banned.includes(w));
  if (banned.length === 0) return "";
  if (allowed.length === 0) return " No weapons.";
  return allowed.length < banned.length
    ? ` Only these weapons: ${list(allowed)}.`
    : ` Without these weapons: ${list(banned)}.`;
}

const settingsText = (
  goal: number,
  suddenDeath: number,
  rules: Rules,
  { banned }: Options,
) =>
  (goal > 0 ? `First to ${goal} points.` : "No end.") +
  (suddenDeath > 0 ? ` Sudden death after ${suddenDeath} rounds.` : "") +
  (rules.damage !== USUAL_RULES.damage ? ` Damage ${rules.damage}%.` : "") +
  (rules.knockback !== USUAL_RULES.knockback
    ? ` Knockback ${rules.knockback}%.`
    : "") +
  (rules.size !== USUAL_RULES.size ? ` Car size ${rules.size}%.` : "") +
  weaponsText(banned) + (isMirrored() ? " Mirror mode." : "");

interface Score {
  name: string;
  color: string;
  points: number;
  /** The part of those from the last round. */
  gained: number;
  /** One more win could be enough. */
  isClose: boolean;
}

/** Their points, after what the last round changed about them, if anything. */
function pointsWithGain(points: number, gained: number) {
  const total = document.createElement("span");
  total.className = "points";
  if (gained !== 0) {
    const gain = document.createElement("span");
    gain.className = gained > 0 ? "gain" : "loss";
    gain.textContent = `${gained > 0 ? "+" : "−"}${Math.abs(gained)}`;
    total.append(gain, " ");
  }
  total.append(countPoints(points));
  return total;
}

/** Where a bar goes for these points, when the ends are at -end and end. */
function barStyle(points: number, end: number) {
  const size = Math.abs(points) / end * 50;
  return { left: `${points < 0 ? 50 - size : 50}%`, width: `${size}%` };
}

/** Slide a bar to its new points, by way of 0 if it changes sides. */
function slide(fill: HTMLElement, from: number, to: number, end: number) {
  const frames: Keyframe[] = [barStyle(from, end), barStyle(to, end)];
  if (from * to < 0) {
    const offset = from / (from - to);
    frames.splice(1, 0, { ...barStyle(0, end), offset });
  }
  fill.animate(frames, {
    duration: SLIDE_MS,
    delay: SLIDE_DELAY_MS,
    fill: "backwards",
  });
}

/**
 * A bar for each, best first. They all grow from 0 in the middle, to the left
 * if negative. The ends are the points needed to win, or further if anyone is.
 */
function scoreBars(scores: Score[], goal: number, slides: boolean) {
  const end = Math.max(goal, 1, ...scores.map((s) => Math.abs(s.points)));
  const rows = [...scores].sort((a, b) => b.points - a.points).map(
    ({ name, color, points, gained, isClose }) => {
      const row = document.createElement("div");
      const label = document.createElement("div");
      label.className = "score-label";
      const nameEl = document.createElement("span");
      nameEl.textContent = name;
      label.append(nameEl, pointsWithGain(points, gained));
      const bar = document.createElement("div");
      bar.className = "score-bar";
      bar.classList.toggle("close", isClose);
      // Not until it has slid there.
      const wait = slides ? SLIDE_DELAY_MS + SLIDE_MS : 0;
      bar.style.setProperty("--wait", `${wait}ms`);
      const fill = document.createElement("i");
      fill.style.background = color;
      Object.assign(fill.style, barStyle(points, end));
      if (slides && gained !== 0) slide(fill, points - gained, points, end);
      bar.append(fill);
      row.append(label, bar);
      return row;
    },
  );
  const scale = document.createElement("div");
  scale.className = "score-scale";
  scale.append(...[`−${end}`, "0", `${end}`].map((text) => {
    const mark = document.createElement("span");
    mark.textContent = text;
    return mark;
  }));
  return [...rows, scale];
}

/** After a round: how far along the game is. */
function resultsNote(rounds: Rounds) {
  const next = { ...rounds, number: rounds.number + 1 };
  const text = roundText(rounds);
  const now = text.charAt(0).toUpperCase() + text.slice(1) + ".";
  return isSuddenDeath(next) ? `${now} ${SUDDEN_DEATH} from now on.` : now;
}

export function updateLobby(
  game: Prediction | null,
  round: Round | null,
  room: string,
  host: number,
  teams: number[],
  goal: number,
  rounds: Rounds,
  options: Options,
  devices: Devices,
) {
  const teamCount = teams.length;
  const wasLobby = isLobby;
  isLobby = round?.phase === "lobby";
  isFinished = round?.phase === "finished";
  if (wasLobby !== isLobby || isFinished) isOpen = false;
  // A new connection starts without it.
  if (!game?.me) toldOpen = false;
  else if (toldOpen !== isOpen) {
    toldOpen = isOpen;
    send({ type: "pause", on: isOpen });
  }
  const hasSettings = isLobby && !!game?.me && host === game.id;
  lobbyEl.classList.toggle("with-settings", hasSettings);
  lobbyEl.classList.toggle("advanced", hasSettings && isAdvanced);
  document.body.classList.toggle("in-lobby", isLobby);
  const isOver = round?.phase === "over";
  if (!isOver) hasSlid = false;
  const hasResults = isFinished || isOver && !isOpen;
  document.body.classList.toggle("menu-open", !!game && isOpen);
  lobbyEl.hidden = !game || !(isLobby || hasResults || isOpen);
  controlsEl.hidden = !isLobby && !isOpen;
  if (!game || lobbyEl.hidden) return;

  const { rules, deathMissiles, track, icy } = game.world;
  const { endWalls, difficulty, banned } = options;
  const isHost = !!game.me && host === game.id;
  const { locals } = game;
  const isShared = locals.length > 1;
  const players = game.racers.map((r) => ({
    id: r.id,
    isGuest: r.owner === game.id,
    device: isShared && locals.includes(r) ? devices.labelOf(r.id) : null,
    name: r.name,
    isBot: r.isBot,
    team: r.team,
    points: r.points,
    gained: r.gained,
  }));
  if (hasResults) players.sort((a, b) => b.points - a.points);
  const now = JSON.stringify([
    players,
    room,
    host,
    isLobby,
    hasResults,
    game.id,
    teams,
    goal,
    rounds,
    isMirrored(),
    isNight(),
    track,
    icy,
    rules,
    endWalls,
    difficulty,
    deathMissiles,
    banned,
    round,
  ]);
  if (now === shown) return;
  shown = now;
  if (isHost && performance.now() < changingUntil) {
    rememberSettings({
      bots: players.filter((p) => p.isBot).length,
      difficulty,
      teams: teamCount,
      goal,
      suddenDeath: rounds.suddenDeath,
      mirror: isMirrored(),
      night: isNight(),
      track,
      icy,
      endWalls,
      deathMissiles,
      banned,
      rules,
    });
  }

  el("lobby-title").textContent = hasResults
    ? winnerText(game, round!)
    : isHost && !isLobby
    ? `Paused · Room: ${room}`
    : `Room: ${room}`;
  scoresEl.hidden = !hasResults;
  // Without teams, everyone has a bar instead of a place in the list.
  listEl.hidden = hasResults && teamCount === 0;
  if (hasResults) {
    // Unless it's been won already.
    const isClose = (points: number, members: number) =>
      !round?.isFinal && isMatchPoint(points, goal, members, players.length);
    const scores = teamCount > 0
      ? teams.map((points, team) => ({
        name: TEAM_NAMES[team],
        color: teamColor(team),
        points,
        gained: players.filter((p) => p.team === team)
          .reduce((sum, p) => sum + p.gained, 0),
        isClose: isClose(points, players.filter((p) => p.team === team).length),
      }))
      : players.map(({ id, name, points, gained }) => ({
        name: id === game.id && !isShared ? `${name} (you)` : name,
        color: cssColor(id),
        points,
        gained,
        isClose: isClose(points, 1),
      }));
    scoresEl.replaceChildren(...scoreBars(scores, goal, isOver && !hasSlid));
    hasSlid = true;
  }
  listEl.replaceChildren(...players.map((player) => {
    const { id, name, isBot, isGuest, device, team, points, gained } = player;
    const row = document.createElement("li");
    const label = document.createElement("span");
    const notes = [id === game.id && "you", id === host && "host"]
      .filter(Boolean).join(", ");
    label.textContent = notes ? `${name} (${notes})` : name;
    row.append(playerDot(id), label);
    if (
      isLobby && team !== null && (id === game.id || isGuest || isBot && isHost)
    ) {
      row.append(teamPicker(id, name, team, teamCount));
    }
    if (!isLobby) row.append(pointsWithGain(points, hasResults ? gained : 0));
    if (device !== null && !hasResults) {
      const change = document.createElement("button");
      change.type = "button";
      change.className = "device";
      change.textContent = device;
      change.title = "Change what they play with";
      change.ariaLabel = `${name} plays with: ${device}. Change`;
      change.addEventListener("click", () => {
        devices.next(id);
        letGo();
      });
      row.append(change);
    }
    if ((isGuest || isBot && isHost) && !hasResults) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.ariaLabel = `Remove ${name}`;
      remove.addEventListener("click", () => {
        if (isGuest) send({ type: "removeGuest", id });
        else change({ type: "removeBot", id });
        letGo();
      });
      row.append(remove);
    }
    return row;
  }));
  addEl.hidden = !isHost || hasResults;
  if (document.activeElement !== goalEl) goalEl.value = String(goal);
  if (document.activeElement !== suddenEl) {
    suddenEl.value = String(rounds.suddenDeath);
  }
  for (const [rule, input] of RULE_INPUTS) {
    if (document.activeElement !== input) input.value = String(rules[rule]);
  }
  mirrorEl.checked = isMirrored();
  nightEl.checked = isNight();
  endWallsEl.checked = endWalls;
  icyEl.checked = icy;
  showTracks(track, icy, isHost);
  deathMissilesEl.checked = deathMissiles;
  // So that nothing hidden comes as a surprise.
  const mode = modeOf({
    ...{ banned, deathMissiles, rules, cars: players.length },
    suddenDeath: rounds.suddenDeath,
  });
  botIds = players.filter((p) => p.isBot).map((p) => p.id);
  modeButtons.forEach((button, i) => {
    button.ariaPressed = String(MODES[i] === mode);
  });
  advancedEl.textContent = isAdvanced ? "Advanced ▴" : "Advanced ▾";
  advancedEl.title = isAdvanced ? "Hide these options" : "All of the options";
  advancedEl.ariaPressed = String(mode === null);
  advancedEl.ariaExpanded = String(isAdvanced);
  weaponBoxes.forEach((box, i) =>
    box.checked = !banned.includes(WEAPON_NAMES[i])
  );
  allWeaponsEl.textContent = banned.length === 0 ? "Select none" : "Select all";
  countButtons.forEach((button, i) => {
    button.ariaPressed = String(TEAM_COUNTS[i] === teamCount);
  });
  difficultyButtons.forEach((button, i) => {
    button.ariaPressed = String(DIFFICULTIES[i] === difficulty);
  });
  // It's remembered until there are bots again.
  difficultyEl.parentElement!.hidden = !players.some((p) => p.isBot);
  addEl.disabled = players.length >= MAX_PLAYERS;
  addGuestEl.hidden = hasResults;
  // They can take a bot's place.
  addGuestEl.disabled = locals.length > MAX_GUESTS ||
    players.filter((p) => !p.isBot).length >= MAX_PLAYERS;
  startEl.hidden = !isHost || !(isLobby || isFinished);
  startEl.textContent = isFinished ? "Play again" : "Start";
  backEl.hidden = !isHost || isLobby;
  closeEl.hidden = isLobby || isFinished;
  watchEl.hidden = !isLobby;
  watchEl.textContent = players.filter((p) => p.isBot).length === 1
    ? "Watch the bot"
    : "Watch the bots";
  // The next round starts by itself.
  buttonsEl.hidden = hasResults && !isFinished;
  const hostName = players.find((p) => p.id === host)?.name ?? "the host";
  noteEl.textContent = hasResults && !isFinished
    ? round?.isFinal ? "" : resultsNote(rounds)
    : isFinished
    ? isHost ? "" : `Waiting for ${hostName} to play again.`
    : !isLobby
    ? isHost
      ? "New players join in from the next round. To change anything else, go back to the lobby."
      : ""
    : !isHost
    ? `${
      (track === "wharf" && endWalls ? "Walled ends. " : "") +
      settingsText(goal, rounds.suddenDeath, rules, options) +
      (isNight() && track !== ALWAYS_NIGHT ? " Night mode." : "") +
      (deathMissiles ? "" : " No revenge missiles.") +
      (difficulty === USUAL_DIFFICULTY || !players.some((p) => p.isBot)
        ? ""
        : ` Bots: ${DIFFICULTY_NAMES[difficulty].toLowerCase()}.`)
    } Waiting for ${hostName} to start the game.`
    : players.length < 2
    ? "On your own, you can only practise."
    : teamCount > 0 && new Set(players.map((p) => p.team)).size < 2
    ? "With everyone on one team, you can only practise."
    : "";
  if (isLobby && !wasLobby && isHost) startEl.focus();
}
