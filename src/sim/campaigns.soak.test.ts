import { describe, expect, it } from "vitest";
import { usesLeft } from "../game/core/query";
import { seatList } from "../game/seats";
import { playerDole } from "../game/ideaRules";
import { BEFORE_TRADE, scenario } from "../game/testing/scenario";
import { yearDeckSize } from "../game/year";
import { POLICIES } from "./policies";
import { runGame } from "./runner";

const FOUR_SEATS = seatList({});

describe("campaign soak", () => {
  it("finishes a mixed personality game without illegal moves or action caps", () => {
    let caps = 0;
    // Turns a seat ended short of food while it could still pay for one.
    let shortWithMeans = 0;
    const years = yearDeckSize(scenario({ patch: BEFORE_TRADE }).build());
    const G = runGame({
      seed: 1000,
      mode: "standard",
      policy: POLICIES.master,
      seatPolicies: {
        "0": POLICIES.slaver,
        "1": POLICIES.civic,
        "2": POLICIES.trader,
        "3": POLICIES.master,
      },
      turns: years * FOUR_SEATS.length,
      hooks: {
        onForceEndTurn: () => caps++,
        onMove: (state, player, command) => {
          if (command.type !== "endTurn" || state.pendingHunger?.playerID !== player) return;
          // With no bank, the Dole is the food a seat can buy, while it has uses left.
          if (
            usesLeft(state, player, "dole") !== 0 &&
            state.players[player].resources.influence >= playerDole(state, player).influenceCost
          )
            shortWithMeans++;
        },
      },
    });
    expect(G.phase).toBe("gameOver");
    expect(caps).toBe(0);
    expect(shortWithMeans).toBe(0);
    if (G.gameOverReason === "deckExhausted") expect(G.year).toBe(years);
    else expect(G.gameOverReason).toBe("victoryRace");
  }, 300_000);
});
