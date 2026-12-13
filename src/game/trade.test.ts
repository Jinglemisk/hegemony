import { describe, expect, it } from "vitest";

import { outOfTurnActors } from "./actors";
import { baseVoteWeight, openAssembly } from "./assembly/assembly";
import { TEST_OPENING_SETUP } from "./config";
import { seatList } from "./seats";
import { standingHappiness } from "./happiness";
import { collectInvariantViolations } from "./invariants";
import { enumerateLegalCommands, transition } from "./legalMoves";
import type { GameCommand } from "./legalMoves";
import { getPlayDevCardStatus } from "./devCards";
import { luxuryHappinessBonus } from "./luxury";
import { projectForPlayer } from "./projection";
import { settlementCapacity } from "./settlement";
import { owned, portBeside, scenario } from "./testing/scenario";
import { TRADE_RESOURCES, tradeLean } from "./trade";
import { titleHolders } from "./victory";
import { calculateIncome } from "./economy/income";
import { realmPops } from "./core/query";
import type { HegemonyState, PlayerId, Pops, TradeBundle, TradePlaces, TradeTerms } from "./types";

const FOUR_SEATS = seatList({});

// Player trade (rules.md, Trade): offers to the table or named seats,
// answers out of turn, and the first accept settles: one settlement that rechecks both
// sides and moves everything.

const NONE: Pops = { citizens: 0, freemen: 0, slaves: 0 };
const capital = (seat: PlayerId) => TEST_OPENING_SETUP[Number(seat)].capital.tileId;
const colony = (seat: PlayerId) => TEST_OPENING_SETUP[Number(seat)].colony.tileId;

function side(resources: TradeBundle["resources"] = {}, more: Partial<TradeBundle> = {}) {
  return { resources, goods: [], pops: { ...NONE }, cards: 0, ...more };
}
function terms(give: TradeBundle, get: TradeBundle): TradeTerms {
  return { give, get };
}

/** Seat 0's turn with nothing pending and stocks to trade. */
function turn(): HegemonyState {
  const G = scenario()
    .opening()
    .withResources("0", { wood: 6, stone: 2, food: 4, gold: 3, influence: 2 })
    .withResources("1", { wood: 0, stone: 4, food: 6, gold: 5, influence: 1 })
    .withResources("2", { wood: 1, stone: 1, food: 2, gold: 2, influence: 3 })
    .withResources("3", { wood: 2, stone: 0, food: 0, gold: 1, influence: 0 })
    .mutate((draft) => {
      draft.pendingPlayerEvent = null;
      draft.pendingRiot = null;
    })
    .build();
  expect(G.currentPlayer).toBe("0");
  return G;
}

function act(G: HegemonyState, actor: PlayerId, command: GameCommand): HegemonyState {
  const result = transition(G.definition, G, actor, command);
  expect(result.ok, `${actor} ${JSON.stringify(command)}: ${result.ok ? "" : result.reasons}`).toBe(
    true,
  );
  if (!result.ok) throw new Error(result.reasons.join(" "));
  return result.state;
}

function refused(G: HegemonyState, actor: PlayerId, command: GameCommand): string[] {
  const result = transition(G.definition, G, actor, command);
  expect(result.ok).toBe(false);
  return result.ok ? [] : result.reasons;
}

function offer(
  G: HegemonyState,
  actor: PlayerId,
  t: TradeTerms,
  to: PlayerId[] = [],
  places: TradePlaces = {},
) {
  const next = act(G, actor, { type: "tradeOffer", to, terms: t, places });
  return { G: next, id: next.offers.at(-1)!.id };
}

function accept(id: string, places: TradePlaces = {}): GameCommand {
  return { type: "tradeAnswer", offerId: id, answer: { kind: "accept", places } };
}

function tableTotals(G: HegemonyState) {
  return Object.fromEntries(
    TRADE_RESOURCES.map((resource) => [
      resource,
      FOUR_SEATS.reduce((sum, seat) => sum + G.players[seat].resources[resource], 0),
    ]),
  );
}

function tablePops(G: HegemonyState) {
  return FOUR_SEATS.reduce((sum, seat) => {
    const pops = realmPops(G, seat);
    return sum + pops.citizens + pops.freemen + pops.slaves;
  }, 0);
}

