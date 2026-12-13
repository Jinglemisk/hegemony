import { beforeEach, describe, expect, it, vi } from "vitest";
import { openAssembly } from "../game/assembly";
import { seatList } from "../game/seats";
import { enumerateLegalCommands, transition, type GameCommand } from "../game/legalMoves";
import { projectForPlayer } from "../game/projection";
import { BEFORE_TRADE, owned, scenario } from "../game/testing/scenario";
import { emptyBundle } from "../game/trade";
import type { HegemonyState, PlayerId } from "../game/types";
import { decisionRecord, scoreParts, type DecisionRecord, type ScoreParts } from "./decision";
import { masterPolicy, POLICIES, randomPolicy, type Policy } from "./policies";
import { createSeatRngs, createSimRng } from "./rng";
import { playTurn } from "./runner";
import { buildNewGame } from "./setup";

const FOUR_SEATS = seatList({});

// The module keeps its own code; its functions are watched, to see when a record is built.
vi.mock(import("./decision"), { spy: true });
beforeEach(() => vi.clearAllMocks());

/** A policy's choice on a state with a sink and without one, each on its own stream. */
function ask(policy: Policy, G: HegemonyState, seat: PlayerId, moves?: GameCommand[]) {
  const view = projectForPlayer(G.definition, G, seat);
  const commands = moves ?? enumerateLegalCommands(G, seat);
  const records: DecisionRecord[] = [];
  const [quiet, heard] = [createSimRng(5), createSimRng(5)];
  const plain = policy.choose(view, commands, quiet);
  const built =
    vi.mocked(decisionRecord).mock.calls.length + vi.mocked(scoreParts).mock.calls.length;
  const chosen = policy.choose(view, commands, heard, (decision) => records.push(decision));
  return { plain, chosen, records, built, streams: [quiet.state(), heard.state()] };
}

/** One record, of the command the bot would have chosen unheard, its stream drawn alike. */
function expectOneRecord(asked: ReturnType<typeof ask>, seat: PlayerId, bot: string) {
  expect(asked.chosen).toEqual(asked.plain);
  expect(asked.streams[1]).toBe(asked.streams[0]);
  expect(asked.records).toHaveLength(1);
  expect(asked.records[0]).toMatchObject({ seat, bot, chosen: asked.plain });
  return asked.records[0];
}

const sum = ({ terms }: ScoreParts) =>
  Object.values(terms).reduce((total, part) => total + part, 0);

/** A fed city on its own turn, with only growth, promotion and the turn's end to weigh. */
function fedBoard() {
  const G = scenario({ patch: BEFORE_TRADE })
    .withSettlement("0", "-2,0", "city", { citizens: 1, freemen: 2, slaves: 2 })
    .withResources("0", { food: 50, wood: 0, stone: 0, gold: 2, influence: 0 })
    .build();
  G.phase = "gameplay";
  G.players["0"].collectedThisTurn = true;
  G.activeYearCard = null;
  owned(G, "-2,0", "0").buildings.push("temple");
  const keep = (move: GameCommand) =>
    move.type === "endTurn" || move.type === "growPop" || move.type === "promotePop";
  return { G, moves: enumerateLegalCommands(G, "0").filter(keep) };
}

