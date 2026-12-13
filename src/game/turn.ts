import { getNationalIdeas, ideaDraftOrder, takeNationalIdea } from "./ideas";
import { GAME_CONFIG, TEST_OPENING_SETUP } from "./config";
import { PLAYER_IDS } from "./data";
import {
  applyUnrestAtTurnEnd,
  collectIncome,
  createInitialState,
  createInitialStateFromDefinition,
  revealYearCard,
  placeCapital,
  pendingDecisionReasons,
  placeColony,
  resolveArrivingPops,
  startNewYear,
} from "./rules";
import type { MoveResult } from "./rules";
import { unfedAtTurnEnd } from "./economy/income";
import { drawFreeCard, freeCardDue } from "./devCards";
import { checkVictoryAtTurnStart } from "./victory";
import { tickLuxurySuppression } from "./luxury";
import { closeOffers } from "./trade";
import {
  closeDealsAtYearEnd,
  dealEndTurnReason,
  returnLoansAtTurnEnd,
  startLoanTurns,
} from "./deals";
import { openAssembly, shouldOpenAssembly } from "./assembly/assembly";
import { GAME_MODES } from "./ruleset";
import type { Ruleset } from "./ruleset";
import type { BoardLayout, HegemonyState, Phase, PlayerId, SettlementKind } from "./types";
import type { GameDefinition } from "./definition";

/**
 * The pure turn machine. It owns phase / currentPlayer / turn transitions on
 * {@link HegemonyState} (which now carries those fields), so the whole game is a
 * single serializable value and the turn flow can be tested without React.
 */

/** Create a new game in the configured mode. When the dev preload flag is on, run the scripted 4-player setup. */
export function createGame(
  seed: number,
  ruleset: Ruleset = GAME_MODES[GAME_CONFIG.mode].ruleset,
  boardLayout: BoardLayout = GAME_CONFIG.boardLayout,
  preloadOpeningSetup: boolean = GAME_CONFIG.preloadOpeningSetupForTesting,
): HegemonyState {
  const G = createInitialState(seed, ruleset, boardLayout);

  if (preloadOpeningSetup) {
    runPreloadOpeningSetup(G);
  }

  return G;
}

/** Create a game from an already resolved immutable definition. */
export function createGameFromDefinition(
  definition: GameDefinition,
  seed: number,
  boardLayout: BoardLayout = GAME_CONFIG.boardLayout,
  preloadOpeningSetup: boolean = GAME_CONFIG.preloadOpeningSetupForTesting,
  names?: Record<PlayerId, string>,
): HegemonyState {
  const G = createInitialStateFromDefinition(definition, seed, boardLayout, names);

  if (preloadOpeningSetup) {
    runPreloadOpeningSetup(G);
  }

  return G;
}

export function nextPlayer(playerID: PlayerId): PlayerId {
  const index = PLAYER_IDS.indexOf(playerID);
  return PLAYER_IDS[(index + 1) % PLAYER_IDS.length];
}

/**
 * The seats who act before `seat`'s next turn starts, in order: the seat playing now
 * (unless it is `seat`), then each turn start after it. When the year turns the new
 * opener follows the last seat, as {@link finishTurn} plays it.
 */
export function seatsBefore(G: HegemonyState, seat: PlayerId): PlayerId[] {
  const seats: PlayerId[] = G.currentPlayer === seat ? [] : [G.currentPlayer];
  let opener = G.yearOpener;
  let at = G.currentPlayer;
  for (let guard = 0; guard < PLAYER_IDS.length * 2; guard += 1) {
    let next = nextPlayer(at);
    if (next === opener) {
      opener = nextPlayer(opener);
      next = opener;
    }
    if (next === seat) break;
    if (!seats.includes(next)) seats.push(next);
    at = next;
  }
  return seats;
}

function setupPhaseFor(kind: SettlementKind): Phase {
  return kind === "capital" ? "setupCapital" : kind === "city" ? "setupCity" : "setupColony";
}

/**
 * Advance the setup machine one placement. Setup runs in SNAKE order
 * (roadmap-appendix D3c): round 0 goes 0→3, round 1 goes 3→0, and so on — the
 * player who picks last in one round picks first in the next. Once every player
 * has placed everything the ruleset's setup list owes, the National Idea draft runs
 * as the snake's next round; gameplay then begins with the year's opener. A game
 * whose content has no Ideas (a sim batch can ask for one) has no draft.
 */
export function advanceSetupTurn(G: HegemonyState) {
  G.turn += 1;

  const totalRounds = G.ruleset.setup.length;

  for (let round = 0; round < totalRounds; round += 1) {
    const order = round % 2 === 0 ? PLAYER_IDS : [...PLAYER_IDS].reverse();

    for (const playerID of order) {
      if (G.players[playerID].settlements.length <= round) {
        G.currentPlayer = playerID;
        G.phase = setupPhaseFor(G.ruleset.setup[round]);
        return;
      }
    }
  }

  if (getNationalIdeas(G).length === 0) {
    G.phase = "gameplay";
    G.currentPlayer = G.yearOpener;
    return;
  }

  G.phase = "setupIdeas";
  G.currentPlayer = ideaDraftOrder(G)[0];
}

/** Start-of-turn automation: reveal the year's card, check victory, expire luxury
 *  suppression, then collect income (including the player-card draw) and settle deals. */
export function beginGameplayTurn(G: HegemonyState) {
  if (G.phase !== "gameplay") {
    return;
  }

  // Year 1's card: later years reveal theirs in startNewYear.
  if (!G.activeYearCard) {
    revealYearCard(G);
  }

  checkVictoryAtTurnStart(G);

  if (G.phase !== "gameplay") {
    return;
  }

  tickLuxurySuppression(G, G.currentPlayer);
  startLoanTurns(G, G.currentPlayer);
  collectIncome(G, G.currentPlayer, "automatic");
}

