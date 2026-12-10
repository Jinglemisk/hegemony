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
