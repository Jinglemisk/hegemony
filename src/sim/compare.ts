import { seatList } from "../game/seats";
import type { DefinitionIdentity, GameDefinition } from "../game/definition";
import type { GameModeId } from "../game/ruleset";
import type { PlayerId } from "../game/types";
import { victoryCardsHeld } from "../game/victory";
import type { RulesetPatch } from "./io";
import type { Policy } from "./policies";
import { runGame } from "./runner";
import { gameDecision } from "./telemetry";
import type { GameDecision } from "./telemetry";

/** A comparison is one A against three B: the four seats of a default table. */
const COMPARE_SEATS = seatList({});

/**
 * Is bot A stronger than bot B? A takes one seat and B the other three. Every seed is
 * played with A in each seat in turn, on each board asked, so seat order cancels; one
 * seed's games are a block. If A plays like B it wins a quarter of the games. Two
 * sequential tests read A's wins after each block and stop the run once the answer is
 * clear, since games are slow and the machine is small.
 */

export type CompareBoard = "continental" | "archipelago";

export type Verdict = "stronger" | "weaker" | "no-difference" | "undecided";

export type CompareConfig = {
  /** The two bots, as they were asked for. */
  a: string;
  b: string;
  /** Both sides are one bot: each seed is played once and counted for all four seats. */
  sameBot: boolean;
  baseSeed: number;
  /** The gap in win rate the tests look for, either side of a quarter. */
  margin: number;
  /** The most games to count. Whole blocks only, so it is rounded down. */
  cap: number;
  mode: GameModeId;
  /** The boards every seed is played on, each with the rules its games run under. */
  boards: {
    board: CompareBoard;
    turns: number;
    rulesetPatch: RulesetPatch | null;
    definition: DefinitionIdentity;
  }[];
};

/** One game to play. A's seat is null when both sides are the same bot. */
export type CompareGame = {
  block: number;
  slot: number;
  seed: number;
  board: CompareBoard;
  aSeat: PlayerId | null;
};

export type GameOutcome = {
  /** The engine's winner; null for a game that stopped unfinished. */
  winner: PlayerId | null;
  decidedBy: GameDecision | null;
  /** Titles each seat held at the end. */
  titles: Record<PlayerId, number>;
};

type CompareRow = GameOutcome & {
  seed: number;
  board: CompareBoard;
  aSeat: PlayerId;
  aWon: boolean;
};

type CompareTally = {
  games: number;
  wins: number;
  /** Games the engine named no winner for. They count as not won by A. */
  noWinner: number;
  winRate: number;
  /** Every game taken as independent. */
  wilson95: [number, number];
  /** A seed's games share a board and a deck, so the seed is the unit here. */
  bySeed: {
    seeds: number;
    gamesPerSeed: number;
    meanWins: number;
    /** Null with one seed, which has no spread. */
    standardError: number | null;
    winRate95: [number, number] | null;
  };
};

type TestResult = {
  p1: number;
  llr: number;
  /** The hypothesis the test stopped on; null while it is still open. */
  accepted: "p0" | "p1" | null;
  /** Games counted when it stopped, or so far. */
  games: number;
};

export type CompareReport = {
  meta: Omit<CompareConfig, "cap"> & {
    /** The cap in whole blocks. */
    cap: number;
    gamesPerSeed: number;
    generatedAt: string;
  };
  verdict: Verdict;
  stoppedEarly: boolean;
  tests: {
    p0: number;
    alpha: number;
    beta: number;
    acceptP1: number;
    acceptP0: number;
    stronger: TestResult;
    weaker: TestResult;
  };
  totals: CompareTally;
  perBoard: Partial<Record<CompareBoard, CompareTally>>;
  perSeat: Record<PlayerId, CompareTally>;
  /** Mean final titles: A's seat against the mean of B's three. */
  titles: { a: number; b: number };
  perGame: CompareRow[];
};

/** How long the games took. It changes from run to run, so it is kept out of
 *  {@link CompareReport}, which does not. */
export type CompareTiming = {
  wallSeconds: number;
  gamesPlayed: number;
  /** Games that finished past the seed the tests stopped on, and were not counted. */
  gamesDropped: number;
  games: { seed: number; board: CompareBoard; aSeat: PlayerId | null; seconds: number }[];
};

/** A's share of the wins if it plays like B. */
const P0 = 1 / COMPARE_SEATS.length;
const ALPHA = 0.05;
const BETA = 0.05;
// Wald's thresholds for a sequential probability ratio test.
const ACCEPT_P1 = Math.log((1 - BETA) / ALPHA);
const ACCEPT_P0 = Math.log(BETA / (1 - ALPHA));

