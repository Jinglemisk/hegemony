import type { Shot } from "./opening";
import { createScene } from "./scene";
import type { MapScene } from "./scene";

/**
 * The one 3D world the page draws: its canvas, under everything, and the scene on it. The
 * lobby's islands and the game's are the same picture, and the shot between them has no
 * second renderer to wait for, so the world is made once, on first need, and lives as long
 * as the page. A stage (the lobby's, the game's) comes and goes over it: it lays its board,
 * runs its own draw loop and takes nothing down but that.
 */
type World = {
  canvas: HTMLCanvasElement;
  scene: MapScene;
  /** Compile the shaders and warm the scene up: the heavy work, done once. */
  ready(): Promise<void>;
  /** The shot from the lobby into the game, while it runs. */
  shot: Shot | null;
};

let world: World | null = null;

export function theWorld(): World {
  if (world) return world;
  const canvas = document.createElement("canvas");
  canvas.className = "world";
  canvas.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas);
  const scene = createScene(canvas);
  // Without a GPU the page's fade stands in for the shot (opening.css).
  if (scene.software) canvas.dataset.still = "";
  let prepared: Promise<void> | null = null;
  world = {
    canvas,
    scene,
    shot: null,
    ready: () =>
      (prepared ??= scene.prepare().then(() => {
        canvas.dataset.ready = "";
      })),
  };
  return world;
}

import.meta.hot?.dispose(() => {
  world?.scene.dispose();
  world?.canvas.remove();
});
