import { describe, expect, it } from "vitest";

import {
  buyRiotInsurance,
  getBuyRiotInsuranceStatus,
  resolveRiot,
  resolveRiotPop,
  riotPopNext,
  riotRollReach,
} from "./riot";
import { beginTurnFor, endTurn } from "./turn";
import { applyUnrestAtTurnEnd } from "./unrest";
import { yearDeckSize } from "./year";
import { happinessLevel } from "./happiness";
import { civicCalm } from "./civic";
import { buildBuilding } from "./actions";
import { removePops } from "./tables";
import { owned, scenario } from "./testing/scenario";
import { TEST_OPENING_SETUP } from "./config";
import { mulberry32 } from "./core/rng";
import { collectInvariantViolations } from "./invariants";
import { enumerateLegalCommands } from "./legalMoves";
import type { RulesetPatch } from "./ruleset";
import type { DevCardId, HegemonyState } from "./types";

const P0_CAPITAL = TEST_OPENING_SETUP[0].capital.tileId;

function totalPopsOf(G: HegemonyState, playerID: "0"): number {
  return G.players[playerID].settlements.reduce((sum, tileId) => {
    const settlement = G.board.tiles
      .find((tile) => tile.id === tileId)!
      .settlements.find((candidate) => candidate.owner === playerID)!;
    return sum + settlement.pops.citizens + settlement.pops.freemen + settlement.pops.slaves;
  }, 0);
}

/** Enough Unrest tokens to put player 0's level exactly on the riot line. */
function tokensForRiot(G: HegemonyState): number {
  return happinessLevel(G, "0") - G.ruleset.economy.unrest.riotThreshold;
}

/** An opening where player 0 has committed to ending in a riot. */
function riotingGame() {
  const G = scenario()
    .opening()
    .mutate((draft) => {
      draft.pendingPlayerEvent = null;
      draft.players["0"].unrestTokens = tokensForRiot(draft);
    })
    .build();
  expect(endTurn(G).ok).toBe(true);
  return G;
}

describe("the riot blocks the turn-end handoff", () => {
  it("keeps the acting player until the roll, then passes without another check", () => {
    const G = riotingGame();
    const turn = G.turn;

    expect(G.pendingRiot).not.toBeNull();
    expect(endTurn(G).ok).toBe(false);
    expect(G.currentPlayer).toBe("0");
    expect(G.turn).toBe(turn);

    expect(resolveRiot(G, "0").ok).toBe(true);
    expect(G.pendingRiot).toBeNull();
    expect(G.currentPlayer).toBe("1");
    expect(G.turn).toBe(turn + 1);
    expect(G.players["1"].collectedThisTurn).toBe(true);
  });

  it("collects income and draws before actions, with no second collection after the riot", () => {
    const G = scenario().opening().build();
    G.pendingPlayerEvent = null;
    G.players["0"].collectedThisTurn = false;
    G.players["0"].unrestTokens = tokensForRiot(G);
    beginTurnFor(G, "0");
    expect(G.pendingRiot).toBeNull();
    expect(G.players["0"].collectedThisTurn).toBe(true);
    expect(G.pendingPlayerEvent).toMatchObject({ playerID: "0" });
    G.pendingPlayerEvent = null;
    expect(endTurn(G).ok).toBe(true);
    expect(resolveRiot(G, "0").ok).toBe(true);
    expect(
      G.log.filter((entry) => entry.about === "0" && entry.message.includes("collected")),
    ).toHaveLength(2);
    expect(G.pendingPlayerEvent).toMatchObject({ playerID: "1" });
    expect(
      G.log.some((entry) => entry.message.includes("riot must be faced before the turn passes")),
    ).toBe(true);
  });

  it.each(["calm", "Temple"])("lets %s repair the level before the turn-end check", (repair) => {
    const G = scenario().opening().withHappiness("0", -3).withResources("0", "wealthy").build();
    G.pendingPlayerEvent = null;
    const repaired =
      repair === "calm" ? civicCalm(G, "0", "gold") : buildBuilding(G, "0", P0_CAPITAL, "temple");
    expect(repaired.ok).toBe(true);
    expect(happinessLevel(G, "0")).toBeGreaterThan(-3);
    expect(endTurn(G).ok).toBe(true);
    expect(G.pendingRiot).toBeNull();
    expect(G.currentPlayer).toBe("1");
  });

  it("waits for the last seat's riot before turning the year and opening the Assembly", () => {
    const G = scenario().opening().withHappiness("3", -3).build();
    G.currentPlayer = "3";
    G.pendingPlayerEvent = null;
    const year = G.year;
    expect(endTurn(G).ok).toBe(true);
    expect(G.pendingRiot?.playerID).toBe("3");
    expect(G.year).toBe(year);
    expect(G.assembly).toBeNull();
    expect(resolveRiot(G, "3").ok).toBe(true);
    expect(G.year).toBe(year + 1);
    expect(G.assembly?.resumePlayer).toBe("1");
    expect(G.lastTableRoll).toMatchObject({ playerID: "3", year });
  });

  it("revolts at turn end before the final tally, even if the losses leave a riot level", () => {
    const G = scenario().opening().withResources("0", { food: 100 }).build();
    G.pendingPlayerEvent = null;
    owned(G, P0_CAPITAL, "0").pops = { citizens: 0, freemen: 0, slaves: 8 };
    owned(G, G.players["0"].settlements[1], "0").pops = { citizens: 0, freemen: 0, slaves: 4 };
    G.year = yearDeckSize(G);
    G.yearOpener = "1"; // Seat 0 is last.
    G.yearDrawPile = [];
    expect(happinessLevel(G, "0")).toBe(-6);
    expect(endTurn(G).ok).toBe(true);
    expect(G.players["0"]).toMatchObject({ revolts: 1, popsLostToUnrest: 6 });
    expect(happinessLevel(G, "0")).toBe(-3);
    expect(G.pendingRiot).toBeNull();
    expect(G.lastTableRoll).toBeNull();
    expect(G.phase).toBe("gameOver");
    expect(G.gameOverReason).toBe("deckExhausted");
  });
});

