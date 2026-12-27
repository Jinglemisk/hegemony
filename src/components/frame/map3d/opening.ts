import type { BoardLayout, HegemonyState } from "../../../game/types";
import { settlementNames } from "../../../ui/settlementNames";
import { H_TILE, R_TOP, bandAlphas, clamp, project, smooth, viewOf } from "./camera";
import type { View } from "./camera";
import type { Clouds } from "./clouds";
import { decorSteps, layoutMap } from "./layout";
import { boardShape, mapModel, shapeKey } from "./mapModel";
import type { BoardShape, MapModel } from "./mapModel";
import { landColour } from "./palette";
import { tileRise } from "./rise";
import { coastSteps } from "./sea";
import { theWorld } from "./world";

/**
 * The opening: the lobby's islands, and the one shot that takes the player from them into
 * the game. In the lobby it lays the board the seed deals, sinks the last one and raises
 * the next, under a camera that never quite holds still. As the game begins, clouds close
 * over the board and the camera falls through them to the view the game opens on; the
 * game's own map (runtime.ts) is laid under the thick of them and takes the picture over
 * on the last frame. All of it is one scene and one draw loop at a time (world.ts).
 *
 * Under reduced motion, or without a GPU, nothing here moves: a new board simply shows,
 * and the page's own fade (opening.css) covers the cut into the game.
 */

/** What the game's map sees of the shot: the view it is to end on, and who to call then. */
export type Shot = { land(view: View, release: () => void): void };

export type OpeningCues = {
  /** The clouds (or the fade) hide the board whole: what is slow to mount mounts now. */
  onCovered: () => void;
  /** The islands are back in sight and the camera is slowing: the game's panels arrive. */
  onSighted: () => void;
  /** The camera is still and the picture is the game's. */
  onLanded: () => void;
};

const DEG = Math.PI / 180;
const HEX_W = Math.sqrt(3) * R_TOP;
/** A still camera's frame, as the game's map draws it: 30 a second. */
const IDLE_MS = 1000 / 30 - 4;
/** A frame of the shot this long has missed one of a 60 Hz screen's. */
const LATE_MS = 25;

/** Seconds an old board takes to go under, and a new one to stand. */
const SINK = 0.3;
const RAISE = 1.4;
/** The part of a frame a board may take to be worked out in, in ms. */
const SLICE_MS = 5;

/** The shot's parts, in seconds: the clouds close in, hide the board, and let it go. */
const CLOSE = 1.15;
const HIDE = 0.2;
const FALL = 2;
/** The fall is over once what is left of it would move nothing on screen by a pixel. */
const SETTLED = 0.0012;
/** How far into the fall the game's panels come in. */
const SIGHT = 0.5;
/** How much faster a skipped shot runs, and how soon it can be skipped: a double click on
 *  Begin is not a skip. */
const SKIP_RATE = 6;
const SKIP_AFTER = 0.45;
/** The page's fade where nothing moves, to its darkest (opening.css). */
const FADE_MS = 240;

/** The shadows of a few clouds cross the lobby's sea: how dark, and how many. */
const IDLE_SHADE = 0.16;
const IDLE_SHADOW = 0.5;

/** The lobby's camera leans further over than the game's: the islands stand up. */
const LEAN = 41 * DEG;

/** Half the width each board is framed at, in world units: fixed per board, so one seed's
 *  islands are never larger than another's. The Archipelago's keep within six hexes of the
 *  middle (its generator's map radius). */
const SPAN: Record<BoardLayout, number> = { archipelago: 11.2, continental: 6.5, scenario: 6.5 };

type Board = { key: string; shape: BoardShape; model: MapModel; seed: number; span: number };

/** The tiles that carry a badge: all but the Oracle, which is never settled. */
export const badgeTiles = (model: MapModel) =>
  model.tiles.filter((tile) => tile.terrain !== "oracle");

const easeFall = (k: number) => 1 - (1 - k) ** 3.4;
const outCubic = (k: number) => 1 - (1 - k) ** 3;
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** A badge over the lobby's board: a tile's, or a good's on its raft. */
type Label = { el: HTMLElement; x: number; y: number; h: number };
/** A badge's size beside its hex's drawn width, and its bounds in the panels' px: a little
 *  under the game's small plates, since the Archipelago is framed smaller here. */
