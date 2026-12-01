import { describe, expect, it } from "vitest";
import { scenario } from "../../../game/testing/scenario";
import type { HegemonyState } from "../../../game/types";
import { settlementNames } from "../../../ui/settlementNames";
import { boardShape, mapModel, shapeKey } from "./mapModel";
import { reactionTo } from "./reactions";

describe("the map's reactions", () => {
  const G = scenario().opening().build();
  const shape = boardShape(shapeKey(G.board.tiles));
  const draw = (state: HegemonyState) => mapModel(state, shape, settlementNames(state.board.tiles));
  const after = (change: (draft: HegemonyState) => void) => {
    const next = structuredClone(G);
    change(next);
    return reactionTo(draw(G), draw(next));
  };
  const at = (state: HegemonyState) => state.board.tiles.find((t) => t.settlements.length)!;

  it("marks the tile where pops or buildings changed, and wipes one that changes hands", () => {
    const { id } = at(G);
    // The same board, or a change that is only the realm's stocks: nothing to show.
    expect(after(() => {})).toBeNull();
    expect(after((draft) => void (draft.players["0"].resources.food += 5))).toBeNull();

    const grown = after((draft) => void (at(draft).settlements[0].pops.slaves += 1))!;
    expect([[...grown.marked], grown.hands.size]).toEqual([[id], 0]);

    // A founding and a razing both change hands; only the razing leaves a mark.
    const razed = after((draft) => void (at(draft).settlements = []))!;
    expect([[...razed.hands], [...razed.marked]]).toEqual([[id], [id]]);
    const founded = after((draft) => {
      const open = draft.board.tiles.find((t) => !t.settlements.length && t.resource)!;
      open.settlements = [{ ...structuredClone(at(G).settlements[0]), id: "new" }];
    })!;
    expect([founded.hands.size, founded.marked.size]).toEqual([1, 0]);
  });
});
