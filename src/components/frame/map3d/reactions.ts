import type { MapModel, MapSettlement } from "./mapModel";

/**
 * What the map reacts to: the tiles that differ between the model it drew and the next.
 * It compares models rather than listen for events, so whatever changed a tile (a
 * command, a card, an Assembly law) shows the same way, and nothing here can disagree
 * with what is drawn.
 */

/** How long a reaction takes: inside the contract's 200 to 320 ms. */
export const REACT_MS = 300;

export type Reaction = {
  /** Tiles whose lead owner changed: their paint wipes across, their ring draws on. */
  hands: ReadonlySet<string>;
  /** Tiles where something already standing changed (pops came or went, a building or a
   *  settlement was lost): one mark each. */
  marked: ReadonlySet<string>;
};

const changed = (was: MapSettlement, is: MapSettlement | undefined) =>
  !is ||
  was.classes.citizens !== is.classes.citizens ||
  was.classes.freemen !== is.classes.freemen ||
  was.classes.slaves !== is.classes.slaves ||
  was.buildings.some((b) => !is.buildings.includes(b));

/** What to react to, or null where nothing on the board changed that deserves it. */
export function reactionTo(was: MapModel, is: MapModel): Reaction | null {
  const before = new Map(was.tiles.map((tile) => [tile.id, tile]));
  const hands = new Set<string>();
  const marked = new Set<string>();
  for (const tile of is.tiles) {
    const old = before.get(tile.id);
    if (!old) continue;
    if (old.settlements[0]?.owner !== tile.settlements[0]?.owner) hands.add(tile.id);
    if (
      old.settlements.some((s) =>
        changed(
          s,
          tile.settlements.find((n) => n.id === s.id),
        ),
      )
    )
      marked.add(tile.id);
  }
  return hands.size || marked.size ? { hands, marked } : null;
}
