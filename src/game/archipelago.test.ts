import { describe, expect, it } from "vitest";

import { ARCHIPELAGO_LIMITS, checkArchipelago, generateArchipelago } from "./archipelago";
import { deriveBankRates } from "./bank";
import { getTerrainDeck } from "./content";
import { mulberry32 } from "./core/rng";
import { createGameDefinition, createModeDefinition } from "./definition";
import { enumerateLegalCommands, transition } from "./legalMoves";
import { assertGameInvariants } from "./invariants";
import { hexDistance } from "./mapTopology";
import { boardRulesetPatch, deriveRuleset } from "./ruleset";
import { canPlaceColonyOnTile } from "./settlement";
import { createInitialStateFromDefinition } from "./state";
import { colonyOn } from "./testing/scenario";
import type { HexTile, PlayerId } from "./types";

const DEFINITION = createModeDefinition("standard");
const DECK = getTerrainDeck(DEFINITION.content);
/** The rules a game on the Archipelago board plays by: the board's own patch. */
const ARCHIPELAGO_RULES = createGameDefinition({
  ruleset: deriveRuleset(DEFINITION.ruleset, boardRulesetPatch("archipelago")!),
  content: DEFINITION.content,
});
const SEEDS = Array.from({ length: 200 }, (_, index) => index + 1);
const SETUP_SEEDS = [...Array.from({ length: 32 }, (_, index) => index + 1), 110, 232, 243, 282];
const BOARDS = SEEDS.map((seed) => ({ seed, board: generateArchipelago(seed, DECK) }));

const cardsOf = (tiles: readonly Pick<HexTile, "terrain" | "slots">[]) =>
  tiles.map(({ terrain, slots }) => `${terrain}:${slots}`).sort();

