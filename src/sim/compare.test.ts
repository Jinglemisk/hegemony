import { describe, expect, it } from "vitest";

import { resolveTuning } from "../dev/tuning";
import { seatList } from "../game/seats";
import type { DefinitionIdentity } from "../game/definition";
import { GAME_MODES, boardRulesetPatch, mergeRulesetPatches } from "../game/ruleset";
import type { PlayerId } from "../game/types";
import { comparePlan, playCompareGame, runCompare, seedCount, startCompare } from "./compare";
import type { CompareConfig, CompareGame, GameOutcome } from "./compare";
import { randomPolicy } from "./policies";
import { createSimRng } from "./rng";

const FOUR_SEATS = seatList({});

const RULES = { turns: 56, rulesetPatch: null, definition: { id: "test" } as DefinitionIdentity };
const CONTINENTAL = [{ board: "continental" as const, ...RULES }];
const BOTH = [...CONTINENTAL, { board: "archipelago" as const, ...RULES }];

function config(over: Partial<CompareConfig> = {}): CompareConfig {
  return {
    a: "a",
    b: "b",
    sameBot: false,
    baseSeed: 1000,
    margin: 0.08,
    cap: 200,
    mode: "standard",
    boards: CONTINENTAL,
    ...over,
  };
}

/** A finished game: the winner holds three titles and every other seat one. */
function won(winner: PlayerId): GameOutcome {
  const titles = Object.fromEntries(FOUR_SEATS.map((seat) => [seat, seat === winner ? 3 : 1]));
  return { winner, decidedBy: "titles", titles: titles as Record<PlayerId, number> };
}

const seatAfter = (seat: PlayerId) => FOUR_SEATS[(FOUR_SEATS.indexOf(seat) + 1) % 4];

/** Runs the games in order and counts the ones played. */
function run(over: Partial<CompareConfig>, playGame: (game: CompareGame) => GameOutcome) {
  let played = 0;
  const report = runCompare(
    config(over),
    (game) => {
      played += 1;
      return playGame(game);
    },
    "now",
  );
  return { report, played };
}

describe("the plan", () => {
  it("seats A once in every seat, on each board asked, for every seed", () => {
    const blocks = comparePlan(config({ boards: BOTH, cap: 24 }));

    expect(blocks.map((games) => games[0].seed)).toEqual([1000, 1001, 1002]);
    for (const games of blocks) {
      expect(games).toHaveLength(8);
      expect(new Set(games.map((game) => game.seed)).size).toBe(1);
      for (const { board } of BOTH) {
        const seats = games.filter((game) => game.board === board).map((game) => game.aSeat);
        expect(seats).toEqual(FOUR_SEATS);
      }
    }
  });

  it("rounds the cap down to whole seeds", () => {
    expect(seedCount(config({ cap: 30 }))).toBe(7);
    expect(seedCount(config({ cap: 30, boards: BOTH }))).toBe(3);

    // One win in four never stops this early, so the run ends on the cap.
    const { report, played } = run({ cap: 30 }, () => won("0"));
    expect(played).toBe(28);
    expect(report.meta.cap).toBe(28);
    expect(report.totals.games).toBe(28);
    expect(report.verdict).toBe("undecided");
    expect(report.stoppedEarly).toBe(false);

    expect(() => startCompare(config({ cap: 3 }))).toThrow("less than one seed");
  });
});

