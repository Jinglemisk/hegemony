import type { CardScene, SceneKind } from "./cardScenes";
import type { Circling, Figure, FigureModel, ModelName, Place, TileSite } from "./layout";
import { cartPlan, streamPlan } from "./life";
import type { Stream } from "./life";

/**
 * How each card's scene is staged: what stands, walks, circles and smokes, and where. The
 * layout gives a town's scene the town and the means to add to it, and takes nothing back,
 * so a scene never moves what was there. Coordinates are the scene's (see layout.ts).
 */

type XZ = { x: number; z: number };

/** The columns of smoke a scene can raise. */
export type SmokeKind = "fire" | "pyre" | "ash";
/** What circles for a scene. */
export type CircleModel = "pirate" | "warship" | "dove" | "crow";

/** What a scene may add to the board. */
export type Stage = {
  put: (name: ModelName, place: Place) => void;
  meet: (name: FigureModel, figure: Figure) => void;
  circle: (name: CircleModel, circling: Circling) => void;
  smoke: (kind: SmokeKind, at: XZ) => void;
};

/** A town a scene plays in. */
export type SceneTown = {
  site: TileSite;
  centre: XZ;
  /** The height things stand at. */
  ground: number;
  /** Its owner's glaze. */
  color: number;
  scale: number;
  r: () => number;
  /** Claims clear ground `radius` wide, on the side asked for if there is any: nothing
   *  else is stood on it, trees and grain included. */
  spot: (radius: number, side?: "east") => XZ;
};

type Show = (town: SceneTown, stage: Stage) => void;

const figure = (town: SceneTown, scale = 1) => ({
  scale: town.scale * scale,
  phase: town.r() * Math.PI * 2,
  color: town.color,
});

/** Figures round a point, facing it. */
const gather = (
  town: SceneTown,
  stage: Stage,
  name: FigureModel,
  n: number,
  at: XZ,
  radius: number,
  mode: "stand" | "rally",
  scale = 1,
) => {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + town.r() * 0.5;
    const d = radius * (0.75 + town.r() * 0.4);
    const [fx, fz] = [-Math.cos(a), -Math.sin(a)];
    stage.meet(name, { ...figure(town, scale), mode, x: at.x - fx * d, z: at.z - fz * d, fx, fz });
  }
};

/** A stream of figures round a point. */
const stream = (
  town: SceneTown,
  stage: Stage,
  name: FigureModel,
  n: number,
  about: XZ,
  line: Stream,
  scale = 1,
) => {
  for (let i = 0; i < n; i++)
    stage.meet(name, {
      ...figure(town, scale),
      mode: "walk",
      plan: streamPlan(town.r, about, line, i),
    });
};

/** A column in from the tile's edge to the town and out again, nose to tail. */
const column = (town: SceneTown, stage: Stage, names: readonly FigureModel[], gap: number) => {
  const end = town.spot(0.1);
  names.forEach((name, i) =>
    stage.meet(name, {
      ...figure(town, 1.15),
      mode: "walk",
      plan: cartPlan(town.site, town.centre, end, i * gap),
    }),
  );
};

const carts =
  (cart: FigureModel): Show =>
  (town, stage) =>
    column(town, stage, [cart, "freeman", cart, "freeman"], 0.17);

const flock = (town: SceneTown, stage: Stage, name: "dove" | "crow", n: number) => {
  for (let i = 0; i < n; i++)
    stage.circle(name, {
      x: town.centre.x,
      z: town.centre.z,
      rad: 0.16 + (i % 4) * 0.09,
      h: 0.5 + (i % 3) * 0.1,
      phase: (i / n) * Math.PI * 2 + town.r(),
      speed: (name === "dove" ? 0.8 : 0.5) + town.r() * 0.2,
      s: name === "dove" ? 1.3 : 1.5,
    });
};

const burning = (town: SceneTown, stage: Stage, at: XZ, size: number) => {
  for (const [dx, dz, s] of [
    [-0.07, 0.02, 1],
    [0.06, -0.03, 1.25],
    [0.02, 0.06, 0.75],
    [-0.01, -0.06, 0.9],
  ])
    stage.put("blaze", {
      x: at.x + dx * size,
      y: town.ground + 0.03 * size,
      z: at.z + dz * size,
      s: s * size,
    });
};

const prop = (town: SceneTown, stage: Stage, name: ModelName, at: XZ) =>
  stage.put(name, { x: at.x, y: town.ground + 0.004, z: at.z, ry: town.r() * Math.PI * 2 });

const mob =
  (n: number): Show =>
  (town, stage) =>
    gather(town, stage, "mob", n, town.spot(0.19), 0.13, "rally", 1.35);

/** The scenes that play in a town. The rest are on the land, at sea, or only change what
 *  the board's own figures do (a strike). */
