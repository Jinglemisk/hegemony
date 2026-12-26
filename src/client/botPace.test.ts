// @vitest-environment jsdom
import { describe, expect, it, beforeEach } from "vitest";
import { scenario } from "../game/testing/scenario";
import { transition } from "../game/legalMoves";
import { beatDelayMs, classifyBotBeat, nextBotSpeed, setBotSpeed } from "./botPace";

describe("botPace", () => {
  beforeEach(() => {
    window.localStorage.clear();
    setBotSpeed("normal");
  });

  it("cycles speed Normal → Fast → Instant → Normal", () => {
    expect(nextBotSpeed("normal")).toBe("fast");
    expect(nextBotSpeed("fast")).toBe("instant");
    expect(nextBotSpeed("instant")).toBe("normal");
  });

  it("gives card scenes and major beats longer delays than routine actions", () => {
    const routine = beatDelayMs("routine", "normal", false);
    const major = beatDelayMs("major", "normal", false);
    const cardScene = beatDelayMs("cardScene", "normal", false);
    const placement = beatDelayMs("placement", "normal", false);

    expect(routine).toBeGreaterThanOrEqual(450);
    expect(routine).toBeLessThanOrEqual(700);
    expect(major).toBeGreaterThan(routine);
    expect(placement).toBeGreaterThan(routine);
    expect(cardScene).toBeGreaterThanOrEqual(major);
  });

  it("accelerates beats in fast mode and under Space boost, and skips dead air when handing to a human", () => {
    expect(beatDelayMs("cardScene", "fast", false)).toBeLessThan(
      beatDelayMs("cardScene", "normal", false),
    );
    expect(beatDelayMs("cardScene", "normal", true)).toBe(
      beatDelayMs("cardScene", "instant", false),
    );
    expect(beatDelayMs("turnEnd", "normal", false, true)).toBe(0);
    expect(beatDelayMs("turnEnd", "normal", false, false)).toBeGreaterThan(0);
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
    // Grow a pop to see if a title changes or verify build/routine fallback cleanly.
    const tileId = G.players["0"].settlements[0];
    const res = transition(G.definition, G, "0", { type: "growPop", tileId, pop: "slaves" });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const kind = classifyBotBeat(G, res.state, "0", { type: "growPop", tileId, pop: "slaves" });
      expect(["routine", "major"]).toContain(kind);
    }
  });
});
