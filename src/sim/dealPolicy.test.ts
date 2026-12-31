import { describe, expect, it } from "vitest";
import { settleDealsAtIncome } from "../game/deals";
import { standingHappiness } from "../game/happiness";
import { enumerateLegalCommands, transition, type GameCommand } from "../game/legalMoves";
import { projectForPlayer } from "../game/projection";
import { owned, portBeside, scenario } from "../game/testing/scenario";
import { emptyBundle } from "../game/trade";
import type {
  DevCardId,
  HegemonyState,
  PlayerId,
  Pops,
  Resources,
  TradeBundle,
  TradeTerms,
} from "../game/types";
import { projectPolicyHorizon, resolvePolicy } from "./policies";
import { createSimRng } from "./rng";

const FOREST = "-3,0";
const PLAINS = "1,0";
const NOTHING = { food: 0, wood: 0, stone: 0, gold: 0, influence: 0 };
const LEVELS = ["easy", "medium", "master"];
/** Grows more food than it eats. */
const FARMERS: Pops = { citizens: 1, freemen: 1, slaves: 4 };
/** Makes gold each year. */
const TRADERS: Pops = { citizens: 0, freemen: 5, slaves: 2 };

/** Seat 1's turn in year 5, its income in: seat 0 is the bot asked, on the plains, seat 1
 *  the partner, in the forest. Seat 1 plays first, so seat 0's turn comes next. */
function table({
  bot = { food: 12, gold: 6 },
  partner = { food: 12, gold: 12 },
  pops = FARMERS,
  partnerPops = TRADERS,
}: {
  bot?: Partial<Resources>;
  partner?: Partial<Resources>;
  pops?: Pops;
  partnerPops?: Pops;
} = {}): HegemonyState {
  return scenario()
    .withSettlement("0", PLAINS, "city", pops)
    .withSettlement("1", FOREST, "city", partnerPops)
    .withResources("0", { ...NOTHING, ...bot })
    .withResources("1", { ...NOTHING, ...partner })
    .withResources("2", NOTHING)
    .withResources("3", NOTHING)
    .mutate((G) => {
      G.phase = "gameplay";
      G.year = 5;
      G.yearOpener = "1";
      G.currentPlayer = "1";
      G.pendingPlayerEvent = null;
      G.activeYearCard = null;
      G.players["1"].collectedThisTurn = true;
    })
    .build();
}

const side = (more: Partial<TradeBundle>): TradeBundle => ({ ...emptyBundle(), ...more });
/** What seat 1 gives for what it gets. */
const terms = (
  give: Partial<TradeBundle>,
  get: Partial<TradeBundle>,
  lease?: TradeTerms["lease"],
): TradeTerms => ({ give: side(give), get: side(get), ...(lease ? { lease } : {}) });

function step(G: HegemonyState, seat: PlayerId, command: GameCommand): HegemonyState {
  const result = transition(G.definition, G, seat, command);
  if (!result.ok) throw new Error(result.reasons.join("; "));
  return result.state;
}

const choose = (G: HegemonyState, bot = "master") =>
  resolvePolicy(bot).choose(
    projectForPlayer(G.definition, G, "0"),
    enumerateLegalCommands(G, "0"),
    createSimRng(1),
  );

/** Seat 1 offers `offer`; the command seat 0's bot answers with, and the match after it. */
function reply(G: HegemonyState, offer: TradeTerms, bot = "master") {
  const cards = G.devHands["1"].slice(0, offer.give.cards).map((held) => held.id);
  const offered = step(G, "1", {
    type: "tradeOffer",
    to: ["0"],
    terms: offer,
    places: cards.length ? { cards } : {},
  });
  const command = choose(offered, bot);
  if (command.type !== "tradeAnswer") throw new Error(`answered with ${command.type}`);
  return { answer: command.answer, after: step(offered, "0", command) };
}
const answer = (G: HegemonyState, offer: TradeTerms, bot?: string) =>
  reply(G, offer, bot).answer.kind;

/** A good of `owner`, with the Port that keeps it. */
function withGood(G: HegemonyState, owner: PlayerId): string {
  const good = G.board.luxuries.find((asset) => asset.owner === null)!;
  const port = portBeside(G, owner, good);
  good.owner = owner;
  good.claimedAtSettlementId = port.id;
  return good.id;
}

const cityOf = (G: HegemonyState, seat: PlayerId) => owned(G, seat === "0" ? PLAINS : FOREST, seat);

/** Seat 0's next turn, its income and deals settled. */
function botsTurn(G: HegemonyState): HegemonyState {
  const next = structuredClone(G);
  next.currentPlayer = "0";
  next.turn += 1;
  next.players["0"].collectedThisTurn = true;
  settleDealsAtIncome(next, "0");
  return next;
}

/** A year later, seat 1 having settled its side first. */
function nextYear(G: HegemonyState, change: (G: HegemonyState) => void = () => {}): HegemonyState {
  const next = structuredClone(G);
  next.year += 1;
  next.players["1"].collectedThisTurn = true;
  change(next);
  settleDealsAtIncome(next, "1");
  return botsTurn(next);
}