const round = (value: number) => Math.round(value * 1e4) / 1e4;

/** Log likelihood ratio of `wins` in `games` Bernoulli trials, p1 against a quarter. */
function logLikelihoodRatio(p1: number, wins: number, games: number): number {
  return wins * Math.log(p1 / P0) + (games - wins) * Math.log((1 - p1) / (1 - P0));
}

function gamesPerSeed(config: CompareConfig): number {
  return config.boards.length * COMPARE_SEATS.length;
}

/** Whole seeds that fit under the cap. */
export function seedCount(config: CompareConfig): number {
  return Math.floor(config.cap / gamesPerSeed(config));
}

/** The games to play, seed by seed: each board, with A in each seat. The same bot on
 *  both sides makes the four seatings one game, so it is planned once. */
export function comparePlan(config: CompareConfig): CompareGame[][] {
  return Array.from({ length: seedCount(config) }, (_, block) =>
    config.boards
      .flatMap(({ board }) =>
        (config.sameBot ? [null] : COMPARE_SEATS).map((aSeat) => ({ board, aSeat })),
      )
      .map((game, slot) => ({ block, slot, seed: (config.baseSeed + block) >>> 0, ...game })),
  );
}

function wilson95(wins: number, games: number): [number, number] {
  const z = 1.96;
  const rate = wins / games;
  const scale = 1 + (z * z) / games;
  const centre = rate + (z * z) / (2 * games);
  const half = z * Math.sqrt((rate * (1 - rate)) / games + (z * z) / (4 * games * games));
  return [round(Math.max(0, (centre - half) / scale)), round(Math.min(1, (centre + half) / scale))];
}

function tally(rows: CompareRow[]): CompareTally {
  const wins = rows.filter((row) => row.aWon).length;
  const winsBySeed = new Map<number, number>();
  for (const row of rows) {
    winsBySeed.set(row.seed, (winsBySeed.get(row.seed) ?? 0) + (row.aWon ? 1 : 0));
  }

  const seeds = winsBySeed.size;
  const perSeed = rows.length / seeds;
  const meanWins = wins / seeds;
  const squares = [...winsBySeed.values()].reduce((sum, won) => sum + (won - meanWins) ** 2, 0);
  const standardError = seeds > 1 ? Math.sqrt(squares / (seeds - 1) / seeds) : null;

  return {
    games: rows.length,
    wins,
    noWinner: rows.filter((row) => row.winner === null).length,
    winRate: round(wins / rows.length),
    wilson95: wilson95(wins, rows.length),
    bySeed: {
      seeds,
      gamesPerSeed: perSeed,
      meanWins: round(meanWins),
      standardError: standardError === null ? null : round(standardError),
      winRate95:
        standardError === null
          ? null
          : [
              round(Math.max(0, (meanWins - 1.96 * standardError) / perSeed)),
              round(Math.min(1, (meanWins + 1.96 * standardError) / perSeed)),
            ],
    },
  };
}

/**
 * Files finished games and reads the tests. Games may arrive in any order, as they do
 * from worker processes: a seed is counted only once every seed before it is, and
 * nothing is counted past the seed a test stops on. So the report depends on the games
 * alone, not on which finished first or how many were in flight at the stop.
 */
