/**
 * What floats over the board never prints over what is already there. `freeSpot` places
 * one label: the first of its spots that covers nothing, or the one that covers least.
 *
 * Political's realm names never print over one another. Each name stands at the middle
 * of its realm's land; where two would meet, the larger realm keeps its place and the
 * other moves along its own land, then shrinks, and only then gives way altogether. A
 * pure function of the boxes on screen, so the runtime measures and this decides.
 */

/** A box on the stage, in px. */
export type Box = { left: number; top: number; right: number; bottom: number };
type Point = { x: number; y: number };

export const meets = (a: Box, b: Box, pad = 2) =>
  a.left < b.right + pad &&
  a.right > b.left - pad &&
  a.top < b.bottom + pad &&
  a.bottom > b.top - pad;

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/** How much of a label something may cover before the label leaves its spot, and the
 *  margin home must have before a label goes back to it: the gap between the two keeps
 *  labels from flicking between spots as the camera moves. */
const HOLD = { covered: 0.15, home: 6 };

/** Which of its spots a w x h label takes, by index, given the boxes `taken` and the spot
 *  it took last time. A label holds still while the camera moves: it goes home (the first
 *  spot) once home is clear by a margin, and keeps its last spot until something covers a
 *  real part of it; only then does it take the first clear spot, or where none is clear,
 *  the one that covers least. */
export function freeSpot(
  spots: readonly { left: number; top: number }[],
  w: number,
  h: number,
  taken: readonly Box[],
  last?: number,
): number {
  const at = (k: number) => {
    const { left, top } = spots[k];
    return { left, top, right: left + w, bottom: top + h };
  };
  const clear = (k: number, pad = 2) => !taken.some((o) => meets(at(k), o, pad));
  const covered = (k: number) => taken.reduce((sum, o) => sum + overlap(at(k), o), 0);
  const cost = (k: number) =>
    taken.reduce((sum, o) => sum + (meets(at(k), o) ? 1 + overlap(at(k), o) : 0), 0);
  if (last !== undefined && last >= 0 && last < spots.length) {
    if (last !== 0 && clear(0, HOLD.home)) return 0;
    if (covered(last) <= HOLD.covered * w * h) return last;
  }
  const free = spots.findIndex((_, k) => clear(k));
  if (free >= 0) return free;
  return spots.reduce((best, _, k) => (cost(k) < cost(best) ? k : best), 0);
}

/** Where a floating icon may stand around its place, best first: in the row over it,
 *  then the row under it, then beside it, each spot also tried a step further out; then a
 *  second row over it. A row's spots are the icon's own width apart, centre first, so
 *  icons of one place fill its row from the middle and part only where the row is taken.
 *  `over` is where it floats by default; `ground` is its place on screen, and it keeps the
 *  same gap from it on every side. */
export function floatSpots(over: Box, ground: Point) {
  const w = over.right - over.left;
  const h = over.bottom - over.top;
  const gap = Math.max(6, ground.y - over.bottom);
  const across = (k: number) => over.left + k * (w + 4);
  const row = (side: "over" | "under", top: number, ks: readonly number[]) =>
    ks.map((k) => ({ side, left: across(k), top }));
  const under = ground.y + gap;
  const beside = (side: "right" | "left", ks: readonly number[]) =>
    ks.map((k) => ({
      side,
      left: side === "right" ? ground.x + w / 2 + gap : ground.x - w / 2 - gap - w,
      top: ground.y - h / 2 + k * (h + 4),
    }));
  const near = [
    ...row("over", over.top, [0, 1, -1]),
    ...row("under", under, [0, 1, -1]),
    ...beside("right", [0, -1, 1]),
    ...beside("left", [0, -1, 1]),
  ];
  const out = { over: [0, -6], under: [0, 6], right: [6, 0], left: [-6, 0] } as const;
  return [
    ...near,
    ...near.map((s) => ({ ...s, left: s.left + out[s.side][0], top: s.top + out[s.side][1] })),
    ...row("over", over.top, [2, -2]),
    ...row("over", over.top - h - 4, [0, 1, -1]),
    ...row("under", under, [2, -2]),
  ];
}

export type Bounds = { W: number; H: number; pad?: number };