function hold(G: HegemonyState, seat: PlayerId, ...cards: DevCardId[]) {
  for (const card of cards) {
    const id = G.devDrawPile.find((held) => held.startsWith(`${card}#`))!;
    G.devDrawPile = G.devDrawPile.filter((held) => held !== id);
    G.devHands[seat].push({ id, turn: G.turn - 1 });
  }
  return G;
}

const SWAP = terms({ yearly: { gold: 2 } }, { yearly: { food: 1 } });

describe("bots weigh a yearly deal", () => {
  it.each(LEVELS)("%s takes one that pays every year and refuses one that costs", (bot) => {
    expect(answer(table(), SWAP, bot)).toBe("accept");
    expect(answer(table(), terms({ yearly: { gold: 1 } }, { yearly: { food: 4 } }), bot)).toBe(
      "decline",
    );
  });

  it("pays at once only for a promise its partner can keep", () => {
    const promise = terms({ yearly: { gold: 2 } }, { resources: { food: 6 } });
    expect(answer(table(), promise)).toBe("accept");
    // Two gold in hand and none coming in: this year's payment is the last.
    const poor = table({
      partner: { food: 12, gold: 2 },
      partnerPops: { citizens: 0, freemen: 0, slaves: 3 },
    });
    expect(answer(poor, promise)).not.toBe("accept");
  });

  it("refuses a yearly line that would starve it", () => {
    const line = terms({ yearly: { gold: 2 } }, { yearly: { food: 2 } });
    expect(answer(table(), line)).toBe("accept");
    // It grows two food less than it eats, and has no influence for the Dole.
    const hungry = table({ bot: { food: 12 }, pops: { citizens: 0, freemen: 4, slaves: 1 } });
    expect(answer(hungry, line)).toBe("decline");
  });
});

describe("bots weigh a loan", () => {
  it("borrows a good for less than it is worth, and pays little at once for one it may lose", () => {
    const G = table({ bot: { food: 12, gold: 12 }, pops: TRADERS });
    const good = withGood(G, "1");
    const loan = (get: Partial<TradeBundle>) => terms({ lent: [good] }, get, "standing");
    expect(answer(G, loan({ yearly: { gold: 1 } }))).toBe("accept");
    expect(answer(G, loan({ yearly: { gold: 5 } }))).toBe("decline");
    expect(answer(G, loan({ resources: { gold: 8 } }))).toBe("decline");
  });

  it("pays for one turn of a good only where that turn needs it", () => {
    const rent = (level?: number) => {
      const G = table({ bot: { food: 12, gold: 2 } });
      const good = withGood(G, "1");
      if (level !== undefined) G.players["0"].unrestTokens = standingHappiness(G, "0") - level;
      return answer(G, terms({ lent: [good] }, { resources: { gold: 1 } }, "turn"));
    };
    expect(rent(table().ruleset.economy.unrest.riotThreshold)).toBe("accept");
    expect(rent()).toBe("decline");
  });

  it("lends its own good for what it is worth, not for a token", () => {
    const G = table({ partner: { food: 12, gold: 20 } });
    const good = withGood(G, "0");
    const borrow = (gold: number) =>
      answer(G, terms({ yearly: { gold } }, { lent: [good] }, "standing"));
    expect(borrow(1)).toBe("decline");
    expect(borrow(5)).toBe("accept");
  });
});

describe("bots weigh held cards", () => {
  const forCards = (gold: number, cards = 1) => terms({ resources: { gold } }, { cards });

  it.each(LEVELS)("%s sells a card for more than it is worth and keeps it for less", (bot) => {
    const G = hold(table(), "0", "settlers");
    expect(answer(G, forCards(1), bot)).not.toBe("accept");
    expect(answer(hold(table({ partner: { gold: 20 } }), "0", "settlers"), forCards(18), bot)).toBe(
      "accept",
    );
  });

  it("gives the card it values least", () => {
    const G = hold(table(), "0", "settlers", "agitators");
    const { answer: given, after } = reply(G, forCards(2));
    expect(given.kind).toBe("accept");
    expect(after.devHands["0"].map(({ id }) => id.split("#")[0])).toEqual(["settlers"]);
  });

  it("counts a card it receives as an unseen one, whichever card it is", () => {
    const sold = (card: DevCardId, food: number) =>
      reply(hold(table(), "1", card), terms({ cards: 1 }, { resources: { food } })).answer;
    for (const food of [2, 12]) expect(sold("agitators", food)).toEqual(sold("settlers", food));
    expect(sold("agitators", 2).kind).toBe("accept");
    expect(sold("agitators", 12).kind).not.toBe("accept");
  });
});

