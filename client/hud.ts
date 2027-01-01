import type { Round } from "../shared/protocol.ts";
import { isMatchPoint, isSuddenDeath, type Rounds } from "../shared/scoring.ts";
import { DT, isStranded } from "../shared/sim.ts";
import { hasMissile, LOCK_TICKS } from "../shared/missiles.ts";
import {
  BLIND_FADE_TICKS,
  CHARGE_TICKS,
  type Weapon,
  WEAPONS,
} from "../shared/weapons.ts";
import {
  COUNT_TICKS,
  isAlive,
  MAX_HEALTH,
  type Racer,
  type Watcher,
  type World,
} from "../shared/world.ts";
import { offScreen } from "./camera.ts";
import { connectedPads } from "./gamepad.ts";
import type { Prediction } from "./prediction.ts";
import { isTouch } from "./touch.ts";
import { cssColor, playerDot, TEAM_NAMES, teamColor } from "./colors.ts";

export const WEAPON_LABELS: Record<Weapon, string> = {
  mortar: "Mortar",
  machinegun: "Machine gun",
  flamethrower: "Flamethrower (fires backwards)",
  oil: "Oil slick",
  flashbang: "Flashbang (blinds you too)",
  shotgun: "Shotgun (all four sides)",
  mine: "Mine (dropped behind)",
  laser: "Laser cannon (hold fire to charge)",
  quadcopter: "Quadcopter (fire to jump)",
  fave: "Fave (fire to send it at the leader)",
  snake: "Giant snake (goes after whoever is ahead)",
  blink: "Blink (teleports you forwards)",
  bomb: "Bomb (touch another car to pass it on)",
  ball: "Iron ball (rolls along behind you)",
};
const GO_SECONDS = 1;
const STRANDED =
  "Upside down! Hope that something hits you, or outlast the others";
const STRANDED_MORTAR =
  "Upside down! Fire the mortar, and it might flip you back over";
/** The car revs by itself, so that needs some explaining. */
const BOOST_HINT = "Hold Brake, and let go at GO for a boost";
export const SUDDEN_DEATH = "Sudden death: nobody loses points";

const el = (id: string) => document.getElementById(id)!;
const speedEl = el("speed");
const statusEl = el("status");
const bannerEl = el("banner");
const flashEl = el("flash");
const panelsEl = el("panels");
const hintEl = el("hint");
const pointersEl = el("pointers");
const fireEl = el("touch-fire");
const padHelpEl = el("pad-help");
const sandboxHelpEl = el("sandbox-help");

let goUntil = 0;

/** For the end of a round, or the game. */
export function winnerText(
  { id, me, racers, locals }: Prediction,
  round: Round,
) {
  // There's no "you" with several people looking.
  const isShared = locals.length > 1;
  const what = round.isFinal ? "the game" : "the round";
  if (round.winningTeam !== undefined) {
    return round.winningTeam === me?.team && !isShared
      ? `Your team wins ${what}!`
      : `${TEAM_NAMES[round.winningTeam]} wins ${what}`;
  }
  if (round.winner === null) return `Nobody wins ${what}`;
  if (round.winner === id && !isShared) return `You win ${what}!`;
  const name = racers.find((r) => r.id === round.winner)?.name;
  return `${name ?? "Someone who left"} wins ${what}`;
}

/**
 * A line for each different text, that says who it's for if several of us share
 * the screen.
 */
function lines(
  { locals }: Prediction,
  racers: Racer[],
  textFor: (r: Racer) => string,
) {
  const names = new Map<string, string[]>();
  for (const r of racers) {
    const text = textFor(r);
    if (text) names.set(text, [...names.get(text) ?? [], r.name]);
  }
  return [...names].map(([text, who]) =>
    locals.length > 1 ? `${who.join(", ")}: ${text}` : text
  ).join("\n");
}

function banner(game: Prediction, round: Round) {
  const { locals, world } = game;
  // The results say who won.
  if (["lobby", "over", "finished"].includes(round.phase)) return "";
  if (world.locked > 0) {
    goUntil = performance.now() + GO_SECONDS * 1000;
    return String(Math.ceil(world.locked / COUNT_TICKS));
  }
  if (locals.length > 0 && !locals.some(isAlive)) {
    return round.phase === "waiting" ? "Respawning" : "";
  }
  return performance.now() < goUntil ? "GO!" : "";
}

/** How a missile is getting on. Empty before locking on to a car. */
function missileHint(world: World, r: Racer | Watcher) {
  if (hasMissile(world, r)) return "Missile away!";
  if (r.launching > 0) return `Launching in ${Math.ceil(r.launching / 60)}…`;
  if (r.lock >= LOCK_TICKS) return "Locked on: fire!";
  return r.lock > 0 ? "Locking on…" : "";
}

