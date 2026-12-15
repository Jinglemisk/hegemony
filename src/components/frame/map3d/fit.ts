/**
 * The island's opening view: the largest hex whose tiles (and mooring labels)
 * clear every piece of chrome by one gap, centred as near the viewport's middle
 * as the chrome allows. Ported from the Hybrid arc mock's `fitBoard`.
 *
 * Everything here is in "hex units", where a hex is 1 from centre to corner; a
 * scale `s` is screen pixels per hex unit. After the opening view the player
 * pans and zooms freely — this only decides where the map starts.
 */

/** A length token from the stylesheet, in px (0 where there is no document, as in SSR). */
export const tokenPx = (name: string) =>
  typeof getComputedStyle === "undefined"
    ? 0
    : parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;

/** [x0, x1, y0, y1] in hex units, relative to the island's origin. */
export type UnitBox = readonly [number, number, number, number];

export type ScreenRect = { left: number; right: number; top: number; bottom: number };

type IslandFit = { s: number; cx: number; cy: number };

export type FitInput = {
  width: number;
  height: number;
  /** Clearance between the island and the chrome, and the viewport's edge. */
  gap: number;
  exclusions: readonly ScreenRect[];
  /** Boxes that must stay clear at scale `s` (tiles, plus labels that grow as hexes shrink). */
  boxesAt: (s: number) => readonly UnitBox[];
};

/** The free centre for hex size `s`, or null when no position clears the chrome. */
function centreAt(s: number, input: FitInput): [number, number] | null {
  const { width: W, height: H, gap: M, exclusions } = input;
  const boxes = input.boxesAt(s).map((box) => box.map((v) => v * s));
  const minOf = (i: number) => Math.min(...boxes.map((box) => box[i]));
  const maxOf = (i: number) => Math.max(...boxes.map((box) => box[i]));
  const cyMin = Math.ceil(-minOf(2) + M);
  const cyMax = Math.floor(H - maxOf(3) - M);
  const lo = Math.ceil(-minOf(0) + M);
  const hi = Math.floor(W - maxOf(1) - M);

  if (cyMin > cyMax || lo > hi) {
    return null;
  }

  const mid = Math.round((cyMin + cyMax) / 2);
  const want = Math.min(hi, Math.max(lo, W / 2));

  // Every horizontal band of centres that would put a box on a piece of chrome, and the
  // heights of the centre it holds for. Worked out once: the search below is the cost.
  const bands = boxes.flatMap(([x0, x1, y0, y1]) =>
    exclusions.map((rect) => ({
      top: rect.top - M - y1,
      bottom: rect.bottom + M - y0,
      from: rect.left - M - x1,
      to: rect.right + M - x0,
    })),
  );

  for (let d = 0; d <= cyMax - cyMin; d += 1) {
    for (const cy of d ? [mid - d, mid + d] : [mid]) {
      if (cy < cyMin || cy > cyMax) {
        continue;
      }

      // Step out of each band the centre is in, left and right of where it wants to be,
      // until it is in none.
      const bans = bands.filter((band) => cy > band.top && cy < band.bottom);
      const clear = (step: -1 | 1) => {
        let c = want;
        for (let ban; c >= lo && c <= hi; c = step < 0 ? Math.floor(ban.from) : Math.ceil(ban.to)) {
          ban = bans.find((band) => c > band.from && c < band.to);
          if (!ban) return c;
        }
        return null;
      };
      const left = clear(-1);
      const right = clear(1);

      if (left !== null || right !== null) {
        const nearer = left === null || (right !== null && right - want < want - left);
        return [nearer ? right! : left!, cy];
      }
    }
  }

  return null;
}

/** The largest clear hex size, to a sixteenth of a pixel, and where it sits. */
export function fitIsland(input: FitInput, minScale = 16): IslandFit | null {
  const boxes = input.boxesAt(minScale);
  const spanX = Math.max(...boxes.map((box) => box[1])) - Math.min(...boxes.map((box) => box[0]));
  const spanY = Math.max(...boxes.map((box) => box[3])) - Math.min(...boxes.map((box) => box[2]));
  const sMax = Math.floor(
    Math.min((input.height - 2 * input.gap) / spanY, (input.width - 2 * input.gap) / spanX),
  );

  for (let s = sMax; s >= minScale; s -= 1) {
    if (!centreAt(s, input)) {
      continue;
    }

    let fit = s;

    for (let f = s + 1 - 1 / 16; f > s; f -= 1 / 16) {
      if (centreAt(f, input)) {
        fit = f;
        break;
      }
    }

    const [cx, cy] = centreAt(fit, input)!;
    return { s: fit, cx, cy };
  }

  return null;
}