describe("player trade", () => {
  it("settles atomically: exactly the named stocks move and every table total holds", () => {
    let G = turn();
    const before = tableTotals(G);
    const made = offer(G, "0", terms(side({ wood: 2 }), side({ food: 1, gold: 1 })));
    G = made.G;
    expect(G.offers[0]).toMatchObject({ from: "0", to: ["1", "2", "3"], toTable: true });

    G = act(G, "1", accept(made.id));

    expect(G.players["0"].resources).toMatchObject({ wood: 4, food: 5, gold: 4 });
    expect(G.players["1"].resources).toMatchObject({ wood: 2, food: 5, gold: 4 });
    expect(G.players["2"].resources).toMatchObject({ wood: 1, food: 2, gold: 2 });
    expect(tableTotals(G)).toEqual(before);
    expect(G.offers).toEqual([]);
    expect(G.log.at(-1)?.moment).toMatchObject({ kind: "trade", from: "0", partner: "1" });
    expect(collectInvariantViolations(G)).toEqual([]);
  });

  it("trades with the first seat to accept, and a counter dies with the offer", () => {
    let G = turn();
    const made = offer(G, "0", terms(side({ wood: 2 }), side({ gold: 1 })));
    G = act(made.G, "3", {
      type: "tradeAnswer",
      offerId: made.id,
      answer: { kind: "counter", terms: terms(side({ wood: 1 }), side({ gold: 1 })), places: {} },
    });
    G = act(G, "2", accept(made.id));
    expect(G.players["2"].resources).toMatchObject({ wood: 3, gold: 1 });
    expect(G.offers).toEqual([]);
    expect(refused(G, "1", accept(made.id))).toEqual(["This player is not an eligible actor."]);
    expect(
      refused(G, "0", { type: "tradeSettle", offerId: made.id, partner: "3", places: {} }),
    ).toEqual(["That offer is closed."]);
  });

  it("lets nobody give what it does not hold, so a seat short of food gives no food", () => {
    const G = turn();
    // Short of food after income: the seat can take food but give none.
    G.players["0"].resources.food = -2;
    expect(
      refused(G, "0", {
        type: "tradeOffer",
        to: [],
        terms: terms(side({ food: 1 }), side({ wood: 1 })),
        places: {},
      }),
    ).toContain("Holds 0 food, not 1.");
    const made = offer(G, "0", terms(side({ stone: 2 }), side({ food: 2 })));
    // Seat 3 holds no food: it cannot accept, though it may decline.
    expect(refused(made.G, "3", accept(made.id))).toContain("Holds 0 food, not 2.");
    const settled = act(made.G, "2", accept(made.id));
    expect(settled.players["0"].resources.food).toBe(0);
    expect(settled.players["2"].resources.food).toBe(0);
  });

  it("moves each good's happiness, and Beloved, with the goods", () => {
    let G = turn();
    // Three goods lift seat 0 from the opening's level to Beloved's minimum and past it.
    const goods = G.board.luxuries.slice(0, 3);
    for (const good of goods) {
      good.owner = "0";
      good.claimedAtSettlementId = owned(G, capital("0"), "0").id;
    }
    expect(titleHolders(G).beloved).toBe("0");
    const per = G.ruleset.economy.luxury.happinessPerGood;
    const levels = { "0": standingHappiness(G, "0"), "1": standingHappiness(G, "1") };

    // A good goes only to a seat with a Port beside it.
    for (const good of goods) portBeside(G, "1", good);
    const ids = goods.map((good) => good.id);
    const made = offer(G, "0", terms(side({}, { goods: ids }), side({ gold: 5 })), ["1"]);
    G = act(made.G, "1", accept(made.id));

    expect(G.board.luxuries.slice(0, 3).map((good) => good.owner)).toEqual(["1", "1", "1"]);
    expect(luxuryHappinessBonus(G, "0")).toBe(0);
    expect(luxuryHappinessBonus(G, "1")).toBe(3 * per);
    expect(standingHappiness(G, "0")).toBe(levels["0"] - 3 * per);
    expect(standingHappiness(G, "1")).toBe(levels["1"] + 3 * per);
    expect(titleHolders(G).beloved).toBe("1");
  });

  it("offers a good only to a seat with a Port beside it", () => {
    const G = turn();
    const good = G.board.luxuries[0];
    portBeside(G, "0", good);
    good.owner = "0";
    good.claimedAtSettlementId = owned(G, good.tileIds[0], "0").id;
    const sale = terms(side({}, { goods: [good.id] }), side({ gold: 2 }));
    const toNikos: GameCommand = { type: "tradeOffer", to: ["1"], terms: sale, places: {} };

    expect(refused(G, "0", toNikos)).toEqual(["Nikos has no Port beside Tyrian Dye."]);
    // The table takes in every rival, each of which needs one.
    portBeside(G, "1", good);
    expect(refused(G, "0", { ...toNikos, to: [] })).toEqual([
      "Theron has no Port beside Tyrian Dye.",
      "Kyros has no Port beside Tyrian Dye.",
    ]);

    const made = offer(G, "0", sale, ["1"]);
    const settled = act(made.G, "1", accept(made.id));
    expect(settled.board.luxuries[0].owner).toBe("1");
    expect(luxuryHappinessBonus(settled, "1")).toBe(G.ruleset.economy.luxury.happinessPerGood);

    // Asking for a good needs a Port beside it too.
    expect(
      refused(settled, "0", {
        type: "tradeOffer",
        to: ["2"],
        terms: terms(side({ wood: 1 }), side({}, { goods: [G.board.luxuries[1].id] })),
        places: {},
      }),
    ).toContain("No Port beside Pearls to take it.");
  });

  it("rechecks at settlement when two open offers spend the same goods", () => {
    let G = turn();
    const first = offer(G, "0", terms(side({ wood: 6 }), side({ stone: 2 })));
    const second = offer(first.G, "0", terms(side({ wood: 6 }), side({ gold: 2 })));
    G = act(second.G, "1", accept(first.id));
    expect(refused(G, "2", accept(second.id))).toContain(
      "Damon can no longer trade: Holds 0 wood, not 6.",
    );
    // The second offer stands, to its own recheck; withdrawing closes it.
    expect(G.offers.map((open) => open.id)).toEqual([second.id]);
    G = act(G, "0", { type: "tradeWithdraw", offerId: second.id });
    expect(G.offers).toEqual([]);
  });

  it("lets only the named seats answer, out of turn and only with an answer", () => {
    const made = offer(turn(), "0", terms(side({ wood: 1 }), side({ stone: 1 })), ["2"]);
    const G = made.G;
    expect(G.offers[0]).toMatchObject({ to: ["2"], toTable: false });
    // Every seat sees it.
    expect(projectForPlayer(G.definition, G, "3").state.offers).toHaveLength(1);
    expect(outOfTurnActors(G)).toEqual([{ seat: "2", commands: ["tradeAnswer"] }]);

    expect(
      refused(G, "1", { type: "tradeAnswer", offerId: made.id, answer: { kind: "decline" } }),
    ).toEqual(["This player is not an eligible actor."]);
    expect(refused(G, "2", { type: "endTurn" })).toEqual(["This player is not an eligible actor."]);
    expect(enumerateLegalCommands(G, "2")).toEqual([
      { type: "tradeAnswer", offerId: made.id, answer: { kind: "accept", places: {} } },
      { type: "tradeAnswer", offerId: made.id, answer: { kind: "decline" } },
    ]);
    expect(enumerateLegalCommands(G, "1")).toEqual([]);

    const answered = act(G, "2", {
      type: "tradeAnswer",
      offerId: made.id,
      answer: { kind: "decline" },
    });
    expect(outOfTurnActors(answered)).toEqual([]);
    expect(
      refused(answered, "2", {
        type: "tradeAnswer",
        offerId: made.id,
        answer: { kind: "decline" },
      }),
    ).toEqual(["This player is not an eligible actor."]);
  });

  it("settles a counter on the counter's terms", () => {
    let G = turn();
    const made = offer(G, "0", terms(side({ wood: 2 }), side({ stone: 2 })));
    const counter = terms(side({ wood: 3 }), side({ stone: 2 }));
    G = act(made.G, "1", {
      type: "tradeAnswer",
      offerId: made.id,
      answer: { kind: "counter", terms: counter, places: {} },
    });
    G = act(G, "0", { type: "tradeSettle", offerId: made.id, partner: "1", places: {} });
    expect(G.players["0"].resources).toMatchObject({ wood: 3, stone: 4 });
    expect(G.players["1"].resources).toMatchObject({ wood: 3, stone: 2 });
  });

  it("refuses pops with no room at the receiving settlement, counting pops on the way", () => {
    const G = turn();
    const target = owned(G, capital("1"), "1");
    // The capital has room for one more, and a pop already on its way takes it.
    target.pops = { citizens: 1, freemen: settlementCapacity(target, G) - 2, slaves: 0 };
    owned(G, colony("1"), "1").pops = {
      ...NONE,
      freemen: settlementCapacity(owned(G, colony("1"), "1"), G),
    };
    G.transfers.push({
      id: "transfer-rigged",
      owner: "1",
      fromSettlementId: owned(G, colony("1"), "1").id,
      toSettlementId: target.id,
      fromTileId: colony("1"),
      toTileId: capital("1"),
      pops: { ...NONE, freemen: 1 },
    });

    const made = offer(
      G,
      "0",
      terms(side({}, { pops: { ...NONE, slaves: 1 } }), side({ gold: 2 })),
      [],
      { from: capital("0") },
    );
    const into = (to: string) => accept(made.id, { to });
    expect(refused(made.G, "1", into(capital("1")))).toContain("No room there for the pops.");
    expect(refused(made.G, "1", into(colony("1")))).toContain("No room there for the pops.");
    expect(
      enumerateLegalCommands(made.G, "1").filter((command) => command.type === "tradeAnswer"),
    ).toEqual([{ type: "tradeAnswer", offerId: made.id, answer: { kind: "decline" } }]);
  });

  it("lands pops that worked this year after their new owner's income", () => {
    const start = turn();
    start.activeYearCard = null;
    owned(start, capital("0"), "0").pops = { citizens: 0, freemen: 2, slaves: 0 };
    const home = () => ({ ...NONE, freemen: 1 });
    owned(start, colony("1"), "1").pops = home();
    expect(start.players["0"].collectedThisTurn).toBe(true);
    const freeman = { ...NONE, freemen: 1 };

    // Without the trade: what Nikos holds once his income is in.
    const control = act(start, "0", { type: "endTurn" });

    // Damon's freeman earned at Damon's income. Sold to Nikos, who plays next, it lands
    // after Nikos's income: no second gold from it this year, and no second meal.
    const made = offer(start, "0", terms(side({}, { pops: freeman }), side({ gold: 1 })), ["1"], {
      from: capital("0"),
    });
    let G = act(made.G, "1", accept(made.id, { to: colony("1") }));
    expect(G.transfers.at(-1)).toMatchObject({ owner: "1", giver: "0", workedYear: G.year });
    G = act(G, "0", { type: "endTurn" });
    expect(G.currentPlayer).toBe("1");
    expect(G.transfers).toEqual([]);
    expect(owned(G, colony("1"), "1").pops.freemen).toBe(2);
    expect(G.players["1"].resources).toEqual({
      ...control.players["1"].resources,
      gold: control.players["1"].resources.gold - 1,
    });

    // A pop whose giver has not had this year's income has not worked: no mark.
    const asked = offer(start, "0", terms(side({ gold: 1 }), side({}, { pops: freeman })), ["1"], {
      to: capital("0"),
    });
    const bought = act(asked.G, "1", accept(asked.id, { from: colony("1") }));
    expect(bought.transfers.at(-1)?.workedYear).toBeUndefined();
  });

  it("sends a slave's unrest and a citizen's vote with them at once", () => {
    let G = turn();
    const giver = owned(G, capital("0"), "0");
    giver.pops = { citizens: 2, freemen: 0, slaves: 2 };
    const room = owned(G, colony("1"), "1");
    room.pops = { ...NONE, freemen: 1 };
    const pops = { citizens: 1, freemen: 0, slaves: 2 };
    const before = {
      votes: [baseVoteWeight(G, "0"), baseVoteWeight(G, "1")],
      happiness: [standingHappiness(G, "0"), standingHappiness(G, "1")],
      pops: tablePops(G),
    };

    // The giver names where its pops leave as it offers; the taker names where they go.
    expect(
      refused(G, "0", {
        type: "tradeOffer",
        to: ["1"],
        terms: terms(side({}, { pops }), side({ gold: 3 })),
        places: {},
      }),
    ).toContain("Name the settlement the pops leave.");
    const made = offer(G, "0", terms(side({}, { pops }), side({ gold: 3 })), ["1"], {
      from: capital("0"),
    });
    expect(refused(made.G, "1", accept(made.id))).toContain(
      "Name the settlement that receives the pops.",
    );
    G = act(made.G, "1", accept(made.id, { to: colony("1") }));

    // They leave at once, on the move under their new owner.
    expect(owned(G, capital("0"), "0").pops).toEqual({ citizens: 1, freemen: 0, slaves: 0 });
    expect(G.transfers.at(-1)).toMatchObject({
      owner: "1",
      giver: "0",
      toTileId: colony("1"),
      pops,
    });
    expect(tablePops(G)).toBe(before.pops);
    // The citizen votes for its new owner, and the slaves' unrest is the new owner's.
    expect([baseVoteWeight(G, "0"), baseVoteWeight(G, "1")]).toEqual([
      before.votes[0] - 1,
      before.votes[1] + 1,
    ]);
    expect(standingHappiness(G, "0")).toBeGreaterThan(before.happiness[0]);
    expect(standingHappiness(G, "1")).toBeLessThan(before.happiness[1]);
    expect(collectInvariantViolations(G)).toEqual([]);

    // They arrive as their owner's turn opens.
    G = act(G, "0", { type: "endTurn" });
    expect(G.currentPlayer).toBe("1");
    expect(owned(G, colony("1"), "1").pops).toEqual({ citizens: 1, freemen: 1, slaves: 2 });
  });

  it("has the new owner feed a traded citizen, and the giver no longer", () => {
    let G = turn();
    owned(G, capital("0"), "0").pops.citizens = 2;
    const food = { giver: calculateIncome(G, "0").food, receiver: calculateIncome(G, "1").food };

    const made = offer(
      G,
      "0",
      terms(side({}, { pops: { ...NONE, citizens: 1 } }), side({ gold: 1 })),
      ["1"],
      { from: capital("0") },
    );
    G = act(made.G, "1", accept(made.id, { to: colony("1") }));
    expect(calculateIncome(G, "0").food).toBe(food.giver + 1);

    G = act(G, "0", { type: "endTurn" });
    expect(calculateIncome(G, "1").food).toBe(food.receiver - 1);
  });

  it("closes a turn's open offers when it ends", () => {
    const made = offer(turn(), "0", terms(side({ wood: 1 }), side({ stone: 1 })));
    const G = act(made.G, "0", { type: "endTurn" });
    expect(G.offers).toEqual([]);
  });

  it("keeps trade out of a game that turns it off", () => {
    const G = scenario({ patch: { trade: { enabled: false } } })
      .opening()
      .withResources("0", { wood: 2 })
      .mutate((draft) => {
        draft.pendingPlayerEvent = null;
      })
      .build();
    expect(
      refused(G, "0", {
        type: "tradeOffer",
        to: [],
        terms: terms(side({ wood: 1 }), side({ stone: 1 })),
        places: {},
      }),
    ).toContain("Trade is off in this game.");
  });
});

