/**
 * Lap times for someone who practises alone, and in the lobby the best ones for
 * the chosen track.
 */
import { type BestLap, type Laps, lapText } from "../shared/laps.ts";
import type { Snapshot } from "../shared/protocol.ts";

const SPOILED: Record<NonNullable<Laps["spoiled"]>, string> = {
  off: "off the road",
  back: "wrong way",
  weapon: "weapon used",
};

const el = (id: string) => document.getElementById(id)!;
const lapsEl = el("laps");
const bestEl = el("best-laps");
const listEl = el("best-laps-list");
/** What the list shows, to only change it when needed. */
let shown = "[]";

const timeOr = (ticks: number | null) => ticks === null ? "–" : lapText(ticks);

function textOf({ current, spoiled, last, best, record, isSaved }: Laps) {
  const now = current !== null
    ? lapText(current, 1)
    : spoiled
    ? `– (${SPOILED[spoiled]})`
    : "–";
  return [
    `Lap ${now}`,
    `Last ${timeOr(last)}`,
    `Best ${timeOr(best)}`,
    !isSaved
      ? "Not saved: car size changed"
      : record && `Record ${lapText(record.ticks)} · ${record.name}`,
  ].filter(Boolean).join("\n");
}

/** Given the latest from the server, or null without a game. */
export function showLaps(snapshot: Snapshot | null) {
  const laps = snapshot?.laps ?? null;
  lapsEl.hidden = !laps;
  const text = laps ? textOf(laps) : "";
  if (lapsEl.textContent !== text) lapsEl.textContent = text;
  showBest(snapshot?.bestLaps ?? []);
}

function showBest(laps: BestLap[]) {
  const now = JSON.stringify(laps);
  if (now === shown) return;
  shown = now;
  bestEl.hidden = laps.length === 0;
  listEl.replaceChildren(...laps.map(({ name, ticks, date }) => {
    const row = document.createElement("li");
    const nameEl = document.createElement("span");
    // Names come from other players, so never treat them as HTML.
    nameEl.textContent = name;
    row.append(nameEl, lapText(ticks));
    row.title = date;
    return row;
  }));
}
