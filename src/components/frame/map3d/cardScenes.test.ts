import { describe, expect, it } from "vitest";
import { devCardOf, playDevCard } from "../../../game/devCards";
import { endTurn } from "../../../game/turn";
import { getEventPopTargetTileIds, resolvePendingPlayerEvent } from "../../../game/events";
import { createInitialStateFromDefinition } from "../../../game/state";
import { scenario } from "../../../game/testing/scenario";
import type { HegemonyState } from "../../../game/types";
import { settlementNames } from "../../../ui/settlementNames";
import { BARREN, SCENE_KINDS, cardScenes } from "./cardScenes";
import { glazeOf } from "./palette";
import { R_TOP } from "./camera";
import { layoutMap } from "./layout";
import type { Layout } from "./layout";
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

const named = (layout: Layout) =>
  layout.marks.flatMap((mark) => mark.scenes.map((scene) => scene.name));

describe("the cards' scenes", () => {
  it("show a Fate card in its seat's capital, from its resolution to the end of that turn", () => {
    const G = game();
    G.activeYearCard = null;
    const seat = G.currentPlayer;
    const own = () => cardScenes(G).filter((scene) => scene.reach === "town");
    draw(G, "player-rats");
    expect(own()).toEqual([]);
    expect(resolvePendingPlayerEvent(G, seat).ok).toBe(true);
    expect(own()).toMatchObject([
      {
        kind: "player-rats",
        owner: seat,
        home: G.players[seat].settlements[0],
        effect: "-2 food",
        cause: `Fate card, drawn by ${G.players[seat].name}`,
      },
    ]);
    expect(laidOut(G).layout.figures.rat?.length).toBeGreaterThan(20);

    G.players[seat].resources.food = 20;
    expect(endTurn(G).ok).toBe(true);
    expect(G.currentPlayer).not.toBe(seat);
    expect(own()).toEqual([]);
  });

  it("show a pop card where its pop went", () => {
    const G = game();
    const seat = G.currentPlayer;
    draw(G, "player-free-settlers");
    const target = getEventPopTargetTileIds(G, seat, {
      type: "addPops",
      pop: "freemen",
      amount: 1,
      target: "ownedSettlementWithCapacity",
    }).at(-1)!;
    expect(resolvePendingPlayerEvent(G, seat, target).ok).toBe(true);
    expect(cardScenes(G)).toContainEqual(
      expect.objectContaining({ kind: "player-free-settlers", home: target, effect: "+1 freeman" }),
    );
  });

  it("show a card played on a rival in the rival's capital, for that turn", () => {
    const G = game();
    G.pendingPlayerEvent = null;
    const card = G.devDrawPile.find((id) => devCardOf(G, id)?.id === "agitators")!;
    G.devDrawPile = G.devDrawPile.filter((id) => id !== card);
    G.devHands[G.currentPlayer].push({ id: card, turn: G.turn - 1 });
    expect(playDevCard(G, G.currentPlayer, { card, target: "2" }).ok).toBe(true);
    const there = () => cardScenes(G).filter((scene) => scene.kind === "agitators");
    expect(there()).toMatchObject([
      {
        owner: "2",
        home: G.players["2"].settlements[0],
        effect: "+1 Unrest token",
        cause: `Played by ${G.players[G.currentPlayer].name}`,
      },
    ]);
    G.turn += 1;
    expect(there()).toEqual([]);
  });

  it("show hunger only once the stores will not see the realm through, and a strike", () => {
    const G = game();
    const of = (kind: string) => cardScenes(G).filter((scene) => scene.kind === kind);
    for (const player of Object.values(G.players)) player.resources.food = 50;
    expect(of("hunger")).toEqual([]);
    G.players["1"].resources.food = -1;
    expect(of("hunger")).toMatchObject([{ owner: "1", reach: "cities" }]);
    G.players["3"].incomeSuppressedTurns = 1;
    expect(of("strike")).toMatchObject([{ owner: "3" }]);
    // On strike nobody works and nobody walks.
    const moving = Object.values(laidOut(G).layout.figures)
      .flat()
      .filter((f) => f.color === glazeOf("3") && f.mode !== "stand");
    expect(moving).toEqual([]);
  });

  it("know every card: all of both event decks, and only real ones", () => {
    const { playerEvents, yearCards, devCards } = game().definition.content;
    const cards = [...playerEvents, ...yearCards].map((card) => card.id);
    expect(SCENE_KINDS).toEqual(expect.arrayContaining(cards));
    const known = new Set([...cards, ...devCards.map((card) => card.id), "hunger", "strike"]);
    expect(SCENE_KINDS.filter((kind) => !known.has(kind))).toEqual([]);
  });

  it("stand every town scene on its own tile, and take no more ground than they need", () => {
    for (const id of SCENE_KINDS.filter((kind) => kind.startsWith("player-"))) {
      const G = game();
      G.activeYearCard = null;
      const before = laidOut(G);
      draw(G, id);
      const targets = G.players[G.currentPlayer].settlements;
      const pops = G.pendingPlayerEvent!.card.effects.some((effect) => effect.type === "addPops");
      expect(resolvePendingPlayerEvent(G, G.currentPlayer, pops ? targets[0] : undefined).ok).toBe(
        true,
      );
      const { model, layout } = laidOut(G);
      const home = model.tiles.find((t) => t.id === targets[0])!;
      for (const [name, places] of Object.entries(layout.models))
        if (!before.layout.models[name as keyof typeof layout.models])
          for (const p of places)
            expect(Math.hypot(p.x - home.x, p.z - home.y), `${id}: ${name}`).toBeLessThan(R_TOP);
      expect(home.labels.terrain).toContain(G.log.at(-1)!.moment ? `${fate(G, id).name}: ` : "");
      expect(named(layout)).toContain(fate(G, id).name);
    }
  });

  it.each(Object.entries(BARREN))(
    "%s bars the %s and nothing else, for its year",
    (id, terrain) => {
      const G = game();
      G.activeYearCard = year(G, id);
      const { model, layout } = laidOut(G);
      for (const tile of model.tiles) {
        expect(tile.barren).toBe(tile.terrain === terrain);
        expect(layout.barren.has(tile.id)).toBe(tile.barren);
      }
      G.activeYearCard = year(G, "year-festival");
      expect(laidOut(G).layout.barren.size).toBe(0);
    },
  );

  it("stage a year card in every city of every realm, named once a realm", () => {
    for (const id of ["year-plague", "year-festival", "year-ostracism"]) {
      const G = game();
      G.activeYearCard = year(G, id);
      const { model, layout } = laidOut(G);
      const cities = model.tiles.flatMap((t) => t.settlements.filter((s) => s.kind !== "colony"));
      const prop = {
        "year-plague": "pyre",
        "year-festival": "garland",
        "year-ostracism": "ostraka",
      };
      expect(layout.models[prop[id as keyof typeof prop] as "pyre"]).toHaveLength(cities.length);
      expect(named(layout).filter((name) => name === year(G, id).name)).toHaveLength(4);
    }
  });

  it("bar every good in a blockade, ships round each", () => {
    const G = game();
    G.activeYearCard = year(G, "year-blockade");
    const { model, layout } = laidOut(G);
    expect(model.moorings.every((m) => m.barred)).toBe(true);
    expect(layout.circling.warship).toHaveLength(2 * model.moorings.length);
  });

  it.each(["continental", "archipelago", "scenario"] as const)(
    "keep the pirates and the blockade on open water (%s)",
    (board) => {
      const G = createInitialStateFromDefinition(game().definition, 7, board);
      G.phase = "gameplay";
      for (const [id, name, clear] of [
        ["year-piracy", "pirate", 1.1],
        // A blockade keeps to a good, close inshore: outside the tile's own edge.
        ["year-blockade", "warship", 0.9],
      ] as const) {
        G.activeYearCard = year(G, id);
        const { model, layout } = laidOut(G);
        const ships = layout.circling[name] ?? [];
        expect(ships.length).toBeGreaterThanOrEqual(4);
        for (const ship of ships)
          for (const t of model.tiles)
            expect(Math.hypot(t.x - ship.x, t.y - ship.z) - ship.rad).toBeGreaterThan(clear);
      }
    },
  );
});