describe("the title guard", () => {
  it("refuses yearly gold that hands its partner Treasurer, at once or a year on", () => {
    const pays = terms({ yearly: { wood: 4 } }, { yearly: { gold: 1 } });
    const at = (gold: number) => answer(table({ partner: { food: 12, wood: 8, gold } }), pays);
    expect(at(20)).toBe("accept");
    expect(at(28)).toBe("decline");
    expect(at(29)).toBe("decline");
  });

  it("refuses a loan that makes its partner Beloved, for one turn or for good", () => {
    const lend = (level: number, lease: "turn" | "standing") => {
      const G = table({ partner: { food: 12, gold: 25 }, partnerPops: FARMERS });
      const good = withGood(G, "0");
      // Temples lift the partner to the level asked.
      while (standingHappiness(G, "1") < level) cityOf(G, "1").buildings.push("temple");
      const gold = lease === "turn" ? { resources: { gold: 5 } } : { yearly: { gold: 6 } };
      return answer(G, terms(gold, { lent: [good] }, lease));
    };
    const beloved = table().ruleset.victory.minimums.happiness;
    for (const lease of ["turn", "standing"] as const) {
      expect(lend(beloved - 1, lease)).toBe("decline");
      expect(lend(beloved - 4, lease)).toBe("accept");
    }
  });
});

describe("a bot's standing deals", () => {
  it.each(LEVELS)("%s keeps the deals it took while nothing changes", (bot) => {
    const loanTable = table({ bot: { food: 12, gold: 12 }, pops: TRADERS });
    const good = withGood(loanTable, "1");
    const taken = [
      reply(table(), SWAP, bot),
      reply(table(), terms({ yearly: { gold: 2 } }, { resources: { food: 2 } }), bot),
      reply(loanTable, terms({ lent: [good] }, { yearly: { gold: 1 } }, "standing"), bot),
    ];
    for (const { answer: given, after } of taken) {
      expect(given.kind).toBe("accept");
      for (const turn of [botsTurn(after), nextYear(after)])
        expect(choose(turn, bot).type).not.toBe("dealEnd");
    }
  });

  it("refuses a deal it would end at its next turn", () => {
    // Eight gold now for two food a year: worth it whole, and nothing but a cost after.
    expect(answer(table(), terms({ resources: { gold: 8 } }, { yearly: { food: 2 } }))).toBe(
      "decline",
    );
  });

  it("ends a deal that has turned bad", () => {
    const line = terms({ yearly: { gold: 2 } }, { yearly: { food: 2 } });
    const { after } = reply(table(), line);
    expect(after.deals).toHaveLength(1);
    // Fewer slaves in the fields: it feeds its own, and no one else.
    const turned = nextYear(after, (G) => {
      cityOf(G, "0").pops = { citizens: 0, freemen: 4, slaves: 2 };
      G.players["0"].resources.food = 2;
    });
    expect(choose(turned)).toEqual({ type: "dealEnd", dealId: after.deals[0].id });
  });

  it("keeps a deal over a small shortfall and cancels one that pays nothing", () => {
    const { after } = reply(table(), terms({ yearly: { gold: 4 } }, { yearly: { food: 2 } }));
    const short = (gold: number) => {
      const next = nextYear(after, (G) => {
        G.players["1"].resources.gold = gold;
        // A partner left with no gold coming in will not pay later either.
        if (gold === 0) cityOf(G, "1").pops = { citizens: 0, freemen: 0, slaves: 3 };
      });
      return choose(next);
    };
    const dealId = after.deals[0].id;
    expect(short(3)).toEqual({ type: "dealShortfall", dealId, keep: true });
    expect(short(0)).toEqual({ type: "dealShortfall", dealId, keep: false });
  });

  it("does not believe a second promise in the year a partner ends the first", () => {
    const promise = terms({ yearly: { gold: 2 } }, { resources: { food: 6 } });
    const { answer: first, after } = reply(table(), promise);
    expect(first.kind).toBe("accept");
    const ended = step(after, "1", { type: "dealEnd", dealId: after.deals[0].id });
    expect(answer(ended, promise)).not.toBe("accept");
  });
});

describe("the forecast settles deals by the engine's rules", () => {
  const gold = (G: HegemonyState) => projectPolicyHorizon(G, "0").resources.gold;

  it("reads each year's exchange until the deal ends", () => {
    const { after } = reply(table(), SWAP);
    const none = { ...after, deals: [] };
    // Five settlements in six incomes: the trade itself was this year's.
    expect(gold(after) - gold(none)).toBe(10);
    const ending = (endsYear: number) => ({
      ...after,
      deals: after.deals.map((deal) => ({ ...deal, endsYear })),
    });
    expect(gold(ending(after.year)) - gold(none)).toBe(0);
    expect(gold(ending(after.year + 2)) - gold(none)).toBe(4);
  });

  it("stops a deal at the first payment its partner cannot make", () => {
    const poor = table({
      partner: { food: 12, gold: 6 },
      partnerPops: { citizens: 0, freemen: 0, slaves: 3 },
    });
    const { after } = reply(poor, SWAP);
    expect(gold(after) - gold({ ...after, deals: [] })).toBe(4);
  });
});
