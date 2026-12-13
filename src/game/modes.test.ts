import { describe, expect, it } from "vitest";

import { getAuthoredGameContent } from "./content";
import { createGameDefinition } from "./definition";
import { takeNationalIdea } from "./ideas";
import { seatList } from "./seats";
import { createInitialState, placeCapital, placeCity, placeColony } from "./rules";
import { DEFAULT_RULESET, GAME_MODES, deriveRuleset, setupCapitalCount } from "./ruleset";
import { createInitialStateFromDefinition } from "./state";
import { advanceSetupTurn } from "./turn";
import type { HegemonyState, PlayerId, Pops, SettlementKind } from "./types";

const FOUR_SEATS = seatList({});

// Try each tile until a setup placement succeeds. Safe because placeCapital/placeColony
// validate fully before mutating, so a rejected attempt leaves the state untouched.
function placeAny(G: HegemonyState, playerID: PlayerId, kind: SettlementKind): boolean {
  const pops: Pops =
    kind === "colony"
      ? { citizens: 0, freemen: 0, slaves: 2 }
      : kind === "capital"
        ? { citizens: 1, freemen: 2, slaves: 1 }
        : { citizens: 1, freemen: 1, slaves: 1 };
  const place = kind === "colony" ? placeColony : kind === "city" ? placeCity : placeCapital;

  for (const tile of G.board.tiles) {
    if (place(G, playerID, tile.id, pops).ok) {
      return true;
    }
  }
  return false;
}

// The draft is exclusive: each seat takes its own Idea.
const DRAFT = [
  "assembly-brokers",
  "city-pioneers",
  "harbour-planning",
  "frontier-charter",
] as const;

// Drive a full setup for whatever ruleset the game was created with, one placement per turn.
function runSetup(G: HegemonyState) {
  let guard = 0;
  while (G.phase !== "gameplay" && guard++ < 500) {
    const player = G.currentPlayer;
    if (G.phase === "setupIdeas") {
      const ideaId = DRAFT[Number(player)];
      expect(takeNationalIdea(G, player, ideaId).ok).toBe(true);
      continue;
    }
    const kind = G.ruleset.setup[G.players[player].settlements.length];
    expect(placeAny(G, player, kind)).toBe(true);
    advanceSetupTurn(G);
  }
}

describe("game modes / ruleset seam", () => {
  it("deriveRuleset overrides only the patched values, deep-merging the rest", () => {
    const derived = deriveRuleset(DEFAULT_RULESET, { startingResources: { wood: 40 } });

    expect(derived.startingResources.wood).toBe(40);
    expect(derived.startingResources.stone).toBe(DEFAULT_RULESET.startingResources.stone);
    expect(derived.setup).toEqual(DEFAULT_RULESET.setup);
    expect(derived.economy).toEqual(DEFAULT_RULESET.economy);
    expect(DEFAULT_RULESET.startingResources.wood).not.toBe(40); // base is untouched
  });

  it("registers standard, fast-start, and deathmatch modes", () => {
    expect(GAME_MODES.standard.ruleset.setup).toEqual(["capital", "colony"]);
    expect(GAME_MODES.fastStart.ruleset.startingResources.wood).toBe(16);
    expect(GAME_MODES.fastStart.ruleset.setup).toEqual(["capital", "colony"]);
    expect(GAME_MODES.deathmatch.ruleset.setup).toEqual(["capital", "colony", "colony", "colony"]);
    expect(setupCapitalCount(GAME_MODES.deathmatch.ruleset)).toBe(1);
  });

  it("standard setup: each player places a metropolis and a founding colony, then gameplay begins", () => {
    const G = createInitialState(1, GAME_MODES.standard.ruleset);
    runSetup(G);

    expect(G.phase).toBe("gameplay");
    for (const id of FOUR_SEATS) {
      expect(G.players[id].settlements).toHaveLength(2);
    }
  });

  it("a game whose content has no Ideas goes from setup to play with no draft", () => {
    const definition = createGameDefinition({
      ruleset: GAME_MODES.standard.ruleset,
      content: { ...getAuthoredGameContent(), nationalIdeas: [] },
    });
    const G = createInitialStateFromDefinition(definition, 1);
    runSetup(G);

    expect(G.phase).toBe("gameplay");
    expect(G.currentPlayer).toBe(G.yearOpener);
    expect(FOUR_SEATS.flatMap((id) => G.players[id].nationalIdeas)).toEqual([]);
  });

  it("deathmatch setup: the data-driven sequence makes each player place one capital and three colonies", () => {
    const G = createInitialState(1, GAME_MODES.deathmatch.ruleset);
    runSetup(G);

    expect(G.phase).toBe("gameplay");
    for (const id of FOUR_SEATS) {
      expect(G.players[id].settlements).toHaveLength(4);
    }
  });
});
