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
  fromLeader,
  isAlive,
  MAX_HEALTH,
  MAX_IN_VIEW,
  type Racer,
} from "../shared/world.ts";
import { offScreen } from "./camera.ts";
import { readPads } from "./gamepad.ts";
import type { Prediction } from "./prediction.ts";
import { isTouch } from "./touch.ts";
import { cssColor, TEAM_NAMES, teamColor } from "./colors.ts";
import { playerDot, teamBadge } from "./colorblind.ts";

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
};
const GO_SECONDS = 1;
const LEFT_BEHIND = "Too far from the leader!";
const MISSILE = "Missile incoming!";
const STRANDED =
  "Upside down! Hope that something hits you, or outlast the others";
const STRANDED_MORTAR =
  "Upside down! Fire the mortar, and it might flip you back over";
/** The car revs by itself, so that needs some explaining. */
const BOOST_HINT = "Hold Brake, and let go at GO for a boost";
export const SUDDEN_DEATH = "Sudden death: nobody loses points";
const WARNINGS = [LEFT_BEHIND, MISSILE];

const el = (id: string) => document.getElementById(id)!;
const speedEl = el("speed");
const statusEl = el("status");
const bannerEl = el("banner");
const healthEl = el("health");
const weaponEl = el("weapon");
const flashEl = el("flash");
const reloadEl = el("reload");
const barsEl = el("bars");
const hintEl = el("hint");
const pointerEl = el("pointer");
const fireEl = el("touch-fire");
const padHelpEl = el("pad-help");
const sandboxHelpEl = el("sandbox-help");

let goUntil = 0;

/** For the end of a round, or the game. */
export function winnerText({ id, me, racers }: Prediction, round: Round) {
  const what = round.isFinal ? "the game" : "the round";
  if (round.winningTeam !== undefined) {
    return round.winningTeam === me?.team
      ? `Your team wins ${what}!`
      : `${TEAM_NAMES[round.winningTeam]} wins ${what}`;
  }
  if (round.winner === null) return `Nobody wins ${what}`;
  if (round.winner === id) return `You win ${what}!`;
  const name = racers.find((r) => r.id === round.winner)?.name;
  return `${name ?? "Someone who left"} wins ${what}`;
}

function banner(game: Prediction, round: Round) {
  const { me, world } = game;
  // The results say who won.
  if (["lobby", "over", "finished"].includes(round.phase)) return "";
  if (round.phase === "waiting") return me && !isAlive(me) ? "Respawning" : "";
  if (world.locked > 0) {
    goUntil = performance.now() + GO_SECONDS * 1000;
    return String(Math.ceil(world.locked / COUNT_TICKS));
  }
  if (me && !isAlive(me)) return "";
  const coming =
    world.missiles.some((m) => m.target === game.id && m.blind === 0) ||
    world.racers.some((r) => r.launching > 0 && r.target === game.id);
  if (coming) return MISSILE;
  if (me && fromLeader(world, me) > MAX_IN_VIEW) {
    return LEFT_BEHIND;
  }
  return performance.now() < goUntil ? "GO!" : "";
}

/** What a knocked-out player should do next. */
function aimingHint({ world }: Prediction, me: Racer) {
  if (hasMissile(world, me)) return "Missile away!";
  if (me.launching > 0) return `Launching in ${Math.ceil(me.launching / 60)}…`;
  if (me.cooldown > 0) {
    return `You're out. Missile ready in ${Math.ceil(me.cooldown / 60)}…`;
  }
  if (me.lock >= LOCK_TICKS) return "Locked on: fire!";
  if (me.lock > 0) return "Locking on…";
  return isTouch()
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
) {
  const me = game?.me;
  const driver = game && driverOf(game);
  const text = game && round ? banner(game, round) : "";
  if (bannerEl.textContent !== text) bannerEl.textContent = text;
  bannerEl.classList.toggle("warning", WARNINGS.includes(text));
  barsEl.hidden = !me || !isAlive(me);
  speedEl.hidden = !driver || !isAlive(driver);
  if (driver) {
    const { vx, vz } = driver.car;
    speedEl.textContent = `${Math.round(Math.hypot(vx, vz) * 3.6)} km/h`;
  }
  const aiming = game && me && !isAlive(me) && round?.phase === "playing" &&
    game.world.locked === 0;
  document.body.classList.toggle("aiming", !!me && !isAlive(me));
  fireEl.classList.toggle(
    "empty",
    !!me && isAlive(me) && !me.weapon,
  );
  const stranded = me && isAlive(me) && isStranded(me.car);
  const counting = game && round?.phase === "playing" && game.world.locked > 0;
  const hint = counting
    ? [isSuddenDeath(rounds) && SUDDEN_DEATH, matchPoint(game, teams, goal)]
      .filter(Boolean).join(" · ") || (isTouch() && me ? BOOST_HINT : "")
    : aiming
    ? aimingHint(game, me)
    : stranded
    ? me.weapon === "mortar"
      ? STRANDED_MORTAR
      : me.weapon === "quadcopter"
      ? ""
      : STRANDED
    : "";
  if (hintEl.textContent !== hint) hintEl.textContent = hint;
  padHelpEl.hidden = readPads().length === 0;
  sandboxHelpEl.hidden = round?.phase !== "waiting";
  flashEl.style.opacity = String(
    Math.min(1, (me?.blind ?? 0) / BLIND_FADE_TICKS),
  );
  const away = game && me && isAlive(me)
    ? offScreen(game.pose(me.id, alpha))
    : null;
  pointerEl.style.display = away ? "" : "none";
  if (!me) return;
  if (away) {
    pointerEl.style.left = `${away.across * 100}%`;
    pointerEl.style.transform = `rotate(${away.facing}rad)`;
    pointerEl.style.fill = cssColor(me.id);
  }
  healthEl.style.width = `${me.health / MAX_HEALTH * 100}%`;
  showWeapon(me);
}

function showWeapon({ weapon, ammo, reload, charge }: Racer) {
  weaponEl.textContent = weapon
    ? `${WEAPON_LABELS[weapon]} · ${ammoText(weapon, ammo)}`
    : "No weapon";
  const full = weapon ? WEAPONS[weapon].reload : 0;
  const ready = !weapon
    ? 0
    : charge > 0
    ? charge / CHARGE_TICKS
    : full
    ? Math.max(0, 1 - reload / full)
    : 1;
  reloadEl.style.width = `${ready * 100}%`;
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
      playerDot(r),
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
        ...teamBadge(team),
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