const watcherHint = ({ world }: Prediction, watcher: Watcher) =>
  missileHint(world, watcher) ||
  (isTouch()
    ? "Drag the target over a car to fire a missile at it"
    : "Hold the target over a car to fire a missile at it");

/** What a knocked-out player should do next. */
function aimingHint({ world }: Prediction, me: Racer) {
  const progress = missileHint(world, me);
  if (progress) return progress;
  if (!world.deathMissiles) return "You're out until the next round";
  if (me.cooldown > 0) {
    return `You're out. Missile ready in ${Math.ceil(me.cooldown / 60)}…`;
  }
  return isTouch() && me.owner === null
    ? "You're out. Drag the target over a car, and hold it there"
    : "You're out. Hold the target over a car (mouse, driving keys or stick)";
}

/** Who could win the game by winning this round. */
function matchPoint({ racers }: Prediction, teams: number[], goal: number) {
  const sides = teams.length === 0
    ? racers.map(({ name, points }) => ({ name, points, members: 1 }))
    : teams.map((points, team) => ({
      name: TEAM_NAMES[team],
      points,
      members: racers.filter((r) => r.team === team).length,
    }));
  const names = sides.filter(({ points, members }) =>
    isMatchPoint(points, goal, members, racers.length)
  ).map(({ name }) => name);
  return names.length > 0 ? `Match point: ${names.join(", ")}` : "";
}

/** Whose speed to show: ours, or when watching, that of a car that's alone. */
export const driverOf = ({ me, racers }: Prediction) =>
  me ?? (racers.length === 1 ? racers[0] : null);

/** Everything that changes from frame to frame. */
export function updateHud(
  game: Prediction | null,
  round: Round | null,
  alpha: number,
  teams: number[],
  goal: number,
  rounds: Rounds,
  paused: boolean,
) {
  const me = game?.me;
  const watcher = game?.world.watcher;
  const driver = game && driverOf(game);
  const locals = game?.locals ?? [];
  const isRacing = game && round && game.world.locked === 0 &&
    ["waiting", "playing"].includes(round.phase);
  const text = paused ? "Paused" : game && round ? banner(game, round) : "";
  if (bannerEl.textContent !== text) bannerEl.textContent = text;
  document.body.classList.toggle("shared", locals.length > 1);
  // Everyone's own panel says it then.
  speedEl.hidden = !driver || !isAlive(driver) || locals.length > 1;
  if (driver) {
    const { vx, vz } = driver.car;
    speedEl.textContent = `${Math.round(Math.hypot(vx, vz) * 3.6)} km/h`;
  }
  document.body.classList.toggle("aiming", !!watcher || !!me && !isAlive(me));
  fireEl.classList.toggle(
    "empty",
    !!me && isAlive(me) && !me.weapon,
  );
  const counting = game && game.world.locked > 0;
  const isPractice = round?.phase === "waiting";
  const hint = counting
    ? [
      isSuddenDeath(rounds) && SUDDEN_DEATH,
      !isPractice && matchPoint(game, teams, goal),
    ]
      .filter(Boolean).join(" · ") || (isTouch() && me ? BOOST_HINT : "")
    : isRacing
    ? watcher
      ? watcherHint(game, watcher)
      : lines(game, locals, (r) => hintFor(game, r, round))
    : "";
  if (hintEl.textContent !== hint) hintEl.textContent = hint;
  padHelpEl.hidden = connectedPads().length === 0;
  sandboxHelpEl.hidden = round?.phase !== "waiting";
  flashEl.style.opacity = String(
    Math.min(1, (game?.blind ?? 0) / BLIND_FADE_TICKS),
  );
  updatePointers(game, locals, alpha);
  showPanels(locals);
}

/** What to do for someone who's out, a bomb, or on their roof. */
function hintFor(game: Prediction, r: Racer, round: Round) {
  if (!isAlive(r)) return round.phase === "playing" ? aimingHint(game, r) : "";
  if (r.fuse > 0) {
    const left = Math.ceil(r.fuse / 60);
    return `You're a bomb! Touch another car to pass it on: ${left}`;
  }
  if (!isStranded(r.car) || r.weapon === "quadcopter") return "";
  return r.weapon === "mortar" ? STRANDED_MORTAR : STRANDED;
}

/** The first of these is in the page. The others are copies of it. */
function copies(container: HTMLElement) {
  const original = container.firstElementChild!;
  return (count: number) => {
    while (container.children.length < count) {
      container.append(original.cloneNode(true));
    }
    [...container.children].forEach((child, i) =>
      child.classList.toggle("unused", i >= count)
    );
    return [...container.children] as HTMLElement[];
  };
}
const pointersFor = copies(pointersEl);
const panelsFor = copies(panelsEl);