describe("trading held cards", () => {
  /** Seat 0's turn, seat 0 holding a Caravan and a Raiders and seat 1 a Settlers, all
   *  from an earlier turn. */
  function hands() {
    const G = scenario()
      .opening()
      .withResources("0", { wood: 6, stone: 2 })
      .withResources("1", { wood: 0, stone: 4 })
      .withDevCard("0", "caravan")
      .withDevCard("0", "raiders")
      .withDevCard("1", "settlers")
      .mutate((draft) => {
        draft.pendingPlayerEvent = null;
        draft.pendingRiot = null;
      })
      .build();
    const [caravan, raiders] = G.devHands["0"].map((held) => held.id);
    const [settlers] = G.devHands["1"].map((held) => held.id);
    return { G, caravan, raiders, settlers };
  }
  const hand = (G: HegemonyState, seat: PlayerId) => G.devHands[seat].map((held) => held.id);
  const seen = (G: HegemonyState, viewer: PlayerId) =>
    projectForPlayer(G.definition, G, viewer).state;

  it("names a number of cards, and the giver's pick moves unseen by the other seats", () => {
    const { G, caravan, raiders } = hands();
    const sale = terms(side({}, { cards: 1 }), side({ stone: 1 }));
    expect(refused(G, "0", { type: "tradeOffer", to: ["1"], terms: sale, places: {} })).toEqual([
      "Pick the cards to give.",
    ]);
    const made = offer(G, "0", sale, ["1"], { cards: [raiders] });

    // The offer says one card; only the giver sees which, the partner included.
    expect(seen(made.G, "0").offers[0].places.cards).toEqual([raiders]);
    for (const seat of ["1", "2"] as const)
      expect(seen(made.G, seat).offers[0].places.cards).toEqual(["__hidden_dev__"]);

    const settled = act(made.G, "1", accept(made.id));
    expect(hand(settled, "0")).toEqual([caravan]);
    expect(hand(settled, "1")).toContain(raiders);
    expect(settled.log.at(-1)?.message).toBe("Damon trades 1 card to Nikos for 1 stone.");
    // The receiver sees the card it took; a third seat sees how many it holds.
    expect(hand(seen(settled, "1"), "1")).toContain(raiders);
    expect(hand(seen(settled, "2"), "1")).toEqual(["__hidden_dev__", "__hidden_dev__"]);
    expect(collectInvariantViolations(settled)).toEqual([]);
  });

  it("has the answering seat pick as it accepts, and the offering seat as it takes a counter", () => {
    const { G, caravan, raiders, settlers } = hands();
    // Seat 0 asks for a card: seat 1 picks one of its own as it accepts.
    const ask = offer(G, "0", terms(side({ wood: 2 }), side({}, { cards: 1 })), ["1"]);
    expect(refused(ask.G, "1", accept(ask.id))).toContain("Pick the cards to give.");
    expect(refused(ask.G, "1", accept(ask.id, { cards: [caravan] }))).toContain(
      "No longer holds the cards it picked.",
    );
    // A pick is never listed: a bot cannot accept it.
    expect(
      enumerateLegalCommands(ask.G, "1").filter((command) => command.type === "tradeAnswer"),
    ).toEqual([{ type: "tradeAnswer", offerId: ask.id, answer: { kind: "decline" } }]);
    const bought = act(ask.G, "1", accept(ask.id, { cards: [settlers] }));
    expect(hand(bought, "0")).toEqual([caravan, raiders, settlers]);

    // Seat 0 offers a card, picking its Caravan; seat 1 counters, and seat 0 takes the
    // counter handing over its Raiders instead.
    const sale = offer(G, "0", terms(side({}, { cards: 1 }), side({ stone: 2 })), ["1"], {
      cards: [caravan],
    });
    const countered = act(sale.G, "1", {
      type: "tradeAnswer",
      offerId: sale.id,
      answer: {
        kind: "counter",
        terms: terms(side({}, { cards: 1 }), side({ stone: 1 })),
        places: {},
      },
    });
    const taken = act(countered, "0", {
      type: "tradeSettle",
      offerId: sale.id,
      partner: "1",
      places: { cards: [raiders] },
    });
    expect(hand(taken, "0")).toEqual([caravan]);
    expect(hand(taken, "1")).toEqual([settlers, raiders]);
  });

  it("never lets a card be played on the turn it was received", () => {
    const { G, settlers } = hands();
    const ask = offer(G, "0", terms(side({ wood: 2 }), side({}, { cards: 1 })), ["1"]);
    const bought = act(ask.G, "1", accept(ask.id, { cards: [settlers] }));
    const tileId = bought.players["0"].settlements[0];
    expect(getPlayDevCardStatus(bought, "0", { card: settlers, tileId }).reasons).toContain(
      "A card is never played on the turn it came in.",
    );
  });
});