describe("riot insurance", () => {
  it("each option once per riot, all three stack to +3", () => {
    const G = riotingGame();
    G.players["0"].resources.food = 4;
    G.players["0"].resources.influence = 3;

    expect(buyRiotInsurance(G, "0", "breadDole").ok).toBe(true);
    expect(buyRiotInsurance(G, "0", "breadDole").ok).toBe(false);
    expect(buyRiotInsurance(G, "0", "patronage").ok).toBe(true);
    expect(
      buyRiotInsurance(G, "0", "concession", { tileId: P0_CAPITAL, from: "citizens" }).ok,
    ).toBe(true);

    expect(G.pendingRiot?.boughtInsurance).toHaveLength(3);
    expect(G.players["0"].resources.food).toBe(0);
    expect(G.players["0"].resources.influence).toBe(0);
  });

  it("the concession demotes the named pop for free", () => {
    const G = riotingGame();
    const capital = G.board.tiles
      .find((tile) => tile.id === P0_CAPITAL)!
      .settlements.find((candidate) => candidate.owner === "0")!;
    capital.pops = { citizens: 2, freemen: 1, slaves: 0 };
    G.players["0"].resources.influence = 0;

    expect(
      buyRiotInsurance(G, "0", "concession", { tileId: P0_CAPITAL, from: "citizens" }).ok,
    ).toBe(true);

    expect(capital.pops).toEqual({ citizens: 1, freemen: 2, slaves: 0 });
    expect(
      buyRiotInsurance(G, "0", "concession", { tileId: P0_CAPITAL, from: "citizens" }).ok,
    ).toBe(false);
  });

  it("the roll's line carries the riot, its insurance and the reach it bought", () => {
    const G = riotingGame();
    const tokens = G.pendingRiot!.tokensCleared;
    expect(tokens).toBeGreaterThan(0);
    const capital = owned(G, P0_CAPITAL, "0");
    capital.pops.citizens = 2;
    expect(
      buyRiotInsurance(G, "0", "concession", { tileId: P0_CAPITAL, from: "citizens" }).ok,
    ).toBe(true);
    // One insurance strikes the 1 row; the 6 stays the top.
    expect(riotRollReach(G, 1)).toEqual({ lowest: 2, highest: 6 });

    expect(resolveRiot(G, "0").ok).toBe(true);
    const line = G.log.find((entry) => entry.moment?.kind === "riot")!;
    expect(line.about).toBe("0");
    expect(line.moment).toMatchObject({
      kind: "riot",
      roll: G.lastTableRoll!.roll,
      modifier: 1,
      modified: G.lastTableRoll!.modified,
      insurance: ["concession"],
      concessionTileId: P0_CAPITAL,
      tokensCleared: tokens,
    });
  });

  it("the concession takes a citizen and nobody else", () => {
    const G = riotingGame();

    expect(buyRiotInsurance(G, "0", "concession", { tileId: P0_CAPITAL, from: "freemen" }).ok).toBe(
      false,
    );
    expect(G.pendingRiot?.boughtInsurance).toEqual([]);
  });

  it("full insurance makes pop loss impossible (worst case is food or gold)", () => {
    // Deliberate design (Q15): min roll 1 + 3 = 4 — granary (row 4) is the floor.
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const G = riotingGame();
      G.players["0"].resources.food = 20;
      G.players["0"].resources.influence = 10;
      G.players["0"].resources.gold = 20;
      buyRiotInsurance(G, "0", "breadDole");
      buyRiotInsurance(G, "0", "patronage");
      buyRiotInsurance(G, "0", "concession", { tileId: P0_CAPITAL, from: "citizens" });
      const before = totalPopsOf(G, "0");

      // Different rng path per attempt: burn a different number of pre-rolls.
      for (let burn = 0; burn < attempt; burn += 1) {
        G.rng.dice = (G.rng.dice + 1) >>> 0;
      }
      resolveRiot(G, "0");

      expect(G.lastTableRoll?.modified).toBeGreaterThanOrEqual(4);
      // The concession's demotion happened at purchase; the roll itself takes no pops.
      expect(totalPopsOf(G, "0")).toBe(before);
    }
  });
});

