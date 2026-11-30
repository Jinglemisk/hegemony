import { describe, expect, it } from "vitest";
import { endTurn } from "../../../game/turn";
import { resolvePendingPlayerEvent } from "../../../game/events";
import { createInitialStateFromDefinition } from "../../../game/state";
import { scenario } from "../../../game/testing/scenario";
import type { HegemonyState } from "../../../game/types";
import { settlementNames } from "../../../ui/settlementNames";
import { cardScenes } from "./cardScenes";
import { R_TOP } from "./camera";
import { layoutMap } from "./layout";
import { boardShape, mapModel, shapeKey } from "./mapModel";

const game = () => structuredClone(scenario().opening().build());
const fate = (G: HegemonyState, id: string) =>
  G.definition.content.playerEvents.find((card) => card.id === id)!;
const year = (G: HegemonyState, id: string) =>
  G.definition.content.yearCards.find((card) => card.id === id)!;
const draw = (G: HegemonyState, id: string) => {
  G.pendingPlayerEvent = { card: fate(G, id), playerID: G.currentPlayer };
};
const laidOut = (G: HegemonyState) => {
  const shape = boardShape(shapeKey(G.board.tiles));
  const model = mapModel(G, shape, settlementNames(G.board.tiles));
  return { model, layout: layoutMap(model, G.seed) };
};

describe("the cards' scenes", () => {
  it("show a Fate card in its seat's capital, from its resolution to the end of that turn", () => {
    const G = game();
    G.activeYearCard = null;
    const seat = G.currentPlayer;
    draw(G, "player-rats");
    expect(cardScenes(G)).toEqual([]);
    expect(resolvePendingPlayerEvent(G, seat).ok).toBe(true);
    expect(cardScenes(G)).toMatchObject([
      { kind: "rats", owner: seat, home: G.players[seat].settlements[0] },
    ]);
    expect(laidOut(G).layout.figures.rat?.length).toBeGreaterThan(20);

    G.players[seat].resources.food = 20;
    expect(endTurn(G).ok).toBe(true);
    expect(G.currentPlayer).not.toBe(seat);
    expect(cardScenes(G).filter((scene) => scene.owner === seat)).toEqual([]);
  });

  it("draw nothing for a card without a scene", () => {
    const G = game();
    G.activeYearCard = year(G, "year-ostracism");
    draw(G, "player-profit");
    resolvePendingPlayerEvent(G, G.currentPlayer);
    expect(cardScenes(G)).toEqual([]);
  });

  it("burn a timber yard on the capital's own tile", () => {
    const G = game();
    draw(G, "player-fire");
    resolvePendingPlayerEvent(G, G.currentPlayer);
    const { model, layout } = laidOut(G);
    const home = model.tiles.find((t) => t.id === G.players[G.currentPlayer].settlements[0])!;
    expect(layout.fires).toHaveLength(1);
    expect(Math.hypot(layout.fires[0].x - home.x, layout.fires[0].z - home.y)).toBeLessThan(R_TOP);
    expect(home.labels.terrain).toContain("Fire: its timber yard burns");
  });

  it("dry the plains and only the plains for a drought's year", () => {
    const G = game();
    G.activeYearCard = year(G, "year-drought");
    const { model, layout } = laidOut(G);
    expect(layout.dry).toBe(true);
    for (const tile of model.tiles) expect(tile.barren !== null).toBe(tile.terrain === "plains");
    G.activeYearCard = year(G, "year-festival");
    expect(laidOut(G).layout.dry).toBe(false);
  });

  it.each(["continental", "archipelago", "scenario"] as const)(
    "keep the pirates on open water (%s)",
    (board) => {
      const G = createInitialStateFromDefinition(game().definition, 7, board);
      G.activeYearCard = year(G, "year-piracy");
      const { model, layout } = laidOut(G);
      expect(layout.pirates).toHaveLength(4);
      for (const ship of layout.pirates)
        for (const t of model.tiles)
          expect(Math.hypot(t.x - ship.x, t.y - ship.z) - ship.rad).toBeGreaterThan(1.1);
    },
  );
});
