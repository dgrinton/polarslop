import type { Round } from "../shared/protocol.ts";
import { DT } from "../shared/sim.ts";
import { BLIND_FADE_TICKS, type Weapon, WEAPONS } from "../shared/weapons.ts";
import {
  behindLeader,
  isAlive,
  MAX_HEALTH,
  MAX_IN_VIEW,
  type Racer,
} from "../shared/world.ts";
import { offScreen } from "./camera.ts";
import type { Prediction } from "./prediction.ts";
import { CAR_COLORS } from "./scene.ts";

const COLOR_NAMES = [
  "Blue",
  "Red",
  "Yellow",
  "Green",
  "Purple",
  "Orange",
  "Teal",
  "Pink",
];
const WEAPON_LABELS: Record<Weapon, string> = {
  mortar: "Mortar",
  machinegun: "Machine gun",
  flamethrower: "Flamethrower (fires backwards)",
  oil: "Oil slick",
  flashbang: "Flashbang (blinds you too)",
  shotgun: "Shotgun (all four sides)",
  mine: "Mine (dropped behind)",
};
const GO_SECONDS = 1;
const LEFT_BEHIND = "Too far behind!";

const el = (id: string) => document.getElementById(id)!;
const speedEl = el("speed");
const statusEl = el("status");
const bannerEl = el("banner");
const healthEl = el("health");
const weaponEl = el("weapon");
const flashEl = el("flash");
const reloadEl = el("reload");
const barsEl = el("bars");
const pointerEl = el("pointer");
const sandboxHelpEl = el("sandbox-help");

let goUntil = 0;

function banner(game: Prediction, round: Round) {
  const { me, world } = game;
  if (round.phase === "over") {
    if (round.winner === null) return "Nobody wins";
    return round.winner === game.id
      ? "You win!"
      : `${COLOR_NAMES[round.winner]} wins`;
  }
  if (round.phase === "waiting") return me && !isAlive(me) ? "Respawning" : "";
  if (world.locked > 0) {
    goUntil = performance.now() + GO_SECONDS * 1000;
    return String(Math.ceil(world.locked * DT));
  }
  if (me && !isAlive(me)) return "You're out";
  if (me && behindLeader(world, me) > MAX_IN_VIEW) {
    return LEFT_BEHIND;
  }
  return performance.now() < goUntil ? "GO!" : "";
}

const cssColor = (id: number) =>
  `#${CAR_COLORS[id].toString(16).padStart(6, "0")}`;

/** Everything that changes from frame to frame. */
export function updateHud(
  game: Prediction | null,
  round: Round | null,
  alpha: number,
) {
  const me = game?.me;
  const text = game && round ? banner(game, round) : "";
  if (bannerEl.textContent !== text) bannerEl.textContent = text;
  bannerEl.classList.toggle("warning", text === LEFT_BEHIND);
  barsEl.hidden = speedEl.hidden = !me || !isAlive(me);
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
  const { vx, vz } = me.car;
  speedEl.textContent = `${Math.round(Math.hypot(vx, vz) * 3.6)} km/h`;
  healthEl.style.width = `${me.health / MAX_HEALTH * 100}%`;
  showWeapon(me);
}

function showWeapon({ weapon, ammo, reload }: Racer) {
  weaponEl.textContent = weapon
    ? `${WEAPON_LABELS[weapon]} · ${ammoText(weapon, ammo)}`
    : "No weapon";
  const full = weapon ? WEAPONS[weapon].reload : 0;
  const ready = !weapon ? 0 : full ? Math.max(0, 1 - reload / full) : 1;
  reloadEl.style.width = `${ready * 100}%`;
}

/** Shots left, or for the flamethrower, percent of fuel. */
function ammoText(weapon: Weapon, ammo: number) {
  return weapon === "flamethrower"
    ? `${Math.ceil(ammo / WEAPONS[weapon].ammo * 100)}%`
    : String(ammo);
}

/** Player list and connection. Cheap enough for a few times a second. */
export function updateStatus(game: Prediction | null, serverFull: boolean) {
  if (!game) {
    statusEl.textContent = serverFull ? "Game is full, waiting" : "Connecting…";
    return;
  }
  const delay = Math.round(game.pending.length * DT * 1000);
  const rows = game.racers.map((r) => {
    const row = document.createElement("div");
    const dot = document.createElement("i");
    dot.style.background = cssColor(r.id);
    const you = r.id === game.id ? " (you)" : "";
    const wins = `${r.wins} ${r.wins === 1 ? "win" : "wins"}`;
    row.append(
      dot,
      `${COLOR_NAMES[r.id]}${you} · ${Math.ceil(r.health)} hp · ${wins}`,
    );
    row.classList.toggle("out", !isAlive(r));
    return row;
  });
  statusEl.replaceChildren(`${delay} ms delay`, ...rows);
}