const BADGE = { share: 0.24, least: 10.5, most: 24 };

/** `room`: the element the board is framed in, between the lobby's panels. `onLaid` hears
 *  of each board as it goes down, still under the sea: its badges are due. */
export function createOpening(room: HTMLElement, onLaid?: (model: MapModel) => void) {
  const world = theWorld();
  const { scene } = world;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const still = () => reduceMotion.matches || scene.software;

  let live = true;
  let ready = false;
  let raf = 0;
  let last = 0;
  let time = 0;
  const kick = () => {
    if (!raf && live) raf = requestAnimationFrame(draw);
  };

  // ---- the lobby's view ---------------------------------------------------------------
  let W = 0;
  let H = 0;
  let box = { x: 0, y: 0, w: 1, h: 1 };
  /** Screen px to one of the panels'. */
  let k = 1;
  let span = 0;
  const measure = () => {
    const r = room.getBoundingClientRect();
    if (!r.width || !r.height) return;
    W = window.innerWidth;
    H = window.innerHeight;
    box = { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
    k = r.width / (room.offsetWidth || r.width);
    scene.resize(W, H);
    kick();
  };
  function lobbyView(push = 0, lean = 0): View {
    const sway = still() ? 0 : 1;
    const tilt = LEAN + lean + sway * 1.6 * DEG * Math.sin(time * 0.13);
    const rot = sway * 3.2 * DEG * Math.sin(time * 0.1);
    const z = Math.min(box.w / (2 * span), box.h / (2 * span * Math.cos(tilt) * 1.08));
    // Leaned over, the near half of the board is drawn taller than the far: the middle of
    // what is drawn sits in the middle of the room.
    const room = viewOf({ tx: 0, ty: 0, z, rot: 0 }, { W, H, cx: 0, cy: 0, zFit: z }, tilt);
    const far = project(room, 0, -0.92 * span, 0.6).y;
    const near = project(room, 0, 0.92 * span, 0).y;
    const cam = { tx: 0, ty: 0, z: z * Math.exp(push), rot };
    return viewOf(cam, { W, H, cx: box.x, cy: box.y - (far + near) / 2, zFit: z }, tilt);
  }

  // ---- the board: the one laid, and the one to come ---------------------------------------
  let next: Board | null = null;
  let laid: Board | null = null;
  let work: Generator<void, void> | null = null;
  /** What laying a board needs worked out first, in steps of a ms or two. */
  function* workOut(board: Board): Generator<void, void> {
    yield* coastSteps(board.shape);
    yield* decorSteps(board.model.tiles, board.seed);
  }
  /** 0 under the sea, 1 standing. */
  let risen = 0;

  /** Raise the board this far, with all the land has close in, and the sea's life once the
   *  land is up. */
  const raise = (k: number) => {
    risen = k;
    scene.setRise(k);
    scene.applyLayers({ ...bandAlphas(1).layers, lifeAmb: smooth(0.8, 1, k) }, true);
  };
  function lay(board: Board) {
    scene.setShape(board.shape);
    scene.setLayout(layoutMap(board.model, board.seed), false);
    scene.setTileColours(
      board.shape.cells.map((cell) => landColour(cell.terrain)),
      board.shape.cells.map(() => 0),
    );
    // Clear match-only overlays left behind when returning from an active board.
    scene.setOwnerRings?.([]);
    scene.setBorders?.([]);
    scene.setMarks?.({ candidates: [], reach: [], framed: [], selected: null, focus: null });
    scene.setTint?.(0);
    scene.react?.(1);
    laid = board;
    work = null;
    onLaid?.(board.model);
  }
  /** Move the deal on by a frame: the last board goes under while the next is worked out,
   *  and the next comes up. A newer deal takes over at any point. */
  function deal(dt: number) {
    if (next && next !== laid) {
      work ??= workOut(next);
      const until = performance.now() + SLICE_MS;
      let done = false;
      while (!done && performance.now() < until) done = work.next().done ?? false;
      raise(Math.max(0, risen - dt / SINK));
      if (done && risen === 0) lay(next);
    } else if (risen < 1) raise(Math.min(1, risen + dt / RAISE));
  }
  /** The board dealt last, standing, at once. */
  function finishDeal() {
    if (next && next !== laid) lay(next);
    if (risen < 1) raise(1);
  }

  // ---- the badges: what each tile makes and its slots, and the goods ----------------------
  let labels: { of: MapModel; layer: HTMLElement; all: Label[] } | null = null;
  /** Each badge on its tile as drawn now, there once its tile is up. */
  function placeLabels(view: View) {
    if (!labels || labels.of !== laid?.model) return;
    const hex = (HEX_W * box.w) / (2 * span) / k;
    const size = clamp(BADGE.share * hex, BADGE.least, BADGE.most);
    labels.layer.style.fontSize = `${size.toFixed(1)}px`;
    for (const { el, x, y, h } of labels.all) {
      const up = tileRise(risen, Math.hypot(x, y) / laid.shape.reach);
      el.style.opacity = smooth(0.5, 0.9, up).toFixed(2);
      if (up === 0) continue;
      const at = project(view, x, y, h);
      const left = (at.x - box.x + box.w / 2) / k;
      const top = (at.y - box.y + box.h / 2) / k;
      el.style.translate = `${left.toFixed(1)}px ${top.toFixed(1)}px`;
    }
  }

  // ---- the shot -------------------------------------------------------------------------
  type Flight = {
    cues: OpeningCues;
    /** A shot once begun is flown, whatever the motion setting turns to; else it is cut. */
    flies: boolean;
    at: number;
    rate: number;
    /** When the board was hidden, and when the fall began. */
    hidden: number | null;
    falling: number | null;
    sighted: boolean;
    /** Frames that came late since the clouds were last made cheaper. */
    late: number;
  };
  let flight: Flight | null = null;
  let landing: { view: View; release: () => void } | null = null;
  const clouds: Clouds = {
    foot: -24,
    tall: 10,
    cover: 0,
    ring: 0,
    veil: 0,
    shade: IDLE_SHADE,
    shadow: IDLE_SHADOW,
    wind: 0,
    drop: 0,
  };

  /** Move the shot on by a frame: the view it has now, and the clouds before it. */
  function fly(f: Flight, dt: number): View {
    f.at += dt * f.rate;
    const a = clamp(f.at / CLOSE, 0, 1);
    clouds.wind += dt * f.rate * 2;
    clouds.drop -= dt * f.rate * lerp(0, 16, a * a);
    if (f.falling === null) {
      clouds.foot = lerp(-24, -8, a ** 2.4);
      clouds.cover = lerp(0.12, 0.8, a ** 1.2);
      clouds.ring = 0.9 * (1 - a);
      clouds.veil = smooth(0.76, 1, a);
      clouds.shade = lerp(IDLE_SHADE, 0.28, smooth(0, 0.6, a));
      clouds.shadow = lerp(IDLE_SHADOW, 0.95, a);
      if (a >= 1 && f.hidden === null) {
        f.hidden = f.at;
        finishDeal();
        f.cues.onCovered();
      }
      if (f.hidden !== null && landing && f.at >= f.hidden + HIDE) {
        f.falling = f.at;
        const { view } = landing;
        scene.applyLayers(bandAlphas(view.t, HEX_W * view.z).layers, true);
      }
      return lobbyView(0.42 * a ** 2.2, -8 * DEG * a * a);
    }
    const { view } = landing!;
    const b = clamp((f.at - f.falling) / FALL, 0, 1);
    const e = easeFall(b);
    // Out of the thick of it, over a second, broken bank that comes up and goes by.
    clouds.foot = lerp(-31, -10, outCubic(b));
    clouds.cover = lerp(0.78, 0, smooth(0, 0.74, b));
    clouds.ring = 0.45 * (1 - smooth(0.3, 0.72, b));
    clouds.veil = 1 - smooth(0, 0.2, b);
    clouds.shade = 0.28 * (1 - smooth(0.1, 0.75, b));
    clouds.shadow = clouds.cover;
    if (!f.sighted && b >= SIGHT) {
      f.sighted = true;
      f.cues.onSighted();
    }
    const cam = {
      ...view,
      z: view.z * Math.exp(-0.6 * (1 - e)),
      rot: view.rot - 5 * DEG * (1 - e),
    };
    return viewOf(cam, view, view.phi + 13 * DEG * (1 - e));
  }

  function land(f: Flight) {
    flight = null;
    world.shot = null;
    if (!f.sighted) f.cues.onSighted();
    landing!.release();
    f.cues.onLanded();
  }

  /** The cut, where nothing moves: the page's fade is at its darkest by now. */
  const cut = (f: Flight) => {
    f.hidden = 0;
    finishDeal();
    f.cues.onCovered();
    if (landing) land(f);
  };

  // ---- the loop ---------------------------------------------------------------------------
  function draw(now: number) {
    raf = 0;
    if (!ready || !W || !next) return;
    const quiet = still() && !flight?.flies;
    const busy = flight !== null || risen < 1 || next !== laid;
    if (!busy && !quiet && last && now - last < IDLE_MS) return kick();
    const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
    if (flight && now - last > LATE_MS && ++flight.late === 3) {
      flight.late = 0;
      scene.coarsenClouds();
    }
    last = now;
    if (!quiet) time += dt;
    if (quiet) finishDeal();
    else deal(dt);
    const goal = (laid ?? next).span;
    span = span && !quiet ? lerp(span, goal, 1 - Math.exp(-dt * 7)) : goal;
    const view = flight && !quiet ? fly(flight, dt) : lobbyView();
    scene.setView(view);
    placeLabels(view);
    if (quiet) scene.rest();
    else scene.animate(dt);
    if (!quiet) clouds.wind += dt * 0.4;
    scene.render(quiet ? undefined : clouds);
    const f = flight;
    if (f?.falling != null && 1 - easeFall((f.at - f.falling) / FALL) < SETTLED) return land(f);
    if (!quiet) kick();
    else last = 0;
  }

  const skip = (event: Event) => {
    if (!flight || flight.at < SKIP_AFTER || (event as KeyboardEvent).repeat) return;
    flight.rate = SKIP_RATE;
  };
  window.addEventListener("pointerdown", skip);
  window.addEventListener("keydown", skip);
  window.addEventListener("resize", measure);
  reduceMotion.addEventListener("change", kick);
  measure();

  return {
    /** The board to show: the state the lobby's recipe would open, as a player sees it. */
    setBoard(G: HegemonyState) {
      const key = `${shapeKey(G.board.tiles)}|${G.board.luxuries.map((l) => `${l.vertexId}:${l.goodId}`).join()}`;
      if (next?.key === key) return;
      if (laid?.key === key) next = laid;
      else {
        const shape = boardShape(shapeKey(G.board.tiles));
        const model = mapModel(G, shape, settlementNames(G.board.tiles));
        next = { key, shape, model, seed: G.seed, span: SPAN[G.boardLayout] };
      }
      work = null;
      if (!laid) {
        // The first board is laid before the shaders are built, so they are built for it.
        lay(next);
        raise(0);
        span = next.span;
        scene.setView(lobbyView());
        void world.ready().then(() => {
          if (!live) return;
          ready = true;
          if (!still()) world.canvas.animate([{ opacity: 0 }, { opacity: 1 }], 400);
          kick();
        });
      }
      kick();
    },
    /** The badges drawn for a board, the tiles' then the goods', as `onLaid` asked. */
    setLabels(of: MapModel, layer: HTMLElement) {
      const spots = [
        ...badgeTiles(of).map(({ x, y }) => ({ x, y, h: H_TILE })),
        ...of.moorings.map(({ x, y }) => ({ x, y, h: 0 })),
      ];
      const els = [...layer.children] as HTMLElement[];
      labels = { of, layer, all: spots.map((spot, i) => ({ ...spot, el: els[i] })) };
      kick();
    },
    /** Begin the game: the shot, or the cut where nothing moves. */
    begin(cues: OpeningCues) {
      const f: Flight = {
        cues,
        flies: !still(),
        at: 0,
        rate: 1,
        hidden: null,
        falling: null,
        sighted: false,
        late: 0,
      };
      flight = f;
      world.shot = {
        land(view, release) {
          landing = { view, release };
          if (!f.flies && f.hidden !== null && flight) land(f);
        },
      };
      // Begun before the world is warm, the shot waits for it over the page's own sea.
      if (f.flies) kick();
      else window.setTimeout(() => live && cut(f), FADE_MS);
    },
    dispose() {
      live = false;
      world.shot = null;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointerdown", skip);
      window.removeEventListener("keydown", skip);
      window.removeEventListener("resize", measure);
      reduceMotion.removeEventListener("change", kick);
    },
  };
}

export type Opening = ReturnType<typeof createOpening>;
