import { assert, assertEquals } from "@std/assert";
import { Game } from "../server/game.ts";
import { mostPoints } from "../shared/scoring.ts";
import type { Music } from "./music.ts";
import { MENU_THEME } from "./score.ts";
import {
  intensityFor,
  isWin,
  moodFor,
  type Scene,
  updateSoundtrack,
} from "./soundtrack.ts";

const GOAL = 10;

function sceneOf(cars: number): Scene {
  const game = new Game({ botsOnly: true });
  for (let i = 0; i < cars; i++) game.addBot();
  const { racers, missiles } = game.world;
  return {
    round: { phase: "playing", winner: null },
    rounds: { number: 1, suddenDeath: 0 },
    racers,
    missiles,
    teams: [],
    goal: GOAL,
    ours: [racers[0]],
  };
}

Deno.test("the fewer cars are left, the more intense it gets", () => {
  assertEquals([8, 4, 3, 2, 1].map(intensityFor), [1, 1, 2, 3, 3]);
  const scene = sceneOf(4);
  assertEquals(moodFor(scene).intensity, 1);
  scene.racers[1].health = 0;
  assertEquals(moodFor(scene).intensity, 2);
  scene.racers[2].health = 0;
  assertEquals(moodFor(scene).intensity, 3);
});

Deno.test("the menu theme plays in the lobby, and never in a race", () => {
  const scene = sceneOf(4);
  assert(moodFor(scene).theme !== MENU_THEME);
  for (const phase of ["lobby", "finished"] as const) {
    const round = { phase, winner: null };
    assertEquals(moodFor({ ...scene, round }).theme, MENU_THEME);
  }
  assertEquals(moodFor({ ...scene, round: null }).theme, MENU_THEME);
});

Deno.test("only missiles for us sound the alarm, unless we only watch", () => {
  const scene = sceneOf(4);
  const [us, them, launcher] = scene.racers;
  assert(!moodFor(scene).isAirstrike);
  launcher.launching = 1;
  launcher.target = them.id;
  assert(!moodFor(scene).isAirstrike);
  assert(moodFor({ ...scene, ours: [] }).isAirstrike);
  launcher.target = us.id;
  assert(moodFor(scene).isAirstrike);
  us.health = 0;
  assert(!moodFor(scene).isAirstrike);
});

Deno.test("match point is when anyone could win the game", () => {
  const scene = sceneOf(4);
  assert(!moodFor(scene).isMatchPoint);
  scene.racers[3].points = GOAL - mostPoints(1, 4);
  assert(moodFor(scene).isMatchPoint);
  assert(!moodFor({ ...scene, goal: 0 }).isMatchPoint);
});

Deno.test("we win if any of ours does, or our team", () => {
  const { racers: [us, them] } = sceneOf(2);
  const over = { phase: "over" as const, winner: null };
  assert(isWin({ ...over, winner: us.id }, [us]));
  assert(!isWin({ ...over, winner: them.id }, [us]));
  assert(!isWin(over, [us]));
  assert(isWin({ ...over, winner: them.id }, []));
  us.team = 1;
  assert(isWin({ ...over, winningTeam: 1 }, [us]));
  assert(!isWin({ ...over, winningTeam: 0 }, [us]));
});

Deno.test("there's one sting at the end of a round", () => {
  const stings: boolean[] = [];
  const music = {
    start() {},
    setIntensity() {},
    airstrike() {},
    matchPoint() {},
    roundWin: (won: boolean) => stings.push(won),
  } as unknown as Music;
  const scene = sceneOf(2);
  const over: Scene = {
    ...scene,
    round: { phase: "over", winner: scene.racers[0].id },
  };
  updateSoundtrack(music, over);
  assertEquals(stings, [], "it was over before we joined");
  updateSoundtrack(music, scene);
  updateSoundtrack(music, over);
  updateSoundtrack(music, over);
  assertEquals(stings, [true]);
});
