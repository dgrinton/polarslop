/**
 * Who's in the room. It fills the screen before a game, where the host adds
 * bots and starts it. During the game it opens as a menu.
 */
import {
  type ClientMessage,
  type Round,
  TEAM_COUNTS,
} from "../shared/protocol.ts";
import { MAX_PLAYERS } from "../shared/track.ts";
import { onPress } from "./input.ts";
import type { Prediction } from "./prediction.ts";
import { cssColor, TEAM_NAMES, teamColor } from "./colors.ts";

const el = (id: string) => document.getElementById(id)!;
const lobbyEl = el("lobby");
const listEl = el("players");
const noteEl = el("lobby-note");
const openEl = el("open-lobby");
const addEl = el("add-bot") as HTMLButtonElement;
const startEl = el("start-game");
const closeEl = el("close-lobby");
const teamsEl = el("teams");
const backEl = el("back-to-lobby");

let send: (message: ClientMessage) => void = () => {};
let isLobby = false;
let isOpen = false;
/** What the list shows, to only change it when needed. */
let shown = "";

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
  send({ type: "addBot" });
  letGo();
});
// The start screen comes back, with the same room filled in.
el("leave").addEventListener("click", () => location.reload());

const countButtons = TEAM_COUNTS.map((count) => {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = count === 0 ? "None" : String(count);
  button.addEventListener("click", () => send({ type: "teams", count }));
  teamsEl.append(button);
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
  onPress("Escape", () => !isLobby && toggle());
}

export function updateLobby(
  game: Prediction | null,
  round: Round | null,
  room: string,
  host: number,
  teamCount: number,
) {
  const wasLobby = isLobby;
  isLobby = round?.phase === "lobby";
  if (wasLobby !== isLobby) isOpen = false;
  document.body.classList.toggle("in-lobby", isLobby);
  lobbyEl.hidden = !game || !(isLobby || isOpen);
  if (!game || lobbyEl.hidden) return;

  const isHost = host === game.id;
  const players = game.racers.map(({ id, name, isBot, team }) => ({
    id,
    name,
    isBot,
    team,
  }));
  const now = JSON.stringify([
    players,
    room,
    host,
    isLobby,
    game.id,
    teamCount,
  ]);
  if (now === shown) return;
  shown = now;

  el("lobby-title").textContent = `Room: ${room}`;
  listEl.replaceChildren(...players.map(({ id, name, isBot, team }) => {
    const row = document.createElement("li");
    const dot = document.createElement("i");
    dot.style.background = cssColor(id);
    const label = document.createElement("span");
    const notes = [id === game.id && "you", id === host && "host"]
      .filter(Boolean).join(", ");
    label.textContent = notes ? `${name} (${notes})` : name;
    row.append(dot, label);
    if (isLobby && team !== null && (id === game.id || isBot && isHost)) {
      row.append(teamPicker(id, name, team, teamCount));
    }
    if (isBot && isHost) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.ariaLabel = `Remove ${name}`;
      remove.addEventListener("click", () => {
        send({ type: "removeBot", id });
        letGo();
      });
      row.append(remove);
    }
    return row;
  }));
  addEl.hidden = !isHost;
  el("teams-row").hidden = !isHost || !isLobby;
  countButtons.forEach((button, i) => {
    button.ariaPressed = String(TEAM_COUNTS[i] === teamCount);
  });
  addEl.disabled = players.length >= MAX_PLAYERS;
  startEl.hidden = !isHost || !isLobby;
  backEl.hidden = !isHost || isLobby;
  closeEl.hidden = isLobby;
  const hostName = players.find((p) => p.id === host)?.name ?? "the host";
  noteEl.textContent = !isLobby
    ? isHost
      ? "New bots join in from the next round. To change teams, go back to the lobby."
      : ""
    : !isHost
    ? `Waiting for ${hostName} to start the game.`
    : players.length < 2
    ? "On your own, you can only practise."
    : teamCount > 0 && new Set(players.map((p) => p.team)).size < 2
    ? "With everyone on one team, you can only practise."
    : "";
  if (isLobby && !wasLobby && isHost) startEl.focus();
}