/**
 * Commit the current turn. A seat that ends short of food first chooses who leaves;
 * {@link commitTurn} follows that choice, or runs at once when everyone is fed.
 */
export function endTurn(G: HegemonyState): MoveResult {
  if (pendingDecisionReasons(G).length > 0) {
    return { ok: false, reasons: [] };
  }
  const deal = dealEndTurnReason(G);
  if (deal) return { ok: false, reasons: [deal] };

  closeOffers(G);
  const unfed = unfedAtTurnEnd(G, G.currentPlayer);
  if (unfed > 0) {
    G.pendingHunger = { playerID: G.currentPlayer, unfed };
    return { ok: true };
  }

  return commitTurn(G);
}

/**
 * Hunger is settled: test unrest and the free card before the player, year or Assembly
 * changes. A riot suspends the handoff until its insurance and roll have resolved.
 */
export function commitTurn(G: HegemonyState): MoveResult {
  const current = G.currentPlayer;
  // No food debt leaves the turn, also when no free pop was there to pay for it.
  const resources = G.players[current].resources;
  resources.food = Math.max(0, resources.food);

  // The free card is read with the riot check, after hunger, on the level without calm.
  const freeCard = freeCardDue(G, current);
  applyUnrestAtTurnEnd(G, current);
  if (freeCard) drawFreeCard(G, current);
  return G.pendingRiot ? { ok: true } : finishTurn(G);
}

/** Pass a committed turn, after its riot or revolt. The unrest check must not run twice. */
export function finishTurn(G: HegemonyState): MoveResult {
  const current = G.currentPlayer;
  returnLoansAtTurnEnd(G, current);
  let next = nextPlayer(current);

  if (next === G.yearOpener) {
    closeDealsAtYearEnd(G);
    startNewYear(G);

    if (G.phase !== "gameplay") {
      // The year deck (the clock) ran out — the exhaustion tally ended the game.
      return { ok: true };
    }

    // A new year moves the opener on (handled in startNewYear); the new opener
    // leads the year, and everyone still plays exactly once a year.
    next = G.yearOpener;

    // In a sitting year the Assembly sits BEFORE the opener plays (§1.1). It
    // suspends the turn machine rather than sharing it: we hand control to the agora
    // and remember whose turn we owe, and `closeAssembly` opens that turn for real.
    if (shouldOpenAssembly(G)) {
      openAssembly(G, next);
      return { ok: true };
    }
  }

  beginTurnFor(G, next);
  return { ok: true };
}

/**
 * Open one player's turn: arrivals, victory, luxury expiry, income and deals.
 * Extracted from {@link endTurn} because the Assembly suspends play *between* the
 * year turning and the opener's turn — so `closeAssembly` needs to run exactly this
 * sequence, and there must be only one copy of it.
 */
export function beginTurnFor(G: HegemonyState, playerID: PlayerId) {
  G.currentPlayer = playerID;
  G.turn += 1;

  resolveArrivingPops(G, playerID);
  checkVictoryAtTurnStart(G);

  if (G.phase !== "gameplay") {
    return;
  }

  tickLuxurySuppression(G, playerID);
  startLoanTurns(G, playerID);
  collectIncome(G, playerID, "automatic");
  // Pops traded after their giver's income this year land now: they have worked.
  resolveArrivingPops(G, playerID);
}

/**
 * Dismiss the Assembly's closing recap and hand play back to the year's opener.
 * Prizes resolve with each ballot item, so closing only resumes the turn.
 */
export function closeAssembly(G: HegemonyState): MoveResult {
  const session = G.assembly;

  if (!session || session.phase !== "closing") {
    return { ok: false, reasons: [] };
  }

  const resume = session.resumePlayer;
  G.assembly = null;

  beginTurnFor(G, resume);
  return { ok: true };
}

const PRELOAD_IDEAS = [
  "assembly-brokers",
  "city-pioneers",
  "harbour-planning",
  "frontier-charter",
] as const;

/** Replay the scripted metropolis+colony opening through the real machine (dev preload). */
function runPreloadOpeningSetup(G: HegemonyState) {
  // The scripted opening supplies one metropolis + one founding colony per player, so
  // it fits the standard setup; other modes start from the empty flow.
  if (G.ruleset.setup.join() !== "capital,colony") {
    throw new Error("The scripted preload only fits the capital+colony standard setup.");
  }

  let guard = 0;

  while (G.phase !== "setupIdeas") {
    if (guard++ > 16) {
      throw new Error("Invalid test setup: setup did not converge.");
    }

    const placement = TEST_OPENING_SETUP.find(
      (candidate) => candidate.playerID === G.currentPlayer,
    );

    if (!placement) {
      throw new Error(`Invalid test setup: no placement for player ${G.currentPlayer}.`);
    }

    const result =
      G.phase === "setupCapital"
        ? placeCapital(G, placement.playerID, placement.capital.tileId, placement.capital.pops)
        : placeColony(G, placement.playerID, placement.colony.tileId, placement.colony.pops);

    if (!result.ok) {
      throw new Error(`Invalid test setup: ${placement.playerID} cannot place during ${G.phase}.`);
    }

    advanceSetupTurn(G);
  }

  // The draft is exclusive, so each seat takes a different low-impact Idea.
  for (const ideaId of PRELOAD_IDEAS) takeNationalIdea(G, G.currentPlayer, ideaId);
  beginGameplayTurn(G);
}