describe("the roll", () => {
  it("clears the tokens that caused it, so the same riot does not fire again", () => {
    const G = riotingGame();

    expect(G.players["0"].unrestTokens).toBe(0);
    resolveRiot(G, "0");
    G.players["0"].collectedThisTurn = false;
    applyUnrestAtTurnEnd(G, "0");

    expect(G.pendingRiot).toBeNull();
  });

  it("takes slaves before freemen and freemen before citizens", () => {
    const G = scenario().opening().build();
    const capital = G.board.tiles
      .find((tile) => tile.id === P0_CAPITAL)!
      .settlements.find((candidate) => candidate.owner === "0")!;
    capital.pops = { citizens: 2, freemen: 2, slaves: 1 };
    const slaves = G.players["0"].settlements.reduce(
      (sum, tileId) =>
        sum +
        G.board.tiles
          .find((tile) => tile.id === tileId)!
          .settlements.find((candidate) => candidate.owner === "0")!.pops.slaves,
      0,
    );

    // One more than every slave in the realm: the last loss falls on a freeman.
    expect(removePops(G, "0", slaves + 1).byType).toEqual({ citizens: 0, freemen: 1, slaves });
  });

  it("is deterministic for a fixed seed", () => {
    const run = () => {
      const G = riotingGame();
      resolveRiot(G, "0");
      return { roll: G.lastTableRoll?.roll, pops: totalPopsOf(G, "0"), log: G.log.length };
    };

    expect(run()).toEqual(run());
  });
});

/** Rig the riot's die: the rng state whose next roll is `face`. */
function rigRoll(G: HegemonyState, face: number) {
  for (let state = 1; ; state += 1) {
    if (1 + Math.floor(mulberry32(state).value * 6) === face) {
      G.rng.dice = state;
      return;
    }
  }
}

const devViolations = (G: HegemonyState) =>
  collectInvariantViolations(G, { strictCardConservation: true }).filter((violation) =>
    violation.code.startsWith("cards.dev"),
  );