/** Under the edge of the screen, for each of our cars that's off it. */
function updatePointers(
  game: Prediction | null,
  locals: Racer[],
  alpha: number,
) {
  const away = locals.filter(isAlive).flatMap((r) => {
    const place = offScreen(game!.pose(r.id, alpha));
    return place ? [{ id: r.id, ...place }] : [];
  });
  const pointers = pointersFor(away.length);
  away.forEach(({ id, across, facing }, i) => {
    pointers[i].style.left = `${across * 100}%`;
    pointers[i].style.transform = `rotate(${facing}rad)`;
    pointers[i].style.fill = cssColor(id);
  });
}

/** Weapon and health of everyone playing on this computer. */
function showPanels(locals: Racer[]) {
  const isShared = locals.length > 1;
  const panels = panelsFor(locals.length);
  locals.forEach((r, i) => {
    const part = (name: string) =>
      panels[i].querySelector<HTMLElement>(`.${name}`)!;
    panels[i].classList.toggle("out", !isAlive(r));
    part("driver").textContent = isShared ? r.name : "";
    part("driver").style.borderColor = cssColor(r.id);
    part("health").style.width = `${r.health / MAX_HEALTH * 100}%`;
    const { text, ready } = weaponState(r, isShared);
    part("weapon").textContent = text;
    part("reload").style.width = `${ready * 100}%`;
  });
}

/** Without how to use it. */
export const nameOf = (weapon: Weapon) => WEAPON_LABELS[weapon].split(" (")[0];

function weaponState(
  { weapon, ammo, reload, charge }: Racer,
  isShort: boolean,
) {
  if (!weapon) return { text: "No weapon", ready: 0 };
  const label = isShort ? nameOf(weapon) : WEAPON_LABELS[weapon];
  const full = WEAPONS[weapon].reload;
  const ready = charge > 0
    ? charge / CHARGE_TICKS
    : full
    ? Math.max(0, 1 - reload / full)
    : 1;
  return { text: `${label} · ${ammoText(weapon, ammo)}`, ready };
}

/** Shots left, or percent of fuel or battery. */
function ammoText(weapon: Weapon, ammo: number) {
  return weapon === "flamethrower" || weapon === "quadcopter"
    ? `${Math.ceil(ammo / WEAPONS[weapon].ammo * 100)}%`
    : String(ammo);
}

export function countPoints(points: number) {
  const unit = Math.abs(points) === 1 ? "point" : "points";
  return `${String(points).replace("-", "−")} ${unit}`;
}

/** Player list and connection. Cheap enough for a few times a second. */
/** Which round it is, and when sudden death starts. */
export function roundText(rounds: Rounds) {
  const { number, suddenDeath } = rounds;
  if (number === 0) return "";
  if (isSuddenDeath(rounds)) return `round ${number}, sudden death`;
  return suddenDeath > 0
    ? `round ${number} of ${suddenDeath}`
    : `round ${number}`;
}

export function updateStatus(
  game: Prediction | null,
  room: string,
  full: "room" | "server" | null,
  teams: number[],
  goal: number,
  rounds: Rounds,
) {
  if (!game) {
    statusEl.textContent = full
      ? `The ${full} is full, waiting`
      : "Connecting…";
    return;
  }
  const isDemo = !game.me;
  const delay = Math.round(game.pending.length * DT * 1000);
  const target = [goal > 0 ? `first to ${goal}` : "endless", roundText(rounds)]
    .filter(Boolean).join(" · ");
  const rowOf = (r: Racer) => {
    const row = document.createElement("div");
    const you = r.id === game.id ? " (you)" : "";
    row.append(
      playerDot(r.id),
      `${r.name}${you} · ${Math.ceil(r.health)} hp · ${countPoints(r.points)}`,
    );
    row.classList.toggle("out", !isAlive(r));
    return row;
  };
  const rows = teams.length === 0
    ? game.racers.map(rowOf)
    : teams.flatMap((points, team) => {
      const heading = document.createElement("div");
      heading.className = "team";
      heading.style.borderColor = teamColor(team);
      heading.append(
        `${TEAM_NAMES[team]} · ${countPoints(points)}`,
      );
      const members = game.racers.filter((r) => r.team === team);
      return [heading, ...members.map(rowOf)];
    });
  statusEl.replaceChildren(
    isDemo
      ? game.racers.length === 1 ? "Demo · one bot" : `Demo · ${target}`
      : `Room: ${room} · ${target} · ${delay} ms delay`,
    ...rows,
  );
}
