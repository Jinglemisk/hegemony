import { describe, expect, it } from "vitest";
import {
  chipSpots,
  floatSpots,
  freeSpot,
  hintSpots,
  meets,
  plateNudge,
  settleRealmNames,
} from "./crowd";
import type { Box, RealmName } from "./crowd";

const box = (x: number, y: number, w = 120, h = 30): Box => ({
  left: x - w / 2,
  right: x + w / 2,
  top: y - h / 2,
  bottom: y + h / 2,
});
const at = (name: RealmName, p: ReturnType<typeof settleRealmNames>[number]) => {
  const { box: b } = name;
  const cx = (b.left + b.right) / 2 + p.dx;
  const cy = (b.top + b.bottom) / 2 + p.dy;
  const hw = ((b.right - b.left) / 2) * p.scale;
  const hh = ((b.bottom - b.top) / 2) * p.scale;
  return { left: cx - hw, right: cx + hw, top: cy - hh, bottom: cy + hh };
};

describe("settleRealmNames", () => {
  it("leaves names that do not meet where they are", () => {
    const names = [
      { box: box(200, 200), along: [], size: 3 },
      { box: box(500, 200), along: [], size: 2 },
    ];
    expect(settleRealmNames(names, [], 800, 600)).toEqual([
      { dx: 0, dy: 0, scale: 1, hidden: false },
      { dx: 0, dy: 0, scale: 1, hidden: false },
    ]);
  });

  it("moves the smaller realm's name along its own land, the larger keeping its place", () => {
    // Two names side by side would read "DAMONTHERON"; the smaller realm has land below.
    const names = [
      { box: box(300, 200), along: [{ x: 300, y: 260 }], size: 2 },
      { box: box(400, 200), along: [], size: 5 },
    ];
    const [small, large] = settleRealmNames(names, [], 800, 600);
    expect(large).toEqual({ dx: 0, dy: 0, scale: 1, hidden: false });
    expect(small.hidden).toBe(false);
    expect(small.scale).toBe(1);
    expect(meets(at(names[0], small), at(names[1], large), 6)).toBe(false);
    // Half way to its tile still meets; the tile itself clears.
    expect(small).toMatchObject({ dx: 0, dy: 60 });
  });

  it("shrinks a name with nowhere to move, and hides it when shrinking is not enough", () => {
    const large = { box: box(400, 200, 120, 30), along: [], size: 5 };
    // 150 px apart: the 200 px name meets the other at full size, and clears at 0.72.
    const shrinks = { box: box(250, 200, 200, 30), along: [], size: 2 };
    const [, shrunk] = settleRealmNames([large, shrinks], [], 800, 600);
    expect(shrunk.hidden).toBe(false);
    expect(shrunk.scale).toBeLessThan(1);
    expect(meets(at(shrinks, shrunk), large.box, 6)).toBe(false);

    const smothered = { box: box(410, 205), along: [], size: 1 };
    expect(settleRealmNames([large, smothered], [], 800, 600)[1].hidden).toBe(true);
  });

  it("never moves a name under the chrome", () => {
    const large = { box: box(400, 200), along: [], size: 5 };
    const small = {
      box: box(400, 200),
      along: [
        { x: 400, y: 40 },
        { x: 400, y: 330 },
        { x: 400, y: 590 },
      ],
      size: 2,
    };
    // Below is nearer, but under the chrome: it goes up instead.
    const chrome = [{ left: 0, right: 800, top: 240, bottom: 360 }];
    const [, moved] = settleRealmNames([large, small], chrome, 800, 600);
    expect(moved).toMatchObject({ dx: 0, dy: -80, scale: 1, hidden: false });
  });
});

describe("floating icons", () => {
  // A 20 x 20 icon floating 10px over its place at (100, 100).
  const over = { left: 90, top: 70, right: 110, bottom: 90 };
  const place = { x: 100, y: 100 };
  const spots = floatSpots(over, place);
  const side = (k: number) => spots[k].side;
  const plate = { left: 80, top: 60, right: 120, bottom: 92 };
  const below = { left: 80, top: 105, right: 120, bottom: 135 };

  it("stay over their place when nothing is there", () => {
    expect(freeSpot(spots, 20, 20, [])).toBe(0);
  });

  it("hang under, then beside, where something covers the spot before", () => {
    expect(side(freeSpot(spots, 20, 20, [plate]))).toBe("under");
    expect(side(freeSpot(spots, 20, 20, [plate, below]))).toBe("right");
  });

  it("hold their spot while it stays free, and go home once home is free", () => {
    const right = freeSpot(spots, 20, 20, [plate, below]);
    // The plate still covers home; the spot under is free again, but the icon stays.
    expect(freeSpot(spots, 20, 20, [plate], right)).toBe(right);
    expect(freeSpot(spots, 20, 20, [], right)).toBe(0);
  });
});

describe("Trade mode Port chips, hints, and plate nudges", () => {
  const bounds = { W: 1440, H: 900 };

  it("steers a wide Port chip clear of neighbouring tile badges toward open sea", () => {
    const w = 130;
    const h = 26;
    const port = { x: 400, y: 400 };
    // Tile badges block directly above and right of the Port; open sea lies south-west.
    const badges: Box[] = [
      { left: 340, top: 360, right: 410, bottom: 392 },
      { left: 415, top: 370, right: 485, bottom: 402 },
    ];
    const spots = chipSpots(w, h, port, { x: -1, y: 1 }, bounds);
    const k = freeSpot(spots, w, h, badges);
    const chosen = {
      left: spots[k].left,
      top: spots[k].top,
      right: spots[k].left + w,
      bottom: spots[k].top + h,
    };
    expect(badges.some((b) => meets(chosen, b, 2))).toBe(false);
    // Favours the seaward side (below/left of the port anchor).
    expect(chosen.top).toBeGreaterThanOrEqual(port.y);
  });

  it("keeps capital Trade hints under the plate when clear, and dodges badges or chrome when blocked", () => {
    const w = 72;
    const h = 24;
    const res: Box = { left: 470, top: 370, right: 530, bottom: 396 };
    const plate: Box = { left: 460, top: 394, right: 540, bottom: 416 };
    const spots = hintSpots(w, h, plate, res, bounds);

    // Clear below: stays at home right under the plate.
    const home = freeSpot(spots, w, h, [res, plate]);
    expect(home).toBe(0);
    expect(spots[home].top).toBe(plate.bottom + 2);

    // Blocked below by a neighbouring badge (or the bottom-right Trade legend): moves clear.
    const legend: Box = { left: 420, top: 414, right: 620, bottom: 500 };
    const clear = freeSpot(spots, w, h, [res, plate, legend]);
    const placed: Box = {
      left: spots[clear].left,
      top: spots[clear].top,
      right: spots[clear].left + w,
      bottom: spots[clear].top + h,
    };
    expect(meets(placed, legend, 2)).toBe(false);
    expect(meets(placed, plate, 2)).toBe(false);
    expect(meets(placed, res, 2)).toBe(false);
  });

  it("nudges a settlement plate slightly sideways when a luxury good icon clips its edge", () => {
    const plate: Box = { left: 460, top: 394, right: 540, bottom: 416 };
    const goodIcon: Box = { left: 528, top: 388, right: 560, bottom: 420 };
    const dx = plateNudge(plate, [goodIcon], bounds);
    expect(dx).toBeLessThan(0);
    const nudged: Box = { ...plate, left: plate.left + dx, right: plate.right + dx };
    expect(meets(nudged, goodIcon, 2)).toBe(false);
  });
});
