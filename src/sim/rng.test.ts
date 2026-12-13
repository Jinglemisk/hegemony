import { describe, expect, it } from "vitest";

import { openAssembly } from "../game/assembly";
import { seatList } from "../game/seats";
import { transition } from "../game/legalMoves";
import { scenario } from "../game/testing/scenario";
import { emptyBundle } from "../game/trade";
import type { PlayerId } from "../game/types";
import type { Policy } from "./policies";
import { createSeatRngs, readSeatRngStates, resumeSeatRngs, seatRngStates } from "./rng";
import type { SeatRngs } from "./rng";
import { playTurn } from "./runner";

const FOUR_SEATS = seatList({});

const BOT_SEED = 9;

/** The next `count` numbers of every seat's stream. */
function nextDraws(rngs: SeatRngs, count = 4) {
  return FOUR_SEATS.map((seat) => Array.from({ length: count }, () => rngs[seat].next()));
}

/**
 * One sitting of the Assembly, where every seat acts inside one turn. Each seat's bot
 * passes, votes nay and closes, and records one number per choice; seat 0's first draws
 * `extra` more, as a policy that randomises more would.
 */
function sittingDraws(extra: number) {
  const G = scenario({ seed: 11 }).opening().build();
  G.year = 2;
  G.pendingPlayerEvent = null;
  G.pendingRiot = null;
  openAssembly(G, "0");

  const rngs = createSeatRngs(BOT_SEED);
  const draws = { "0": [], "1": [], "2": [], "3": [] } as unknown as Record<PlayerId, number[]>;
  const bot = (spare: number): Policy => ({
    name: "random",
    choose: (view, moves, rng) => {
      // The runner hands over the acting seat's stream, whoever's turn it is.
      expect(rng).toBe(rngs[view.viewer]);
      for (let burn = 0; burn < spare; burn += 1) rng.next();
      draws[view.viewer].push(rng.next());
      return moves.at(-1)!;
    },
  });

  const after = playTurn(G, bot(0), rngs, {}, { seatPolicies: { "0": bot(extra) } });
  expect(after.assembly).toBeNull();
  return draws;
}

describe("bot streams", () => {
  it("gives each seat its own stream from the one bot seed", () => {
    const draws = nextDraws(createSeatRngs(BOT_SEED));
    expect(new Set(draws.map((seat) => seat.join())).size).toBe(FOUR_SEATS.length);
    expect(nextDraws(createSeatRngs(BOT_SEED))).toEqual(draws);
    expect(nextDraws(createSeatRngs(BOT_SEED + 1))).not.toEqual(draws);
  });

  it("shares no stream between neighbouring seeds, as a batch plays them", () => {
    // Mixed in one step, seed 1000's seat 1 drew what seed 1001's seat 2 drew.
    const starts = [1000, 1001, 1002, 1003].flatMap((seed) =>
      Object.values(seatRngStates(createSeatRngs(seed))),
    );
    expect(new Set(starts).size).toBe(starts.length);
  });

  it("refuses a current file that does not park every seat's stream", () => {
    expect(readSeatRngStates(7, 1, true)).toEqual(seatRngStates(createSeatRngs(7)));
    expect(() => readSeatRngStates(7, 1, false)).toThrow(/every seat/);
    expect(() => readSeatRngStates({ "0": 5 } as never, 1, false)).toThrow(/every seat/);
    expect(() => readSeatRngStates(null, 1, false)).toThrow(/every seat/);
  });

  it("leaves the other seats' draws alone when one seat draws more", () => {
    const plain = sittingDraws(0);
    const greedy = sittingDraws(3);

    for (const seat of FOUR_SEATS) expect(plain[seat].length).toBeGreaterThan(1);
    expect(greedy["0"]).not.toEqual(plain["0"]);
    for (const seat of ["1", "2", "3"] as const) expect(greedy[seat]).toEqual(plain[seat]);
  });

  it("hands a seat answering an offer its own stream, on another seat's turn", () => {
    const pops = { citizens: 1, freemen: 1, slaves: 0 };
    const G = scenario()
      .withSettlement("0", "-3,0", "city", pops)
      .withSettlement("1", "1,0", "city", pops)
      .mutate((draft) => {
        draft.phase = "gameplay";
        draft.year = 3;
        draft.currentPlayer = "0";
        draft.pendingPlayerEvent = null;
        draft.activeYearCard = null;
        draft.players["0"].collectedThisTurn = true;
      })
      .build();
    const offered = transition(G.definition, G, "0", {
      type: "tradeOffer",
      to: ["1"],
      terms: {
        give: { ...emptyBundle(), resources: { wood: 1 } },
        get: { ...emptyBundle(), resources: { food: 1 } },
      },
      places: {},
    });
    if (!offered.ok) throw new Error(offered.reasons.join("; "));

    const rngs = createSeatRngs(BOT_SEED);
    const acted: Array<{ seat: PlayerId; turnOf: PlayerId }> = [];
    const bot: Policy = {
      name: "random",
      choose: (view, moves, rng) => {
        acted.push({ seat: view.viewer, turnOf: view.state.currentPlayer });
        expect(rng).toBe(rngs[view.viewer]);
        return moves.find((move) => move.type === "endTurn") ?? moves[0];
      },
    };
    playTurn(offered.state, bot, rngs);

    expect(acted[0]).toEqual({ seat: "1", turnOf: "0" });
  });

  it("resumes every seat where a save parked it", () => {
    const rngs = createSeatRngs(BOT_SEED);
    rngs["2"].next();
    const parked = JSON.parse(JSON.stringify(seatRngStates(rngs)));
    expect(nextDraws(resumeSeatRngs(parked))).toEqual(nextDraws(rngs));
  });
});