export function startCompare(config: CompareConfig) {
  const blocks = comparePlan(config);
  if (blocks.length === 0) {
    throw new Error(`--games ${config.cap} is less than one seed's ${gamesPerSeed(config)} games`);
  }
  // The weaker test's p1 must stay above zero.
  if (!(config.margin > 0 && config.margin < P0)) {
    throw new Error(`--margin must be above 0 and below ${P0} (got ${config.margin})`);
  }

  const played: (GameOutcome | undefined)[][] = blocks.map((games) => games.map(() => undefined));
  const rows: CompareRow[] = [];
  let counted = 0;
  let wins = 0;
  let verdict: Verdict | null = null;
  const stronger: TestResult = { p1: P0 + config.margin, llr: 0, accepted: null, games: 0 };
  const weaker: TestResult = { p1: P0 - config.margin, llr: 0, accepted: null, games: 0 };

  const countNextSeed = () => {
    blocks[counted].forEach(({ seed, board, aSeat }, slot) => {
      const { winner, decidedBy, titles } = played[counted][slot]!;
      for (const seat of aSeat === null ? COMPARE_SEATS : [aSeat]) {
        rows.push({ seed, board, aSeat: seat, winner, aWon: winner === seat, decidedBy, titles });
      }
    });
    counted += 1;
    wins = rows.filter((row) => row.aWon).length;

    // Each game is taken as one independent trial. A seed's rotations are not: under
    // the null they are negatively correlated (the same bot in every seat wins exactly
    // one rotation in four), so taking them as independent is conservative. A test
    // that has stopped keeps its answer.
    for (const test of [stronger, weaker]) {
      if (test.accepted) continue;
      test.llr = logLikelihoodRatio(test.p1, wins, rows.length);
      test.games = rows.length;
      test.accepted = test.llr >= ACCEPT_P1 ? "p1" : test.llr <= ACCEPT_P0 ? "p0" : null;
    }

    if (stronger.accepted === "p1") verdict = "stronger";
    else if (weaker.accepted === "p1") verdict = "weaker";
    else if (stronger.accepted === "p0" && weaker.accepted === "p0") verdict = "no-difference";
    else if (counted === blocks.length) verdict = "undecided";
  };

  return {
    /** Every game up to the cap, in the order to play them. */
    games: blocks.flat(),

    /** Files one finished game and says where the run stands. Once `done`, the rest of
     *  the games need not be played, and any that still arrive change nothing. */
    record(game: CompareGame, outcome: GameOutcome) {
      played[game.block][game.slot] = outcome;
      while (verdict === null && played[counted].every((filed) => filed !== undefined)) {
        countNextSeed();
      }
      return {
        done: verdict !== null,
        seeds: counted,
        games: rows.length,
        wins,
        stronger: stronger.llr,
        weaker: weaker.llr,
      };
    },

    report(generatedAt: string): CompareReport {
      const { cap: _asked, ...settings } = config;
      const mean = (pick: (row: CompareRow) => number) =>
        round(rows.reduce((sum, row) => sum + pick(row), 0) / rows.length);
      const tallyOf = (keep: (row: CompareRow) => boolean) => tally(rows.filter(keep));
      const allTitles = (row: CompareRow) =>
        COMPARE_SEATS.reduce((sum, seat) => sum + row.titles[seat], 0);

      return {
        meta: {
          ...settings,
          cap: blocks.length * gamesPerSeed(config),
          gamesPerSeed: gamesPerSeed(config),
          generatedAt,
        },
        verdict: verdict ?? "undecided",
        stoppedEarly: counted < blocks.length,
        tests: {
          p0: P0,
          alpha: ALPHA,
          beta: BETA,
          acceptP1: round(ACCEPT_P1),
          acceptP0: round(ACCEPT_P0),
          stronger: { ...stronger, p1: round(stronger.p1), llr: round(stronger.llr) },
          weaker: { ...weaker, p1: round(weaker.p1), llr: round(weaker.llr) },
        },
        totals: tally(rows),
        perBoard: Object.fromEntries(
          config.boards.map(({ board }) => [board, tallyOf((row) => row.board === board)]),
        ),
        perSeat: Object.fromEntries(
          COMPARE_SEATS.map((seat) => [seat, tallyOf((row) => row.aSeat === seat)]),
        ) as Record<PlayerId, CompareTally>,
        titles: {
          a: mean((row) => row.titles[row.aSeat]),
          b: mean((row) => (allTitles(row) - row.titles[row.aSeat]) / (COMPARE_SEATS.length - 1)),
        },
        perGame: rows,
      };
    },
  };
}

/** Plays the games one after another until the tests stop or the cap is reached. */
export function runCompare(
  config: CompareConfig,
  playGame: (game: CompareGame) => GameOutcome,
  generatedAt: string,
): CompareReport {
  const compare = startCompare(config);
  for (const game of compare.games) {
    if (compare.record(game, playGame(game)).done) break;
  }
  return compare.report(generatedAt);
}

/** What a real game needs beyond its seed, board and seating. */
export type CompareTable = {
  a: Policy;
  b: Policy;
  mode: GameModeId;
  patch: RulesetPatch | null;
  definition: GameDefinition;
  turns: number;
};

/** Plays one game to its end: B in every seat but A's. */
export function playCompareGame(table: CompareTable, game: CompareGame): GameOutcome {
  const G = runGame({
    seed: game.seed,
    mode: table.mode,
    patch: table.patch,
    definition: table.definition,
    boardLayout: game.board,
    policy: table.b,
    seatPolicies: game.aSeat === null ? undefined : { [game.aSeat]: table.a },
    turns: table.turns,
    trimLogTo: 200,
  });

  return {
    winner: G.phase === "gameOver" ? G.winner : null,
    decidedBy: gameDecision(G),
    titles: Object.fromEntries(
      COMPARE_SEATS.map((seat) => [seat, victoryCardsHeld(G, seat)]),
    ) as Record<PlayerId, number>,
  };
}
