import { describe, expect, it } from "vitest";
import { createGame } from "../game/turn";
import { enumerateLegalCommands, transition } from "../game/legalMoves";
import { scenario } from "../game/testing/scenario";
import {
  describeBotDeed,
  describeTileForBanner,
  formatSetupPlacementSentence,
  latestSetupPlacement,
  setupPromptSentence,
} from "./botDeeds";

describe("botDeeds — setup placement narration", () => {
  it("formats tile badges as '<slots> <resource|terrain>'", () => {
    expect(describeTileForBanner({ slots: 5, resource: { type: "wood" }, terrain: "forest" })).toBe(
      "5 wood",
    );
    expect(describeTileForBanner({ slots: 4, resource: { type: "food" }, terrain: "plains" })).toBe(
      "4 food",
    );
    expect(
      describeTileForBanner({ slots: 3, resource: { type: "stone" }, terrain: "mountain" }),
    ).toBe("3 stone");
    expect(describeTileForBanner({ slots: 4, resource: null, terrain: "hill" })).toBe("4 hill");
  });

  it("formats setup placements like 'John placed a Metropolis on the tile 5 wood'", () => {
    expect(
      formatSetupPlacementSentence("John", "capital", {
        slots: 5,
        resource: { type: "wood" },
        terrain: "forest",
      }),
    ).toBe("John placed a Metropolis on the tile 5 wood");

    expect(
      formatSetupPlacementSentence("Nikos", "city", {
        slots: 3,
        resource: { type: "stone" },
        terrain: "mountain",
      }),
    ).toBe("Nikos placed a second City on the tile 3 stone");

    expect(
      formatSetupPlacementSentence("Theron", "colony", {
        slots: 4,
        resource: { type: "food" },
        terrain: "plains",
      }),
    ).toBe("Theron placed a Colony on the tile 4 food");
  });

  it("tracks the latest setup placement directly from state G", () => {
    let G = createGame(42, undefined, "scenario", false);
    expect(latestSetupPlacement(G)).toBeNull();

    const firstMove = enumerateLegalCommands(G, G.currentPlayer).find(
      (cmd) => cmd.type === "placeCapital",
    )!;
    const firstActor = G.currentPlayer;
    const firstRes = transition(G.definition, G, firstActor, firstMove);
    expect(firstRes.ok).toBe(true);
    if (!firstRes.ok) return;
    G = firstRes.state;

    const firstSummary = latestSetupPlacement(G);
    expect(firstSummary).not.toBeNull();
    expect(firstSummary?.seat).toBe(firstActor);
    expect(firstSummary?.kind).toBe("capital");
    expect(firstSummary?.sentence).toMatch(
      new RegExp(
        `^${G.players[firstActor].name} placed a Metropolis on the tile \\d+ (wood|food|stone|hill)$`,
      ),
    );

    // Second player places their metropolis: latestSetupPlacement updates to them.
    const secondMove = enumerateLegalCommands(G, G.currentPlayer).find(
      (cmd) => cmd.type === "placeCapital",
    )!;
    const secondActor = G.currentPlayer;
    const secondRes = transition(G.definition, G, secondActor, secondMove);
    expect(secondRes.ok).toBe(true);
    if (!secondRes.ok) return;
    G = secondRes.state;

    const secondSummary = latestSetupPlacement(G);
    expect(secondSummary?.seat).toBe(secondActor);
    expect(secondSummary?.kind).toBe("capital");
  });

  it("writes icon-friendly setup prompts for single-player and hotseat", () => {
    expect(setupPromptSentence("setupCapital", "Damon", false)).toContain("Metropolis");
    expect(setupPromptSentence("setupCapital", "Damon", true)).toContain("Damon:");
    expect(setupPromptSentence("setupColony", "Damon", false)).toContain("Colony");
  });
});

describe("botDeeds — gameplay narration", () => {
  it("narrates Fate card resolution with the resolved change", () => {
    const G = scenario().opening().build();
    expect(G.pendingPlayerEvent).not.toBeNull();
    const resolveCmd = enumerateLegalCommands(G, G.currentPlayer).find(
      (cmd) => cmd.type === "resolveEvent" && !cmd.decline,
    )!;
    const res = transition(G.definition, G, G.currentPlayer, resolveCmd);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const deed = describeBotDeed(G, res.state, G.currentPlayer, resolveCmd);
    expect(deed.major).toBe(true);
    expect(deed.kicker).toContain("Fate card");
    expect(deed.sentence).toContain(G.pendingPlayerEvent!.card.name);
  });

  it("narrates pop growth and buildings with settlement names", () => {
    const G = scenario()
      .opening()
      .withResources("0", { wood: 20, stone: 20, food: 20, gold: 20 })
      .build();
    G.pendingPlayerEvent = null;
    const tileId = G.players["0"].settlements[0];
    const cmd = { type: "buildBuilding" as const, tileId, buildingId: "marketplace" as const };
    const res = transition(G.definition, G, "0", cmd);
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const deed = describeBotDeed(G, res.state, "0", cmd);
    expect(deed.sentence).toMatch(/^Built a Marketplace in [A-Z][a-z]+/);
    expect(deed.icon).toBe("buildings/marketplace");
  });
});