/** Seat 0 riots holding the named cards, its die set to land on `face`. */
function riotWithCards(face: number, cards: DevCardId[], patch?: RulesetPatch) {
  const build = scenario({ patch }).opening();
  for (const card of cards) build.withDevCard("0", card);
  const G = build
    .mutate((draft) => {
      draft.pendingPlayerEvent = null;
      draft.players["0"].unrestTokens = tokensForRiot(draft);
    })
    .build();
  expect(endTurn(G).ok).toBe(true);
  rigRoll(G, face);
  return G;
}

describe("a riot's card", () => {
  it("asks for each pop the row takes: lose it, or a held card drawn at random", () => {
    // Revolt spreads: two pops.
    const G = riotWithCards(2, ["caravan", "settlers"]);
    const pops = totalPopsOf(G, "0");
    expect(resolveRiot(G, "0").ok).toBe(true);
    expect(G.pendingRiot?.losses).toMatchObject({ owed: 2, left: [], cards: [] });
    expect(G.currentPlayer).toBe("0");
    expect(enumerateLegalCommands(G, "0")).toEqual([
      { type: "resolveRiotPop", pay: "pop" },
      { type: "resolveRiotPop", pay: "card" },
    ]);
    // The die is cast: no more insurance, no second roll.
    expect(getBuyRiotInsuranceStatus(G, "0", "breadDole").reasons).toContain("The die is cast.");
    expect(resolveRiot(G, "0").ok).toBe(false);

    expect(resolveRiotPop(G, "0", "card").ok).toBe(true);
    expect(G.devHands["0"]).toHaveLength(1);
    expect(G.pendingRiot?.losses?.owed).toBe(1);
    expect(totalPopsOf(G, "0")).toBe(pops);
    expect(devViolations(G)).toEqual([]);

    expect(resolveRiotPop(G, "0", "pop").ok).toBe(true);
    expect(totalPopsOf(G, "0")).toBe(pops - 1);
    expect(G.pendingRiot).toBeNull();
    expect(G.currentPlayer).toBe("1");
    expect(G.players["0"].popsLostToUnrest).toBe(1);
    expect(devViolations(G)).toEqual([]);

    const moment = G.log.find((entry) => entry.moment?.kind === "riot")?.moment;
    expect(moment).toMatchObject({ kind: "riot", left: [{ pop: "slaves" }] });
    expect(moment?.kind === "riot" && moment.cards).toHaveLength(1);
    expect(G.lastTableRoll?.outcomes).toEqual([
      "Lost 1 slave.",
      "A held card discarded in place of a pop.",
    ]);
  });

  it("draws the card through the game's rng, after the choice", () => {
    const lost = new Set<string>();
    for (let burn = 0; burn < 12; burn += 1) {
      const G = riotWithCards(3, ["caravan", "settlers"]);
      resolveRiot(G, "0");
      G.rng.dice = (G.rng.dice + burn * 7919) >>> 0;
      const before = structuredClone(G);
      resolveRiotPop(G, "0", "card");
      resolveRiotPop(before, "0", "card");
      // Same state, same card: the draw is seeded, and nothing named it beforehand.
      expect(before.devDiscardPile).toEqual(G.devDiscardPile);
      lost.add(G.devDiscardPile.at(-1)!.split("#")[0]);
    }
    expect([...lost].sort()).toEqual(["caravan", "settlers"]);
  });

  it("still takes the row's buildings and stocks at the roll", () => {
    // The mob torches the works: a pop and a building.
    const G = riotWithCards(1, ["caravan"]);
    owned(G, P0_CAPITAL, "0").buildings = ["temple"];
    resolveRiot(G, "0");
    expect(owned(G, P0_CAPITAL, "0").buildings).toEqual([]);
    expect(G.pendingRiot?.losses?.owed).toBe(1);
    resolveRiotPop(G, "0", "card");
    expect(G.pendingRiot).toBeNull();
    expect(G.lastTableRoll?.outcomes).toEqual([
      "Temple destroyed.",
      "A held card discarded in place of a pop.",
    ]);
  });

  it("keeps what it took, each before and after, for the seat's loss card", () => {
    // The mob torches the works: a building at the roll, then a pop or a card.
    const G = riotWithCards(1, ["caravan", "settlers"]);
    const capital = owned(G, P0_CAPITAL, "0");
    capital.buildings = ["temple", "granary"];
    expect(resolveRiot(G, "0").ok).toBe(true);
    const burned = G.pendingRiot!.losses!.taken;
    expect(burned).toEqual([
      { kind: "building", building: expect.any(String), tileId: P0_CAPITAL, from: 2, to: 1 },
    ]);

    // Row 1's pop and its fallback both ask; one card, then one pop.
    resolveRiotPop(G, "0", "card");
    const next = G.pendingRiot?.losses?.owed ? riotPopNext(G, "0") : null;
    const before = next ? owned(G, next.tileId, "0").pops[next.pop] : 0;
    if (next) resolveRiotPop(G, "0", "pop");
    const moment = G.log.find((entry) => entry.moment?.kind === "riot")!.moment!;
    expect(moment.kind === "riot" && moment.taken).toEqual([
      burned[0],
      { kind: "cards", from: 2, to: 1 },
      ...(next
        ? [{ kind: "pops", tileId: next.tileId, pop: next.pop, from: before, to: before - 1 }]
        : []),
    ]);
  });

  it("keeps a stock's count before and after", () => {
    // Granary sacked: 3 food.
    const G = riotWithCards(4, []);
    G.players["0"].resources.food = 10;
    resolveRiot(G, "0");
    const moment = G.log.find((entry) => entry.moment?.kind === "riot")!.moment!;
    expect(moment.kind === "riot" && moment.taken).toEqual([
      { kind: "stock", resource: "food", from: 10, to: 7 },
    ]);
  });

  it("takes the rest of the pops once the hand is empty", () => {
    const G = riotWithCards(2, ["caravan"]);
    const pops = totalPopsOf(G, "0");
    resolveRiot(G, "0");
    resolveRiotPop(G, "0", "card");
    expect(G.pendingRiot).toBeNull();
    expect(totalPopsOf(G, "0")).toBe(pops - 1);
    expect(G.devHands["0"]).toEqual([]);
  });

  it.each([
    ["holds no card", [] as DevCardId[], undefined],
    ["has the rule switched off", ["caravan"] as DevCardId[], { devCards: { riotCard: false } }],
  ])("takes the pops at the roll when the seat %s", (_, cards, patch) => {
    const G = riotWithCards(2, cards, patch);
    const pops = totalPopsOf(G, "0");
    expect(resolveRiot(G, "0").ok).toBe(true);
    expect(G.pendingRiot).toBeNull();
    expect(G.currentPlayer).toBe("1");
    expect(totalPopsOf(G, "0")).toBe(pops - 2);
    expect(G.devHands["0"]).toHaveLength(cards.length);
  });

  it("leaves a revolt alone: half the slaves go, and no card stands in", () => {
    const G = scenario().opening().withDevCard("0", "caravan").build();
    G.pendingPlayerEvent = null;
    owned(G, P0_CAPITAL, "0").pops = { citizens: 0, freemen: 0, slaves: 8 };
    owned(G, G.players["0"].settlements[1], "0").pops = { citizens: 0, freemen: 0, slaves: 4 };
    expect(happinessLevel(G, "0")).toBe(-6);
    expect(endTurn(G).ok).toBe(true);
    expect(G.players["0"]).toMatchObject({ revolts: 1, popsLostToUnrest: 6 });
    expect(G.pendingRiot).toBeNull();
    expect(G.devHands["0"]).toHaveLength(1);
    // The card lists each settlement's slaves before and after.
    const moment = G.log.find((entry) => entry.moment?.kind === "revolt")!.moment!;
    const taken = moment.kind === "revolt" ? (moment.taken ?? []) : [];
    expect(taken.every((loss) => loss.kind === "pops" && loss.pop === "slaves")).toBe(true);
    expect(taken.reduce((sum, loss) => sum + loss.from - loss.to, 0)).toBe(6);
    expect(taken.find((loss) => loss.kind === "pops" && loss.tileId === P0_CAPITAL)?.from).toBe(8);
  });
});