describe("the tests", () => {
  // With the default margin a win adds ln(0.33/0.25) = 0.278 to the stronger test and a
  // loss adds ln(0.83/0.75) = 0.101 to the weaker one. Each stops at ln(19) = 2.944.

  it("calls A stronger after eleven straight wins, at the end of the third seed", () => {
    const { report, played } = run({}, (game) => won(game.aSeat!));

    expect(report.verdict).toBe("stronger");
    expect(played).toBe(12);
    expect(report.stoppedEarly).toBe(true);
    expect(report.totals).toMatchObject({ games: 12, wins: 12, winRate: 1, noWinner: 0 });
    expect(report.totals.wilson95).toEqual([0.7575, 1]);
    expect(report.tests.stronger).toMatchObject({ accepted: "p1", games: 12 });
    expect(report.titles).toEqual({ a: 3, b: 1 });
  });

  it("calls A weaker after thirty straight losses, at the end of the eighth seed", () => {
    const { report, played } = run({}, (game) => won(seatAfter(game.aSeat!)));

    expect(report.verdict).toBe("weaker");
    expect(played).toBe(32);
    expect(report.totals.wins).toBe(0);
    // The stronger test gave up first, at 27 losses, and kept that answer.
    expect(report.tests.stronger).toMatchObject({ accepted: "p0", games: 28 });
    expect(report.tests.weaker).toMatchObject({ accepted: "p1", games: 32 });
    expect(report.titles).toEqual({ a: 1, b: round4(5 / 3) });
  });

  it("counts a seed on two boards as one block of eight", () => {
    const { report, played } = run({ boards: BOTH }, (game) => won(seatAfter(game.aSeat!)));

    expect(report.verdict).toBe("weaker");
    expect(played).toBe(32);
    expect(report.perBoard.archipelago).toMatchObject({ games: 16, wins: 0 });
  });

  it("finds no difference when A wins exactly one game in four", () => {
    // A seed takes 0.061 off the stronger test and 0.082 off the weaker one, so the
    // slower of the two accepts a quarter at the 49th seed.
    const { report, played } = run({}, () => won("0"));

    expect(report.verdict).toBe("no-difference");
    expect(played).toBe(196);
    expect(report.stoppedEarly).toBe(true);
    expect(report.totals).toMatchObject({ wins: 49, winRate: 0.25 });
    expect(report.totals.bySeed).toMatchObject({ seeds: 49, meanWins: 1, standardError: 0 });
    expect(report.tests.stronger).toMatchObject({ accepted: "p0", games: 196 });
    expect(report.tests.weaker).toMatchObject({ accepted: "p0", games: 148 });
    expect(report.perSeat["0"]).toMatchObject({ games: 49, wins: 49 });
    expect(report.perSeat["1"]).toMatchObject({ games: 49, wins: 0 });
  });

  it("counts a game with no winner as not won by A", () => {
    const none: GameOutcome = { ...won("0"), winner: null, decidedBy: null };
    const { report } = run({ cap: 8 }, (game) => (game.seed === 1000 ? none : won(game.aSeat!)));

    expect(report.totals).toMatchObject({ games: 8, wins: 4, noWinner: 4 });
  });
});

describe("the same bot on both sides", () => {
  it("plays each seed once and counts it for all four seats", () => {
    const winner = (game: CompareGame) => FOUR_SEATS[game.seed % 4];
    const short = run({ sameBot: true, cap: 16 }, (game) => {
      expect(game.aSeat).toBeNull();
      return won(winner(game));
    });

    expect(short.played).toBe(4);
    expect(short.report.totals).toMatchObject({ games: 16, wins: 4, winRate: 0.25 });
    expect(short.report.verdict).toBe("undecided");
    expect(short.report.perGame.map((row) => row.aSeat).slice(0, 4)).toEqual(FOUR_SEATS);

    const long = run({ sameBot: true }, (game) => won(winner(game)));
    expect(long.played).toBe(49);
    expect(long.report.totals).toMatchObject({ games: 196, wins: 49 });
    expect(long.report.verdict).toBe("no-difference");
  });
});

describe("games that finish out of order", () => {
  it("give the report the serial run gives", () => {
    // A wins two rotations in four: stronger, well before the cap.
    const playGame = (game: CompareGame) =>
      won((game.seed + FOUR_SEATS.indexOf(game.aSeat!)) % 2 === 0 ? game.aSeat! : "0");
    const serial = run({ boards: BOTH }, playGame);
    expect(serial.report.verdict).toBe("stronger");
    expect(serial.played).toBeLessThan(100);

    const compare = startCompare(config({ boards: BOTH }));
    const rng = createSimRng(7);
    const shuffled = compare.games
      .map((game) => ({ game, key: rng.next() }))
      .sort((x, y) => x.key - y.key);
    // Every game arrives, the ones past the stop too, as if all had been in flight.
    let doneAfter = 0;
    shuffled.forEach(({ game }, index) => {
      if (!compare.record(game, playGame(game)).done) doneAfter = index + 1;
    });

    expect(doneAfter).toBeGreaterThan(serial.played);
    expect(JSON.stringify(compare.report("now"))).toBe(JSON.stringify(serial.report));
  });
});

describe("real games", () => {
  it("random against itself wins one rotation in four, as the shortcut counts it", () => {
    const patch = mergeRulesetPatches(boardRulesetPatch("continental"), { victory: { years: 3 } });
    const { definition } = resolveTuning(GAME_MODES.standard.ruleset, null, {}, patch);
    const table = {
      a: randomPolicy,
      b: randomPolicy,
      mode: "standard" as const,
      patch,
      definition,
    };
    const playGame = (game: CompareGame) => playCompareGame({ ...table, turns: 12 }, game);

    const rotated = run({ cap: 12 }, playGame);
    const once = run({ cap: 12, sameBot: true }, playGame);

    expect(rotated.played).toBe(12);
    expect(once.played).toBe(3);
    expect(rotated.report.perGame.every((row) => row.winner !== null)).toBe(true);
    expect(rotated.report.totals.bySeed).toMatchObject({ meanWins: 1, standardError: 0 });
    expect(once.report.perGame).toEqual(rotated.report.perGame);
    expect(once.report.totals).toEqual(rotated.report.totals);
  });
});

function round4(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}
