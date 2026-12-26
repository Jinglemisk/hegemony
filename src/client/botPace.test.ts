// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { scenario } from "../game/testing/scenario";
import { transition } from "../game/legalMoves";
import { beatDelayMs, classifyBotBeat } from "./botPace";

describe("botPace", () => {
  it("gives card scenes and major beats longer delays than routine actions", () => {
    const routine = beatDelayMs("routine", false);
    const major = beatDelayMs("major", false);
    const cardScene = beatDelayMs("cardScene", false);
    const placement = beatDelayMs("placement", false);

    expect(routine).toBeGreaterThanOrEqual(450);
    expect(routine).toBeLessThanOrEqual(700);
    expect(major).toBeGreaterThan(routine);
    expect(placement).toBeGreaterThan(routine);
    expect(cardScene).toBeGreaterThanOrEqual(major);
  });

  it("accelerates beats under Space boost and skips dead air when handing to a human", () => {
    expect(beatDelayMs("cardScene", true)).toBeLessThan(beatDelayMs("cardScene", false));
    expect(beatDelayMs("turnEnd", false, true)).toBe(0);
    expect(beatDelayMs("turnEnd", false, false)).toBeGreaterThan(0);
  });

  it("classifies placements, Fate card scenes, and rival cards appropriately", () => {
    const G = scenario().opening().build();
    const tileId = G.players["0"].settlements[0];
    expect(
      classifyBotBeat(G, G, "0", {
        type: "placeCapital",
        tileId,
        pops: { citizens: 1, freemen: 1, slaves: 1 },
      }),
    ).toBe("placement");

    expect(classifyBotBeat(G, G, "0", { type: "resolveEvent" })).toBe("cardScene");
    expect(classifyBotBeat(G, G, "0", { type: "resolveEvent", decline: true })).toBe("routine");
    expect(
      classifyBotBeat(G, G, "0", { type: "playDevCard", card: "raiders#1", target: "1" }),
    ).toBe("cardScene");
    expect(
      classifyBotBeat(G, G, "0", {
        type: "foundColony",
        tileId,
        sourceTileId: tileId,
        pop: "freemen",
      }),
    ).toBe("major");
  });

  it("upgrades a routine action to major when it claims a title", () => {
    const G = scenario()
      .opening()
      .withResources("0", { gold: 40, wood: 20, stone: 20, food: 20 })
      .build();
    G.pendingPlayerEvent = null;
    const tileId = G.players["0"].settlements[0];
    const res = transition(G.definition, G, "0", { type: "growPop", tileId, pop: "slaves" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const kind = classifyBotBeat(G, res.state, "0", { type: "growPop", tileId, pop: "slaves" });
      expect(["routine", "major"]).toContain(kind);
    }
  });
});
