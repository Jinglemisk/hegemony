// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createInitialState } from "../../../game/state";

import { viewOf } from "./camera";
import type { View } from "./camera";
import { createOpening } from "./opening";
import type { BoardShape } from "./mapModel";
import { shapeKey } from "./mapModel";

/**
 * The shot's order, with the scene left out (it needs a GPU): the game is told to mount
 * once the board is hidden, and the picture is given over exactly once, whether the shot
 * is watched, skipped or cut. And the board standing is the last one dealt.
 */

const scene = vi.hoisted(() => ({
  software: false,
  laid: [] as string[],
  views: [] as unknown[],
  risen: 0,
  cleared: 0,
  setShape: (shape: BoardShape) => void scene.laid.push(shape.key),
  setView: (view: unknown) => void scene.views.push(view),
  setRise: (k: number) => void (scene.risen = k),
  setLayout: () => false,
  setTileColours: () => undefined,
  setOwnerRings: () => void scene.cleared++,
  setBorders: () => void scene.cleared++,
  setMarks: () => void scene.cleared++,
  setTint: () => void scene.cleared++,
  react: () => void scene.cleared++,
  applyLayers: () => undefined,
  resize: () => undefined,
  animate: () => undefined,
  rest: () => undefined,
  render: () => undefined,
  coarsenClouds: () => undefined,
}));
const world = vi.hoisted(() => ({
  shot: null as null | { land(view: unknown, release: () => void): void },
  canvas: { animate: () => undefined },
  scene: null as unknown,
  ready: () => Promise.resolve(),
}));
vi.mock("./world", () => ({ theWorld: () => world }));

let frames: FrameRequestCallback[] = [];
let now = 0;
/** Run the loop for some seconds, a 60th at a time. */
const run = (seconds: number) => {
  for (let i = 0; i < seconds * 60; i++) {
    now += 1000 / 60;
    for (const frame of frames.splice(0)) frame(now);
  }
};
const board = (seed: number) => createInitialState(seed, undefined, "continental");
const landing: View = viewOf(
  { tx: 0, ty: 0, z: 50, rot: 0 },
  { W: 1440, H: 900, cx: 700, cy: 450, zFit: 50 },
);

let reduced = false;
beforeEach(() => {
  world.scene = scene;
  world.shot = null;
  reduced = scene.software = false;
  scene.laid = [];
  scene.cleared = 0;
  frames = [];
  now = 1000;
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => frames.push(frame));
  vi.stubGlobal("cancelAnimationFrame", () => (frames = []));
  vi.stubGlobal("matchMedia", () => ({
    get matches() {
      return reduced;
    },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function open() {
  const room = document.createElement("div");
  room.getBoundingClientRect = () => new DOMRect(480, 150, 600, 600);
  const opening = createOpening(room);
  opening.setBoard(board(1));
  await Promise.resolve();
  await Promise.resolve();
  const told: string[] = [];
  const cues = {
    onCovered: () => told.push("covered"),
    onSighted: () => told.push("sighted"),
    onLanded: () => told.push("landed"),
  };
  return { opening, told, cues };
}

it("ends on the last board of a run of fast deals", async () => {
  const { opening } = await open();
  run(2);
  expect(scene.risen).toBe(1);
  for (let seed = 2; seed <= 9; seed++) {
    opening.setBoard(board(seed));
    run(0.1);
  }
  run(4);
  expect(scene.risen).toBe(1);
  expect(scene.laid.at(-1)).toBe(shapeKey(board(9).board.tiles));
  // The boards passed over on the way were never laid.
  expect(scene.laid.length).toBeLessThan(5);
  opening.dispose();
});

it("hides the board, waits for the game, then lands on its view and lets go once", async () => {
  const { opening, told, cues } = await open();
  run(2);
  opening.begin(cues);
  run(6);
  // The game has not said where to land: the clouds hold.
  expect(told).toEqual(["covered"]);
  const release = vi.fn();
  world.shot!.land(landing, release);
  run(1);
  expect(release).not.toHaveBeenCalled();
  run(2);
  expect(told).toEqual(["covered", "sighted", "landed"]);
  expect(release).toHaveBeenCalledOnce();
  expect(world.shot).toBeNull();
  const { z, rot, phi } = scene.views.at(-1) as View;
  expect(z / landing.z).toBeCloseTo(1, 2);
  expect(rot).toBeCloseTo(landing.rot, 2);
  expect(phi).toBeCloseTo(landing.phi, 2);
  opening.dispose();
});

it("skipped, still mounts the game and lands in it", async () => {
  const { opening, told, cues } = await open();
  run(2);
  opening.begin(cues);
  run(0.6);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: " " }));
  run(0.2);
  expect(told).toEqual(["covered"]);
  const release = vi.fn();
  world.shot!.land(landing, release);
  run(0.5);
  expect(told).toEqual(["covered", "sighted", "landed"]);
  expect(release).toHaveBeenCalledOnce();
  opening.dispose();
});

it("cuts behind the page's fade where nothing moves", async () => {
  reduced = true;
  const { opening, told, cues } = await open();
  run(0.1);
  expect(scene.risen).toBe(1);
  vi.useFakeTimers();
  opening.begin(cues);
  expect(told).toEqual([]);
  vi.runAllTimers();
  expect(told).toEqual(["covered"]);
  world.shot!.land(landing, () => undefined);
  expect(told).toEqual(["covered", "sighted", "landed"]);
  opening.dispose();
});

it("clears match-only 3D overlays when laying a lobby board", async () => {
  const { opening } = await open();
  expect(scene.cleared).toBeGreaterThanOrEqual(5);
  opening.dispose();
});