export const TOWN_SCENES: Partial<Record<SceneKind, Show>> = {
  "player-good-stores": carts("cartFood"),
  "player-timber": carts("cartWood"),
  "player-shipment": carts("cartStone"),
  "player-profit": carts("cartGold"),
  "player-patronage": (town, stage) => {
    const at = town.spot(0.14);
    stage.put("statue", { ...at, y: town.ground + 0.004 });
    gather(town, stage, "citizen", 6, at, 0.13, "stand");
  },
  "player-free-settlers": (town, stage) =>
    column(town, stage, ["freeman", "freeman", "cartFood", "freeman", "freeman"], 0.12),
  "player-captured-laborers": (town, stage) =>
    column(town, stage, ["bandit", "slave", "slave", "slave", "slave", "bandit"], 0.09),
  "player-rats": (town, stage) => {
    for (const [radius, turn] of [
      [0.34, 1],
      [0.48, -1],
      [0.62, 1],
    ] as const)
      stream(
        town,
        stage,
        "rat",
        11,
        town.centre,
        { radius, turn, phase: town.r() * 6, pace: 0.3, gap: 0.14, stray: 0.13, weave: 0.14 },
        0.95 + town.r() * 0.4,
      );
  },
  "player-bandits": (town, stage) =>
    stream(
      town,
      stage,
      "bandit",
      7,
      town.centre,
      {
        radius: 0.5,
        turn: 1,
        phase: town.r() * 6,
        pace: 0.11,
        gap: 0.11,
        stray: 0.07,
        weave: 0.06,
      },
      1.35,
    ),
  "player-fire": (town, stage) => {
    // In the east, where its smoke drifts off the town's chip.
    const at = town.spot(0.15, "east");
    prop(town, stage, "woodyard", at);
    burning(town, stage, at, 1);
    stage.smoke("fire", at);
  },
  "player-local-unrest": mob(9),
  "player-public-calm": (town, stage) => flock(town, stage, "dove", 10),
  raiders: (town, stage) => {
    stream(
      town,
      stage,
      "bandit",
      12,
      town.centre,
      {
        radius: 0.5,
        turn: -1,
        phase: town.r() * 6,
        pace: 0.24,
        gap: 0.12,
        stray: 0.16,
        weave: 0.12,
      },
      1.35,
    );
    const at = town.spot(0.1, "east");
    burning(town, stage, at, 0.7);
    stage.smoke("fire", at);
  },
  agitators: mob(13),
  "year-ostracism": (town, stage) => {
    const at = town.spot(0.12);
    prop(town, stage, "ostraka", at);
    gather(town, stage, "citizen", 5, at, 0.13, "stand");
  },
  "year-plague": (town, stage) => {
    const at = town.spot(0.12, "east");
    prop(town, stage, "pyre", at);
    burning(town, stage, at, 0.6);
    stage.smoke("pyre", at);
  },
  "year-festival": (town, stage) => {
    const at = town.spot(0.17);
    stage.put("garland", { ...at, y: town.ground + 0.004 });
    stream(town, stage, "citizen", 7, at, {
      radius: 0.13,
      turn: 1,
      phase: 0,
      pace: 0.1,
      gap: 0.115,
      stray: 0,
      weave: 0,
    });
  },
  hunger: (town, stage) => {
    prop(town, stage, "emptyStores", town.spot(0.12));
    flock(town, stage, "crow", 5);
  },
};

/** Piracy: four black ships, each circling its own patch of open water near a coast, as
 *  far from one another as the sea allows and clear of the goods. */
export function patrols(
  tiles: readonly { x: number; y: number }[],
  moorings: readonly { x: number; y: number }[],
  r: () => number,
): Circling[] {
  const reach = Math.max(...tiles.map((t) => Math.hypot(t.x, t.y))) + 2.1;
  const rad = 0.34;
  const spots: XZ[] = [];
  for (let i = 0; i < 1600; i++) {
    const p = { x: (r() - 0.5) * 2 * reach, z: (r() - 0.5) * 2 * reach };
    const shore = Math.min(...tiles.map((t) => Math.hypot(t.x - p.x, t.y - p.z)));
    const good = Math.min(...moorings.map((m) => Math.hypot(m.x - p.x, m.y - p.z)), 9);
    if (
      shore > 1.45 + rad &&
      shore < 2.2 + rad &&
      good > 0.75 + rad &&
      Math.hypot(p.x, p.z) < reach
    )
      spots.push(p);
  }
  const chosen: XZ[] = spots.slice(0, 1);
  while (chosen.length < 4 && chosen.length < spots.length) {
    const apart = (p: XZ) => Math.min(...chosen.map((q) => Math.hypot(p.x - q.x, p.z - q.z)));
    chosen.push(spots.reduce((a, b) => (apart(b) > apart(a) ? b : a)));
  }
  return chosen.map((p, i) => ({ ...p, rad, h: 0, phase: i * 1.7, speed: 0.32, s: 2.4 }));
}

/** Blockade: two warships round each good, to seaward of its coast. */
export function blockade(m: { x: number; y: number; vx: number; vy: number }): Circling[] {
  const l = Math.hypot(m.x - m.vx, m.y - m.vy) || 1;
  const centre = { x: m.x + ((m.x - m.vx) / l) * 0.12, z: m.y + ((m.y - m.vy) / l) * 0.12 };
  return [0, 1].map((i) => ({
    ...centre,
    rad: 0.42,
    h: 0,
    phase: i * Math.PI + m.x,
    speed: 0.22,
    s: 1.7,
  }));
}

/** The disc, or the discs, that float over a town, a tile or a pirate where a card shows.
 *  `row` is how many chips (a riot's, the titles') hang under them. */
export type SceneMark = XZ & {
  h: number;
  key: string;
  row: number;
  /** The tile they stand for: a click on one is a click on it. */
  tileId?: string;
  scenes: readonly CardScene[];
};

/** A town's marks stand together; a realm's cities are marked once, at its capital. */
export const townMark = (
  scenes: readonly CardScene[],
  site: TileSite,
  owner: string,
  row: number,
): SceneMark => ({
  x: site.x,
  z: site.y - 0.08,
  h: 1.05,
  key: `${site.id}-${owner}`,
  row,
  tileId: site.id,
  scenes,
});