describe("archipelago generator", () => {
  it("meets every limit and lays the whole deck on 200 seeds", () => {
    for (const { seed, board } of BOARDS) {
      expect(checkArchipelago(board.tiles, ARCHIPELAGO_LIMITS), `seed ${seed}`).toEqual([]);
      expect(cardsOf(board.tiles)).toEqual(cardsOf(DECK));
      expect(new Set(board.tiles.map((tile) => tile.id)).size).toBe(DECK.length);
    }
  });

  it("deals the oracle onto an island with two settleable tiles beside it, on 200 seeds", () => {
    const cells = new Set<string>();
    for (const { seed, board } of BOARDS) {
      const oracle = board.tiles.find((tile) => tile.terrain === "oracle")!;
      const byId = new Map(board.tiles.map((tile) => [tile.id, tile]));
      const holding = board.layout.islands.filter((island) => island.includes(oracle.id));
      expect(holding, `seed ${seed}`).toHaveLength(1);
      const settleable = holding[0].filter((id) => byId.get(id)!.terrain !== "oracle");
      expect(settleable.length, `seed ${seed}`).toBeGreaterThanOrEqual(2);
      cells.add(oracle.id);
    }
    // Dealt like any card, not set at the centre.
    expect(cells.size).toBeGreaterThan(50);
  });

  it("flags an island with fewer than two settleable tiles", () => {
    const tiles = generateArchipelago(1, DECK).tiles;
    const oracle = tiles.find((tile) => tile.terrain === "oracle")!;
    const beside = tiles.find((tile) => hexDistance(tile, oracle) === 1)!;
    // The oracle and one neighbour, cut off from the rest of their island.
    const cut = tiles.filter(
      (tile) =>
        tile === oracle ||
        tile === beside ||
        (hexDistance(tile, oracle) > 1 && hexDistance(tile, beside) > 1),
    );
    expect(checkArchipelago(cut, ARCHIPELAGO_LIMITS)).toContainEqual(
      "an island with fewer than two settleable tiles",
    );
  });

  it("lays a match's board from its seed, goods and bank rates included", () => {
    const G = createInitialStateFromDefinition(DEFINITION, 7, "archipelago");
    expect(createInitialStateFromDefinition(DEFINITION, 7, "archipelago")).toEqual(G);
    expect(checkArchipelago(G.board.tiles, ARCHIPELAGO_LIMITS)).toEqual([]);
    expect(G.board.luxuries).toHaveLength(7);
    expect(G.bank).toEqual(deriveBankRates(G.board.tiles, G.ruleset.economy.bank));
    expect(createInitialStateFromDefinition(DEFINITION, 8, "archipelago").board.tiles).not.toEqual(
      G.board.tiles,
    );
    assertGameInvariants(G, { strictCardConservation: true });
  });

  it.each([
    ["the board's hop 3", ARCHIPELAGO_RULES],
    ["any shore", DEFINITION],
  ])("gives four legal starts with room to grow across matches, %s", (_, definition) => {
    for (const seed of SETUP_SEEDS) {
      let G = createInitialStateFromDefinition(definition, seed, "archipelago");
      let pick = seed;
      while (G.phase === "setupCapital" || G.phase === "setupColony") {
        const commands = enumerateLegalCommands(G, G.currentPlayer);
        expect(commands.length, `seed ${seed}, ${G.phase}`).toBeGreaterThan(0);
        const draw = mulberry32(pick);
        pick = draw.state;
        const result = transition(
          G.definition,
          G,
          G.currentPlayer,
          commands[Math.floor(draw.value * commands.length)],
        );
        expect(result.ok).toBe(true);
        if (result.ok) G = result.state;
      }
      assertGameInvariants(G);

      for (const player of ["0", "1", "2", "3"] as PlayerId[]) {
        expect(G.players[player].settlements).toHaveLength(2);
        const room = G.board.tiles.filter(
          (tile) => canPlaceColonyOnTile(G, player, tile).can && tile.slots > 0,
        );
        expect(room.length, `seed ${seed}, seat ${player}`).toBeGreaterThan(0);
      }
    }
  });

  it("holds every island within the span and draws all three shapes on 200 seeds", () => {
    const shapes = new Set<string>();
    for (const { seed, board } of BOARDS) {
      const byId = new Map(board.tiles.map((tile) => [tile.id, tile]));
      board.shapes.forEach((shape) => shapes.add(shape));
      for (const island of board.layout.islands) {
        const cells = island.map((id) => byId.get(id)!);
        const span = Math.max(...cells.flatMap((a) => cells.map((b) => hexDistance(a, b))));
        expect(span, `seed ${seed}`).toBeLessThanOrEqual(ARCHIPELAGO_LIMITS.islandSpan);
      }
    }
    expect([...shapes].sort()).toEqual(["bent", "line", "round"]);
  });

  it("flags an island wider than the span", () => {
    const board = BOARDS[0].board;
    expect(checkArchipelago(board.tiles, { ...ARCHIPELAGO_LIMITS, islandSpan: 1 })).toContainEqual(
      expect.stringMatching(/^an island spanning/),
    );
  });

  it("draws the same board from the same seed", () => {
    expect(generateArchipelago(42, DECK)).toEqual(BOARDS[41].board);
    expect(BOARDS[41].board.tiles).not.toEqual(BOARDS[42].board.tiles);
  });

  // Seeds 232, 243 and 282 laid a group four hexes from the rest while the reach was three.
  it("leaves no land out of the board's sea reach across sampled and regression seeds", () => {
    for (const seed of SETUP_SEEDS) {
      const G = createInitialStateFromDefinition(ARCHIPELAGO_RULES, seed, "archipelago");
      const land = G.board.tiles.filter((tile) => tile.terrain !== "oracle");
      // Everything one seat could ever found from its first colony, by the founding rule.
      const held = new Set([colonyOn(G, "0", land[0].id).tileId]);
      for (let grew = true; grew;) {
        grew = false;
        for (const tile of land) {
          if (held.has(tile.id) || !canPlaceColonyOnTile(G, "0", tile).can) continue;
          colonyOn(G, "0", tile.id);
          held.add(tile.id);
          grew = true;
        }
      }
      expect(held.size, `seed ${seed}`).toBe(land.length);
    }
  });

  it("flags a group no channel joins to the others", () => {
    // Seed 110 under the old limit of three sea cells: one group lies four hexes away.
    const wider = { ...ARCHIPELAGO_LIMITS, channelGap: { min: 2, max: 3 } };
    const board = generateArchipelago(110, DECK, wider);
    expect(checkArchipelago(board.tiles, wider)).toEqual([]);
    expect(checkArchipelago(board.tiles, ARCHIPELAGO_LIMITS)).toEqual([
      "a group out of reach of the others",
    ]);
  });

  it("joins groups by channels the board's sea reach can cross", () => {
    expect(ARCHIPELAGO_LIMITS.channelGap.max + 1).toBeLessThanOrEqual(
      ARCHIPELAGO_RULES.ruleset.placement.seaReach!,
    );
  });

  it("deals a fallback board that passes when every draw fails", () => {
    for (const seed of SEEDS.slice(0, 16)) {
      const board = generateArchipelago(seed, DECK, { ...ARCHIPELAGO_LIMITS, draws: 0 });
      expect(board.fallback).toBe(true);
      expect(checkArchipelago(board.tiles, ARCHIPELAGO_LIMITS), `seed ${seed}`).toEqual([]);
      expect(cardsOf(board.tiles)).toEqual(cardsOf(DECK));
    }
  });
});

describe("the Archipelago board's settings", () => {
  it("hops 3 hexes across water unless the patch given sets the reach", () => {
    expect(boardRulesetPatch("archipelago")).toEqual({ placement: { seaReach: 3 } });
    expect(boardRulesetPatch("archipelago", { victory: { years: 6 } })).toEqual({
      placement: { seaReach: 3 },
      victory: { years: 6 },
    });
    expect(boardRulesetPatch("archipelago", { placement: { seaReach: 4 } })).toEqual({
      placement: { seaReach: 4 },
    });
    expect(boardRulesetPatch("archipelago", { placement: { seaReach: null } })).toEqual({
      placement: { seaReach: null },
    });
    expect(ARCHIPELAGO_RULES.ruleset.placement.seaReach).toBe(3);
  });

  it("leaves Continental and Scenario with any shore, and lets Continental share tiles", () => {
    expect(boardRulesetPatch("scenario")).toBeNull();
    expect(boardRulesetPatch("scenario", { victory: { years: 6 } })).toEqual({
      victory: { years: 6 },
    });
    expect(boardRulesetPatch("continental", { victory: { years: 6 } })).toEqual({
      placement: { maxColoniesPerTile: 2 },
      victory: { years: 6 },
    });
    expect(DEFINITION.ruleset.placement.seaReach).toBeNull();
    expect(DEFINITION.ruleset.placement.maxColoniesPerTile).toBe(1);
  });
});