const inside = (left: number, top: number, w: number, h: number, bounds?: Bounds) => {
  if (!bounds) return true;
  const pad = bounds.pad ?? 4;
  return left >= pad && top >= pad && left + w <= bounds.W - pad && top + h <= bounds.H - pad;
};

/** Candidate spots for a wide coastal chip (a Port's good or a ship label) around its
 *  anchor `ground`. Unlike `floatSpots` (sized for narrow round marks), it tries fine
 *  horizontal and vertical steps on all four sides, ordered toward `seaDir` when given
 *  so a Port chip naturally floats out over open water rather than over neighbouring
 *  hexes. Candidates outside `bounds` are dropped unless none fit inside. */
export function chipSpots(
  w: number,
  h: number,
  ground: Point,
  seaDir?: Point | null,
  bounds?: Bounds,
) {
  const dir =
    seaDir && Math.hypot(seaDir.x, seaDir.y) > 1e-3
      ? {
          x: seaDir.x / Math.hypot(seaDir.x, seaDir.y),
          y: seaDir.y / Math.hypot(seaDir.x, seaDir.y),
        }
      : null;
  const raw: { left: number; top: number; dist: number; align: number }[] = [];
  const push = (left: number, top: number) => {
    const cx = left + w / 2;
    const cy = top + h / 2;
    const dx = cx - ground.x;
    const dy = cy - ground.y;
    const dist = Math.hypot(dx, dy);
    const align = dir && dist > 1e-3 ? (dx * dir.x + dy * dir.y) / dist : 0;
    raw.push({ left, top, dist, align });
  };
  const xShifts = [0, 18, -18, 36, -36, 56, -56, 76, -76, 98, -98];
  const yShifts = [0, 14, -14, 28, -28, 44, -44, 62, -62];
  for (const gap of [8, 22, 38, 56, 76]) {
    // Above and below the anchor.
    for (const dx of xShifts) {
      push(ground.x - w / 2 + dx, ground.y - gap - h);
      push(ground.x - w / 2 + dx, ground.y + gap);
    }
    // Beside the anchor (left and right).
    for (const dy of yShifts) {
      push(ground.x + gap, ground.y - h / 2 + dy);
      push(ground.x - gap - w, ground.y - h / 2 + dy);
    }
  }
  // Prefer spots close to the anchor and biased toward the seaward direction.
  raw.sort((a, b) => a.dist - a.align * 24 - (b.dist - b.align * 24));
  const inBounds = raw.filter((s) => inside(s.left, s.top, w, h, bounds));
  const chosen = inBounds.length ? inBounds : raw;
  return chosen.map(({ left, top }) => ({ left, top }));
}

/** Candidate spots for Trade's capital Export/Import hint around its capital's plate
 *  and resource badge: centered directly under the plate first (home), then slid along
 *  its underside, then beside the plate, then above or beside the resource badge. */
export function hintSpots(w: number, h: number, plate: Box, res: Box | null, bounds?: Bounds) {
  const plateCx = (plate.left + plate.right) / 2;
  const plateCy = (plate.top + plate.bottom) / 2;
  const topBox = res ?? plate;
  const topCx = (topBox.left + topBox.right) / 2;
  const topCy = (topBox.top + topBox.bottom) / 2;
  const raw: { left: number; top: number }[] = [
    // Home: directly under the capital's plate, then slight horizontal slides.
    ...[0, 12, -12, 24, -24, 36, -36].map((dx) => ({
      left: plateCx - w / 2 + dx,
      top: plate.bottom + 2,
    })),
    // Beside the plate (right and left), vertically centered then slightly nudged.
    ...[0, -8, 8, -16, 16].flatMap((dy) => [
      { left: plate.right + 4, top: plateCy - h / 2 + dy },
      { left: plate.left - 4 - w, top: plateCy - h / 2 + dy },
    ]),
    // Above the resource badge (or plate), centered then slid.
    ...[0, 12, -12, 24, -24, 36, -36].map((dx) => ({
      left: topCx - w / 2 + dx,
      top: topBox.top - 3 - h,
    })),
    // Beside the resource badge.
    ...[0, -8, 8].flatMap((dy) => [
      { left: topBox.right + 4, top: topCy - h / 2 + dy },
      { left: topBox.left - 4 - w, top: topCy - h / 2 + dy },
    ]),
    // One ring further out above and below for cramped overview corners.
    ...[0, 18, -18, 36, -36].flatMap((dx) => [
      { left: plateCx - w / 2 + dx, top: plate.bottom + 12 },
      { left: topCx - w / 2 + dx, top: topBox.top - 13 - h },
    ]),
  ];
  const inBounds = raw.filter((s) => inside(s.left, s.top, w, h, bounds));
  return inBounds.length ? inBounds : raw;
}