describe("trade in the Assembly's preparation", () => {
  function preparation(): HegemonyState {
    const G = turn();
    G.year = 2;
    openAssembly(G, "0");
    return G;
  }

  /** Every seat still to seal holds its peace. */
  function sealAll(G: HegemonyState) {
    for (const seat of FOUR_SEATS) G = act(G, seat, { type: "assemblyPass" });
    return G;
  }

  it("lets any seat offer until it is Ready, then closes open offers as the ballots begin", () => {
    let G = preparation();
    // A seat offers before it seals, and another answers.
    const made = offer(G, "2", terms(side({ influence: 2 }), side({ gold: 2 })), ["1"]);
    G = sealAll(made.G);
    for (const seat of ["0", "2", "3"] as const) G = act(G, seat, { type: "assemblyReady" });

    // A Ready seat makes no new offer, but still answers and settles.
    expect(
      refused(G, "2", {
        type: "tradeOffer",
        to: [],
        terms: terms(side({ gold: 1 }), side({ wood: 1 })),
        places: {},
      }),
    ).toEqual(["This player is not an eligible actor."]);
    expect(outOfTurnActors(G)).toEqual([{ seat: "2", commands: ["tradeSettle", "tradeWithdraw"] }]);
    const another = offer(G, "1", terms(side({ gold: 1 }), side({ wood: 1 })), ["0"]);
    G = another.G;
    G = act(G, "0", { type: "tradeAnswer", offerId: another.id, answer: { kind: "decline" } });

    expect(G.offers).toHaveLength(2);
    G = act(G, "1", { type: "assemblyReady" });
    expect(G.offers).toEqual([]);
    expect(G.assembly?.phase).toBe("closing");
  });

  it("counts a citizen traded in the preparation as its new owner's vote", () => {
    let G = preparation();
    owned(G, capital("1"), "1").pops.citizens = 2;
    owned(G, colony("0"), "0").pops = { ...NONE, freemen: 1 };
    const votes = [baseVoteWeight(G, "0"), baseVoteWeight(G, "1")];

    const made = offer(
      G,
      "1",
      terms(side({}, { pops: { ...NONE, citizens: 1 } }), side({ gold: 2 })),
      ["0"],
      { from: capital("1") },
    );
    G = act(made.G, "0", accept(made.id, { to: colony("0") }));
    expect([baseVoteWeight(G, "0"), baseVoteWeight(G, "1")]).toEqual([votes[0] + 1, votes[1] - 1]);

    // On the ballot the citizen's vote is cast by the new owner.
    const card = G.politicianDecks.demosthenes[0];
    G = act(G, "0", { type: "assemblyDraw", politician: "demosthenes" });
    expect(G.assembly?.held["0"]?.card.id).toBe(card);
    G = act(G, "0", { type: "assemblyPropose" });
    for (const seat of ["1", "2", "3"] as const) G = act(G, seat, { type: "assemblyPass" });
    for (const seat of FOUR_SEATS) G = act(G, seat, { type: "assemblyReady" });
    expect(G.assembly?.phase).toBe("voting");
    while (G.assembly?.phase === "voting") {
      const voter = G.assembly.activePlayer;
      G = act(G, voter, { type: "assemblyVote", yea: true });
    }
    const cast = Object.fromEntries(
      G.assembly!.results[0].votes.map((vote) => [vote.playerID, vote.weight]),
    );
    expect([cast["0"], cast["1"]]).toEqual([votes[0] + 1, votes[1] - 1]);
  });
});

describe("the map's trade hint", () => {
  it("names what a realm makes most beyond its needs, and what it will hold least of", () => {
    const G = scenario().opening().build();
    // Seat 0 makes 1 stone a turn beyond its needs and eats 3 food more than it makes:
    // its 9 food falls to 6, under the 8 wood it makes none of.
    expect(calculateIncome(G, "0")).toMatchObject({ wood: 0, stone: 1, food: -3 });
    expect(tradeLean(G, "0")).toEqual({
      exports: { resource: "stone", income: 1, stock: 5 },
      imports: { resource: "food", income: -3, stock: 9 },
    });
    // Its stock is public, and counts: with 30 food in store it lacks wood most.
    const stocked = scenario().opening().withResources("0", { food: 30 }).build();
    expect(tradeLean(stocked, "0").imports?.resource).toBe("wood");
    // A realm that makes nothing beyond its needs has nothing to export.
    expect(calculateIncome(G, "1")).toMatchObject({ wood: 0, stone: 0, food: 0 });
    expect(tradeLean(G, "1").exports).toBeNull();
  });
});