describe("a bot's record of a decision", () => {
  it("holds a searched turn's lines and the parts of its scores", () => {
    const { G, moves } = fedBoard();
    const record = expectOneRecord(ask(masterPolicy, G, "0", moves), "0", "master");
    expect(record).toMatchObject({ by: "search", year: G.year, turn: G.turn });

    const { candidates, standing, best } = record;
    expect(candidates!.length).toBeGreaterThan(0);
    expect(record.chosen).toEqual(candidates![0].moves[0]);
    for (const line of candidates!.slice(1))
      expect(line.score).toBeLessThanOrEqual(candidates![0].score);
    expect(best!.score).toBe(candidates![0].score);
    expect(best!.score).toBeGreaterThan(standing!.score);
    expect(sum(best!)).toBeCloseTo(best!.score, 8);
    expect(sum(standing!)).toBeCloseTo(standing!.score, 8);
    // Every part is named, the ones that are nothing here too.
    expect(Object.keys(standing!.terms)).toEqual(Object.keys(best!.terms));
    expect(Object.keys(best!.terms)).toEqual([
      "titles",
      "cities",
      "colonies",
      "pops",
      "stocks",
      "openSlots",
      "starved",
      "starvedLater",
      "level",
      "influence",
      "goods",
      "foodShort",
      "leanYear",
      "ideas",
      "hand",
      "freeCards",
      "saving",
      "unrest",
      "lawRisk",
      "politics",
      "frontier",
    ]);
    expect(best!.terms.pops).toBeGreaterThan(standing!.terms.pops);
  });

  it("names the end of a turn with nothing better, and keeps what the search weighed", () => {
    const { G, moves } = fedBoard();
    G.players["0"].resources.gold = 0;
    G.players["0"].resources.food = 0;
    const record = expectOneRecord(ask(masterPolicy, G, "0", moves), "0", "master");
    expect(record).toMatchObject({ by: "end", chosen: { type: "endTurn" } });
    expect(sum(record.standing!)).toBeCloseTo(record.standing!.score, 8);
    for (const line of record.candidates ?? [])
      expect(line.score).toBeLessThanOrEqual(record.standing!.score + 1e-8);
  });

  it("works out nothing for a record when no sink is given", () => {
    const { G, moves } = fedBoard();
    const asked = ask(masterPolicy, G, "0", moves);
    // Unheard, no record and no score parts were built; heard, one record and two parts.
    expect(asked.built).toBe(0);
    expect(decisionRecord).toHaveBeenCalledTimes(1);
    expect(scoreParts).toHaveBeenCalledTimes(2);
  });

  it("names an answer to an offer", () => {
    const G = scenario()
      .withSettlement("0", "-3,0", "city", { citizens: 1, freemen: 1, slaves: 2 })
      .withSettlement("1", "1,0", "city", { citizens: 1, freemen: 1, slaves: 2 })
      .withResources("0", { food: 6, wood: 9, stone: 0, gold: 0, influence: 0 })
      .withResources("1", { food: 9, wood: 0, stone: 0, gold: 0, influence: 0 })
      .mutate((state) => {
        state.phase = "gameplay";
        state.year = 3;
        state.currentPlayer = "1";
        state.pendingPlayerEvent = null;
        state.activeYearCard = null;
        state.players["1"].collectedThisTurn = true;
      })
      .build();
    const offered = transition(G.definition, G, "1", {
      type: "tradeOffer",
      to: ["0"],
      terms: {
        give: { ...emptyBundle(), resources: { food: 1 } },
        get: { ...emptyBundle(), resources: { wood: 1 } },
      },
      places: {},
    });
    if (!offered.ok) throw new Error(offered.reasons.join("; "));
    const record = expectOneRecord(ask(POLICIES.trader, offered.state, "0"), "0", "trader");
    expect(record).toMatchObject({ by: "offer", chosen: { type: "tradeAnswer" } });
    expect(record.candidates).toBeUndefined();
  });

  it("names a vote in the Assembly", () => {
    let G = scenario().opening().withResources("0", { influence: 2, gold: 4 }).build();
    G.pendingPlayerEvent = null;
    G.year = 6;
    G.yearOpener = "1";
    G.politicianDecks.kleistophenes = [
      "rural-bloc",
      ...G.politicianDecks.kleistophenes.filter((id) => id !== "rural-bloc"),
    ];
    openAssembly(G, "0");
    const take = (player: PlayerId, command: GameCommand) => {
      const result = transition(G.definition, G, player, command);
      if (!result.ok) throw new Error(result.reasons.join("; "));
      G = result.state;
    };
    take("0", { type: "assemblyDraw", politician: "kleistophenes" });
    take("0", { type: "assemblyPropose" });
    for (const id of ["1", "2", "3"] as const) take(id, { type: "assemblyPass" });
    for (const id of FOUR_SEATS) take(id, { type: "assemblyReady" });

    const record = expectOneRecord(ask(masterPolicy, G, "1"), "1", "master");
    expect(record.by).toBe("assembly");
    expect(record.chosen.type).toMatch(/^assembly(Vote|Bribe)$/);
  });

  it("names an opening placement and the random policy's draw", () => {
    const G = buildNewGame({
      seed: 7,
      mode: "standard",
      opening: "manual",
      boardLayout: "scenario",
      seatRngs: createSeatRngs(7),
    });
    const seat = G.currentPlayer;
    const placed = expectOneRecord(ask(masterPolicy, G, seat), seat, "master");
    expect(placed).toMatchObject({ by: "setup", chosen: { type: "placeCapital" } });
    expect(expectOneRecord(ask(randomPolicy, G, seat), seat, "random").by).toBe("random");
  });
});

describe("the runner's decision hook", () => {
  it("hears every choice of a turn, in the order the moves are applied", () => {
    const { G } = fedBoard();
    const play = (heard: boolean) => {
      const moves: GameCommand[] = [];
      const records: DecisionRecord[] = [];
      const after = playTurn(G, masterPolicy, createSeatRngs(3), {
        onMove: (_state, _player, command) => moves.push(command),
        ...(heard ? { onDecision: (decision: DecisionRecord) => records.push(decision) } : {}),
      });
      return { moves, records, after };
    };
    const quiet = play(false);
    const heard = play(true);
    expect(heard.moves).toEqual(quiet.moves);
    expect(heard.after).toEqual(quiet.after);
    expect(quiet.records).toEqual([]);
    expect(heard.records.map((record) => record.chosen)).toEqual(heard.moves);
    expect(heard.records.at(-1)!.by).toBe("end");
  });

  it("hears the setup driver's placements, a policy's and the shared evaluator's", () => {
    const opening = (policy?: Policy) => {
      const records: DecisionRecord[] = [];
      const moves: GameCommand[] = [];
      buildNewGame({
        seed: 7,
        mode: "standard",
        opening: "policy",
        boardLayout: "scenario",
        seatRngs: createSeatRngs(7),
        policy,
        onMove: (_state, _player, command) => moves.push(command),
        onDecision: (decision) => records.push(decision),
      });
      expect(records.map((record) => record.chosen)).toEqual(moves);
      expect(new Set(records.map((record) => record.by))).toEqual(new Set(["setup"]));
      return records.map((record) => record.bot);
    };
    expect(new Set(opening())).toEqual(new Set(["master"]));
    expect(new Set(opening(POLICIES.civic))).toEqual(new Set(["civic"]));
  });
});