/** Small horizontal nudges for a settlement plate when its centered home clips a
 *  neighbouring luxury good icon or HUD chrome, keeping it anchored under its tile. */
export function plateNudge(plate: Box, obstacles: readonly Box[], bounds?: Bounds): number {
  const w = plate.right - plate.left;
  const h = plate.bottom - plate.top;
  if (inside(plate.left, plate.top, w, h, bounds) && !obstacles.some((o) => meets(plate, o, 2))) {
    return 0;
  }
  const shifts = [0, -4, 4, -8, 8, -12, 12, -16, 16, -24, 24, -32, 32];
  const candidates = shifts
    .map((dx) => ({ dx, left: plate.left + dx, top: plate.top }))
    .filter((c) => inside(c.left, c.top, w, h, bounds));
  const pool = candidates.length ? candidates : [{ dx: 0, left: plate.left, top: plate.top }];
  const best = freeSpot(pool, w, h, obstacles);
  return pool[best].dx;
}

export type RealmName = {
  /** Where it stands now, at full size (already clear of the chrome where it could be). */
  box: Box;
  /** Its realm's tiles' centres on screen: where else on its land it may stand. */
  along: readonly Point[];
  /** Its realm's land, in tiles: the larger realm keeps its place. */
  size: number;
};

export type NamePlace = { dx: number; dy: number; scale: number; hidden: boolean };

/** How far a name may shrink, step by step, before it gives way. */
export const NAME_SCALES = [1, 0.85, 0.72] as const;
/** The clear space kept between two names, and between a moved name and the chrome. */
const GAP = 6;

export function settleRealmNames(
  names: readonly RealmName[],
  /** The chrome a moved name must stay out of, and the stage it must stay inside. */
  chrome: readonly Box[],
  W: number,
  H: number,
): NamePlace[] {
  const placed: Box[] = [];
  const out: NamePlace[] = names.map(() => ({ dx: 0, dy: 0, scale: 1, hidden: true }));
  const order = names.map((_, i) => i).sort((a, b) => names[b].size - names[a].size || a - b);
  for (const i of order) {
    const { box, along } = names[i];
    const home = { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 };
    const w = box.right - box.left;
    const h = box.bottom - box.top;
    const away = (p: Point) => Math.hypot(p.x - home.x, p.y - home.y);
    // Its own place first, then along its land, nearest first: half way to each of its
    // tiles, and each tile.
    const spots = [
      home,
      ...along
        .flatMap((p) => [{ x: (home.x + p.x) / 2, y: (home.y + p.y) / 2 }, p])
        .filter((p) => away(p) > 1)
        .sort((a, b) => away(a) - away(b)),
    ];
    const fit = NAME_SCALES.flatMap((scale) =>
      spots.map((p, k) => {
        const b = {
          left: p.x - (w * scale) / 2,
          right: p.x + (w * scale) / 2,
          top: p.y - (h * scale) / 2,
          bottom: p.y + (h * scale) / 2,
        };
        return { p, k, scale, b };
      }),
    ).find(
      ({ k, b }) =>
        // Its own place was cleared of the chrome already; a move must not undo that.
        (k === 0 ||
          (b.left >= 0 &&
            b.top >= 0 &&
            b.right <= W &&
            b.bottom <= H &&
            !chrome.some((r) => meets(b, r, GAP)))) &&
        !placed.some((o) => meets(b, o, GAP)),
    );
    if (!fit) continue;
    placed.push(fit.b);
    out[i] = { dx: fit.p.x - home.x, dy: fit.p.y - home.y, scale: fit.scale, hidden: false };
  }
  return out;
}
