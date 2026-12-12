import { produce } from "immer";
import { copyForEval } from "./evalCopy";
import {
  getNationalIdeas,
  getTakeIdeaStatus,
  ideaPopTargets,
  ideaTakesPop,
  takeNationalIdea,
} from "./ideas";
import type { NationalIdeaId, IdeaPopChoice } from "./ideaTypes";
import {
  buildBuilding,
  foundColony,
  growPop,
  movePops,
  placeCapital,
  placeCity,
  placeColony,
  upgradeColonyToCity,
} from "./actions";
import {
  TRADABLE_MATERIALS,
  bankBuy,
  bankSell,
  dole,
  getBankBuyStatus,
  getBankSellStatus,
  getDoleStatus,
} from "./bank";
import {
  CIVIC_CALM_PAYMENTS,
  DEMOTE_FROM,
  PROMOTE_FROM,
  civicCalm,
  demotePop,
  getCivicCalmStatus,
  getDemotePopStatus,
  getPromotePopStatus,
  promotePop,
} from "./civic";
import type { CivicCalmPayment } from "./civic";
import {
  CONCESSION_FROM,
  buyRiotInsurance,
  getBuyRiotInsuranceStatus,
  getResolveRiotPopStatus,
  resolveRiot,
  resolveRiotPop,
} from "./riot";
import { buyDevCard, devCardPlays, getBuyDevCardStatus, playDevCard } from "./devCards";
import { getAuthoredGameContent, getRiotTable } from "./content";
import { EMPTY_POPS, GROWABLE_POPS, POP_TYPES, totalPops } from "./core/pops";
import { formatPopName, formatPops } from "./core/format";
import { getOwnedSettlement, getTile } from "./core/query";
import { MOVE_OK, invalid } from "./core/results";
import type { MoveResult } from "./core/results";
import {
  canDeclinePlayerEvent,
  getAddPopsEffect,
  getEventPopTargetTileIds,
  resolvePendingPlayerEvent,
} from "./events";
import { hungerLeaveOptions, resolveHunger } from "./hunger";
import { setupCapitalCount } from "./ruleset";
import {
  canPlaceColonyOnTile,
  isAdjacentToCity,
  settledTiles,
  settlementOpenSlots,
  settlementSlaveResource,
  settlementWorkingSlaves,
} from "./settlement";
import {
  foundColonyStanding,
  getBuildBuildingOptions,
  getFoundColonyStatus,
  getGrowPopStatus,
  getMovePopsStatus,
  getUpgradeColonyToCityStatus,
} from "./status";
import { claimableLuxuriesAt } from "./luxury";
import { advanceSetupTurn, beginGameplayTurn, closeAssembly, endTurn } from "./turn";
import {
  keptLaw,
  proposalReason,
  repealableLawIds,
  assemblyBribe,
  getAssemblyBuyVoteStatus,
  getAssemblyDrawStatus,
  getAssemblyRepealStatus,
  assemblyDiscardHeld,
  assemblyDraw,
  assemblyPass,
  assemblyPropose,
  assemblyProposeRepeal,
  assemblyReady,
  assemblyVote,
  getAssemblyReadyStatus,
  getResolutionCard,
  POLITICIANS,
  VOTE_PAYMENTS,
} from "./assembly";
import type { PoliticianId, VotePayment } from "./assembly";
import { PLAYER_IDS } from "./data";
import { commandActorEligibility, eligibleActors, outOfTurnActors } from "./actors";
import {
  counterOf,
  dealEnd,
  getDealEndStatus,
  getTradeAnswerStatus,
  getTradeSettleStatus,
  getTradeWithdrawStatus,
  tradeAnswer,
  tradeOffer,
  tradePlaceChoices,
  tradeSettle,
  tradeWithdraw,
} from "./trade";
import { dealEndTurnReason, dealShortfall, dealsAwaitingAnswer, dealsOf } from "./deals";
import type {
  BuildingId,
  HegemonyState,
  HungerLeave,
  PlayerId,
  PopType,
  Pops,
  Resource,
  Resources,
  RiotInsuranceId,
  RiotPay,
  TradableMaterial,
  TradeAnswer,
  TradeBundle,
  TradePlaces,
  TradeTerms,
} from "./types";
import { assertStateDefinition } from "./definition";
import type { GameDefinition } from "./definition";
import type { LogEntry } from "./types";
import { assertGameInvariants } from "./invariants";

/**
 * Legal-move enumeration + a uniform dispatcher over the engine's mutators, so a
 * headless driver (sim CLI, bots, tests) can ask "what can this player do?" and
 * apply the answer without knowing per-move call shapes.
 *
 * Deliberately NOT re-exported from the ./rules barrel: this module imports
 * ./turn (which itself imports ./rules), so barreling it would close a cycle.
 * Import it directly as ./legalMoves.
 *
 * Enumeration reuses the get*Status validators — the same predicates the moves
 * themselves re-check — so an enumerated move always applies cleanly. movePops is
 * enumerated as a bounded set of strategically meaningful bundles per source→target
 * pair (a single pop of each type, the whole stack of each type, the entire
 * settlement, and as many slaves as the target has slots open — deduplicated). A seat
 * has one move a turn, so a bundle is all it can send that turn. collectIncome is never
 * enumerated (it happens
 * automatically at the start of every gameplay turn).
 */

/**
 * Serializable player intent. Commands contain only choices the player is allowed
 * to make; effective costs, blocked reasons, and random outcomes stay engine-owned.
 */
export type GameCommand =
  | { type: "placeCapital"; tileId: string; pops: Pops }
  | { type: "placeCity"; tileId: string; pops: Pops }
  | { type: "placeColony"; tileId: string; pops: Pops }
  | { type: "foundColony"; tileId: string; sourceTileId: string; pop: PopType }
  | { type: "upgradeColonyToCity"; tileId: string }
  | {
      type: "buildBuilding";
      tileId: string;
      buildingId: BuildingId;
      /** Port only: the shared vertex of the luxury good this Port claims. Required
       *  when two goods are reachable — the choice is the player's, never a default. */
      claimVertexId?: string;
    }
  | { type: "growPop"; tileId: string; pop: PopType }
  | { type: "movePops"; sourceTileId: string; targetTileId: string; pops: Pops }
  /** Resolve the drawn card, or decline a pop card: it goes to the bottom of the deck. */
  | { type: "resolveEvent"; targetTileId?: string; decline?: boolean }
  /** Hunger: which freemen or citizens leave, one entry per pop. */
  | { type: "resolveHunger"; leave: HungerLeave[] }
  | { type: "bankSell"; material: TradableMaterial }
  | { type: "bankBuy"; material: TradableMaterial }
  /** The Dole: influence for food. */
  | { type: "dole" }
  | { type: "pickIdea"; ideaId: NationalIdeaId; target?: IdeaPopChoice }
  | { type: "buyIdea"; ideaId: NationalIdeaId; target?: IdeaPopChoice }
  | { type: "civicCalm"; payment: CivicCalmPayment }
  | { type: "promotePop"; tileId: string; from: PopType }
  | { type: "demotePop"; tileId: string; from: PopType }
  /** Buy the top development card: a yield lands at once, a held card is kept. */
  | { type: "buyDevCard" }
  /** Play a held card by instance id, with the choice it asks for. */
  | {
      type: "playDevCard";
      card: string;
      resource?: Resource;
      tileId?: string;
      target?: PlayerId;
    }
  | {
      type: "buyRiotInsurance";
      optionId: RiotInsuranceId;
      demoteTarget?: { tileId: string; from: PopType };
    }
  | { type: "resolveRiot" }
  /** One pop the rolled riot takes: lose it, or discard a held card drawn at random. */
  | { type: "resolveRiotPop"; pay: RiotPay }
  // ── The Assembly (Phase 3-B). While a session is open these are the ONLY legal
  //    moves: the agora suspends the turn machine, so every gameplay verb is shut
  //    off until the house rises.
  | { type: "assemblyDraw"; politician: PoliticianId }
  | { type: "assemblyDiscardHeld" }
  | { type: "assemblyPropose"; target?: PlayerId }
  | { type: "assemblyProposeRepeal"; cardId: string }
  | { type: "assemblyPass" }
  | { type: "assemblyBribe"; payment: VotePayment }
  | { type: "assemblyVote"; yea: boolean }
  | { type: "assemblyClose" }
  /** Done preparing: the seat has sealed, and makes no new offers. */
  | { type: "assemblyReady" }
  // ── Trade. Offers name rivals, or none for the table; terms read from the offering
  //    seat. Places name the acting seat's own settlements for traded pops.
  | { type: "tradeOffer"; to: PlayerId[]; terms: TradeTerms; places: TradePlaces }
  | { type: "tradeAnswer"; offerId: string; answer: TradeAnswer }
  | { type: "tradeSettle"; offerId: string; partner: PlayerId; places: TradePlaces }
  | { type: "tradeWithdraw"; offerId: string }
  // ── Standing deals (rules.md, Standing deals). A seat ends one on its own turn, and
  //    answers a partner's short payment at its income: keep takes what was paid.
  | { type: "dealEnd"; dealId: string }
  | { type: "dealShortfall"; dealId: string; keep: boolean }
  | { type: "endTurn" };

/** Engine-derived presentation for one currently legal command. */
export type LegalOption = {
  command: GameCommand;
  cost?: Partial<Resources>;
  blockedReasons: string[];
};

/** Internal enumeration shape before derived fields are split from the command. */
type DerivedCommand = GameCommand & { cost?: Partial<Resources> };

/**
 * Every move `playerID` may take right now, in deterministic order (board/index
 * order within each move type, move types in declaration order). Off-turn
 * players get an empty list. While a player event is pending, resolving it is
 * the ONLY legal move — everything else, including endTurn, is blocked.
 */
function enumerateDerivedCommands(G: HegemonyState, playerID: PlayerId): DerivedCommand[] {
  assertStateDefinition(G);
  if (!eligibleActors(G).includes(playerID)) {
    return outOfTurnActors(G).some((actor) => actor.seat === playerID)
      ? enumerateTradeCommands(G, playerID)
      : [];
  }

  if (G.pendingHunger) {
    return hungerLeaveOptions(G, playerID).map((leave) => ({ type: "resolveHunger", leave }));
  }

  if (G.pendingPlayerEvent) {
    return G.pendingPlayerEvent.playerID === playerID ? enumerateEventResolutions(G, playerID) : [];
  }

  // A pending riot blocks the turn on the table: declare insurance or roll.
  if (G.pendingRiot) {
    return G.pendingRiot.playerID === playerID ? enumerateRiotMoves(G, playerID) : [];
  }

  // The Assembly outranks everything: while it sits, the only moves are its own.
  if (G.assembly) {
    return enumerateAssemblyMoves(G, playerID);
  }

  switch (G.phase) {
    case "setupIdeas":
      return enumerateIdeaCommands(G, playerID, "pickIdea");
    case "setupCapital":
      return enumerateCapitalPlacements(G, playerID);
    case "setupCity":
      return enumerateCityPlacements(G, playerID);
    case "setupColony":
      return enumerateColonyPlacements(G, playerID);
    case "gameplay":
      return enumerateGameplayMoves(G, playerID);
    case "gameOver":
      return [];
  }
}

/** Every currently legal intent plus engine-derived presentation data. */
export function enumerateLegalOptions(G: HegemonyState, playerID: PlayerId): LegalOption[] {
  return enumerateDerivedCommands(G, playerID).map(({ cost, ...command }) => ({
    command: command as GameCommand,
    ...(cost ? { cost } : {}),
    blockedReasons: [],
  }));
}

/** Intent-only view used by clients, policies, and replay recording. */
export function enumerateLegalCommands(G: HegemonyState, playerID: PlayerId): GameCommand[] {
  return enumerateLegalOptions(G, playerID).map((option) => option.command);
}

/**
 * The authoritative turn/phase/pending gate for {@link transition}. Enumeration
 * already refuses to list an illegal command, but transition is the engine's public
 * dispatcher — a driver (or a future off-turn caller) could hand it any command — so
 * the boundary is re-checked here rather than trusted. Mirrors the same
 * currentPlayer / phase / pending conditions {@link enumerateLegalCommands} gates on,
 * so it never rejects a legitimately enumerated command.
 */
function checkMoveAllowed(G: HegemonyState, playerID: PlayerId, move: GameCommand): MoveResult {
  const eligibility = commandActorEligibility(G, playerID, move);
  return eligibility.eligible ? MOVE_OK : invalid(eligibility.reasons[0]);
}

/**
 * Apply an enumerated command through the engine's own mutators. Setup placements
 * also advance the setup turn machine (and bootstrap gameplay on the final
 * placement), so a driver can run the whole game through this one entry point.
 * The boundary guard runs first, so an off-turn move or a move made during the
 * wrong phase / a pending event or riot is rejected authoritatively — not left
 * to the individual mutators' partial checks.
 */
function applyCommandMutable(G: HegemonyState, playerID: PlayerId, move: GameCommand): MoveResult {
  assertStateDefinition(G);
  const allowed = checkMoveAllowed(G, playerID, move);
  if (!allowed.ok) {
    return allowed;
  }

  switch (move.type) {
    case "placeCapital":
    case "placeCity":
    case "placeColony": {
      const place =
        move.type === "placeCapital"
          ? placeCapital
          : move.type === "placeCity"
            ? placeCity
            : placeColony;
      const result = place(G, playerID, move.tileId, move.pops);
      if (result.ok) {
        advanceSetupTurn(G);
        if (G.phase === "gameplay") {
          beginGameplayTurn(G);
        }
      }
      return result;
    }
    case "pickIdea":
    case "buyIdea": {
      if ((move.type === "pickIdea") !== (G.phase === "setupIdeas"))
        return invalid("Wrong Idea action.");
      const result = takeNationalIdea(G, playerID, move.ideaId, move.target);
      if (result.ok && move.type === "pickIdea" && G.phase === "gameplay") beginGameplayTurn(G);
      return result;
    }
    case "foundColony":
      return foundColony(G, playerID, move.tileId, move.sourceTileId, move.pop);
    case "upgradeColonyToCity":
      return upgradeColonyToCity(G, playerID, move.tileId);
    case "buildBuilding":
      return buildBuilding(G, playerID, move.tileId, move.buildingId, move.claimVertexId);
    case "growPop":
      return growPop(G, playerID, move.tileId, move.pop);
    case "movePops":
      return movePops(G, playerID, move.sourceTileId, move.targetTileId, move.pops);
    case "resolveEvent":
      return resolvePendingPlayerEvent(G, playerID, move.targetTileId, move.decline === true);
    case "resolveHunger":
      return resolveHunger(G, playerID, move.leave);
    case "bankSell":
      return bankSell(G, playerID, move.material);
    case "bankBuy":
      return bankBuy(G, playerID, move.material);
    case "dole":
      return dole(G, playerID);
    case "civicCalm":
      return civicCalm(G, playerID, move.payment);
    case "promotePop":
      return promotePop(G, playerID, move.tileId, move.from);
    case "demotePop":
      return demotePop(G, playerID, move.tileId, move.from);
    case "buyDevCard":
      return buyDevCard(G, playerID);
    case "playDevCard":
      return playDevCard(G, playerID, move);
    case "buyRiotInsurance":
      return buyRiotInsurance(G, playerID, move.optionId, move.demoteTarget);
    case "resolveRiot":
      return resolveRiot(G, playerID);
    case "resolveRiotPop":
      return resolveRiotPop(G, playerID, move.pay);
    case "assemblyDraw":
      return assemblyDraw(G, playerID, move.politician);
    case "assemblyDiscardHeld":
      return assemblyDiscardHeld(G, playerID);
    case "assemblyPropose":
      return assemblyPropose(G, playerID, move.target);
    case "assemblyProposeRepeal":
      return assemblyProposeRepeal(G, playerID, move.cardId);
    case "assemblyPass":
      return assemblyPass(G, playerID);
    case "assemblyBribe":
      return assemblyBribe(G, playerID, move.payment);
    case "assemblyVote":
      return assemblyVote(G, playerID, move.yea);
    case "assemblyClose":
      return closeAssembly(G);
    case "assemblyReady":
      return assemblyReady(G, playerID);
    case "tradeOffer":
      return tradeOffer(G, playerID, move.to, move.terms, move.places);
    case "tradeAnswer":
      return tradeAnswer(G, playerID, move.offerId, move.answer);
    case "tradeSettle":
      return tradeSettle(G, playerID, move.offerId, move.partner, move.places);
    case "tradeWithdraw":
      return tradeWithdraw(G, playerID, move.offerId);
    case "dealEnd":
      return dealEnd(G, playerID, move.dealId);
    case "dealShortfall":
      return dealShortfall(G, playerID, move.dealId, move.keep);
    case "endTurn":
      return endTurn(G);
  }
}

export type TransitionEvent = { type: "log"; entry: LogEntry };

export type TransitionResult =
  { ok: true; state: HegemonyState; events: TransitionEvent[] } | { ok: false; reasons: string[] };

class RejectedCommand {
  constructor(readonly reasons: string[]) {}
}

/**
 * The single atomic command boundary. It executes against an Immer draft and
 * publishes a new state only when the command succeeds. Rejections abort the
 * draft, guaranteeing that even a mutator which changed data before returning an
 * error cannot leak a partial update.
 */
export function transition(
  definition: GameDefinition,
  state: HegemonyState,
  actor: PlayerId,
  command: GameCommand,
): TransitionResult {
  assertStateDefinition(state);
  if (definition.identity.id !== state.definitionId) {
    throw new Error(
      `game definition mismatch: state requires ${state.definitionId}, received ${definition.identity.id}`,
    );
  }

  try {
    const next = produce(state, (draft) => {
      const result = applyCommandMutable(draft, actor, command);
      if (!result.ok) {
        throw new RejectedCommand(result.reasons);
      }
    });

    if (next.definitionId !== state.definitionId) {
      throw new Error("game definition identity changed during transition");
    }
    if (
      next.engineVersion !== state.engineVersion ||
      next.stateSchemaVersion !== state.stateSchemaVersion ||
      next.commandSchemaVersion !== state.commandSchemaVersion
    ) {
      throw new Error("game compatibility version changed during transition");
    }
    assertGameInvariants(next);

    return {
      ok: true,
      state: next,
      events: next.log.slice(state.log.length).map((entry) => ({ type: "log" as const, entry })),
    };
  } catch (error) {
    if (error instanceof RejectedCommand) {
      return { ok: false, reasons: error.reasons };
    }
    throw error;
  }
}

/** A tried command's result: the state it leaves, or why the rules refuse it. */
export type EvalResult = { ok: true; state: HegemonyState } | { ok: false; reasons: string[] };

/**
 * A command tried for evaluation: what {@link transition} would publish, for a bot's
 * search to score and throw away. It runs the same rule code on a private copy
 * ({@link copyForEval}) in place of an Immer draft, and skips what only a published
 * state needs: the post-transition invariant check, freezing and the log events. The
 * result is plain and unfrozen. Real moves (the runner, the browser, replay) go through
 * {@link transition}.
 */
export function transitionForEval(
  state: HegemonyState,
  actor: PlayerId,
  command: GameCommand,
): EvalResult {
  const next = copyForEval(state);
  const result = applyCommandMutable(next, actor, command);
  return result.ok ? { ok: true, state: next } : { ok: false, reasons: result.reasons };
}

/**
 * The Assembly's moves for whoever the house is waiting on. Every branch is
 * guaranteed to return at least one move for the acting seat — pass in the proposal
 * round, a vote in the ballot, close at the end — so a headless driver can always
 * make progress and the agora can never deadlock a game.
 */
function enumerateAssemblyMoves(G: HegemonyState, playerID: PlayerId): DerivedCommand[] {
  const session = G.assembly;

  if (!session) {
    return [];
  }

  const moves: DerivedCommand[] = [];

  if (session.phase === "closing") {
    // Closing is single-actor: only the seat play returns to may dismiss the recap.
    return session.activePlayer === playerID ? [{ type: "assemblyClose" }] : [];
  }

  if (session.phase === "voting") {
    // Voting is sequential — only the seat whose turn it is to cast has moves.
    if (session.voteOrder[session.voteIndex] !== playerID) {
      return [];
    }

    for (const payment of VOTE_PAYMENTS) {
      const status = getAssemblyBuyVoteStatus(G, playerID, payment);
      if (status.can) moves.push({ type: "assemblyBribe", payment, cost: status.cost });
    }

    moves.push({ type: "assemblyVote", yea: true });
    moves.push({ type: "assemblyVote", yea: false });

    return moves;
  }

  // Proposal is ASYNC: any seat not yet Ready has moves. (A headless driver only ever
  // calls this for `currentPlayer`, which syncAssemblyActor parks on the first seat not
  // Ready, so the sim still steps one seat at a time.) A sealed seat trades or presses
  // Ready; offers are composed, never listed.
  if (session.proposalDone[playerID]) {
    return [
      ...enumerateTradeCommands(G, playerID),
      ...(getAssemblyReadyStatus(G, playerID).can ? [{ type: "assemblyReady" as const }] : []),
    ];
  }

  const held = session.held[playerID];
  // The drawn card, or else a kept Law, which the seat proposes with no draw.
  const card = held?.card ?? keptLaw(G, playerID);

  if (card?.kind === "directive") {
    for (const target of PLAYER_IDS.filter((rival) => rival !== playerID)) {
      moves.push({ type: "assemblyPropose", target });
    }
  } else if (card && !proposalReason(G, playerID, card)) {
    moves.push({ type: "assemblyPropose" });
  }

  if (held) {
    moves.push({ type: "assemblyDiscardHeld" });
  } else {
    for (const politician of POLITICIANS) {
      const status = getAssemblyDrawStatus(G, playerID, politician.id);
      if (status.can)
        moves.push({ type: "assemblyDraw", politician: politician.id, cost: status.cost });
    }
  }
  for (const cardId of repealableLawIds(G)) {
    const status = getAssemblyRepealStatus(G, playerID, cardId);
    if (status.can) moves.push({ type: "assemblyProposeRepeal", cardId, cost: status.cost });
  }

  moves.push(...enumerateTradeCommands(G, playerID));
  moves.push({ type: "assemblyPass" });
  return moves;
}

/**
 * The trade accepts, declines, counters taken and withdrawals open to a seat, with every
 * pair of its own settlements the traded pops could leave and reach. Offers and counters
 * carry terms the seat composes, so they are never listed.
 */
function enumerateTradeCommands(G: HegemonyState, playerID: PlayerId): DerivedCommand[] {
  const moves: DerivedCommand[] = [];
  // A pick of held cards is composed, never listed, like an offer: an accept or a taken
  // counter that hands over cards is not enumerated.
  for (const offer of G.offers) {
    if (offer.to.includes(playerID) && !offer.answers[playerID]) {
      const choices =
        offer.terms.get.cards > 0
          ? []
          : tradePlaceChoices(G, playerID, offer.terms.get, offer.terms.give);
      for (const places of choices) {
        const answer: TradeAnswer = { kind: "accept", places };
        if (getTradeAnswerStatus(G, playerID, offer.id, answer).can) {
          moves.push({ type: "tradeAnswer", offerId: offer.id, answer });
        }
      }
      moves.push({ type: "tradeAnswer", offerId: offer.id, answer: { kind: "decline" } });
    }
    if (offer.from !== playerID) continue;
    for (const partner of offer.to) {
      const counter = counterOf(offer, partner);
      if (!counter || counter.terms.give.cards > 0) continue;
      for (const places of tradePlaceChoices(G, playerID, counter.terms.give, counter.terms.get)) {
        if (getTradeSettleStatus(G, playerID, offer.id, partner, places).can) {
          moves.push({ type: "tradeSettle", offerId: offer.id, partner, places });
        }
      }
    }
    if (getTradeWithdrawStatus(G, playerID, offer.id).can) {
      moves.push({ type: "tradeWithdraw", offerId: offer.id });
    }
  }
  for (const deal of dealsAwaitingAnswer(G, playerID)) {
    moves.push({ type: "dealShortfall", dealId: deal.id, keep: true });
    moves.push({ type: "dealShortfall", dealId: deal.id, keep: false });
  }
  for (const deal of dealsOf(G, playerID)) {
    if (getDealEndStatus(G, playerID, deal.id).can)
      moves.push({ type: "dealEnd", dealId: deal.id });
  }
  return moves;
}

export function describeCommand(
  move: GameCommand,
  content = getAuthoredGameContent(),
  cost: Partial<Resources> = {},
): string {
  switch (move.type) {
    case "placeCapital":
      return `place capital on ${move.tileId} (${formatPops(move.pops)})`;
    case "placeCity":
      return `place second city on ${move.tileId} (${formatPops(move.pops)})`;
    case "placeColony":
      return `place colony on ${move.tileId} (${formatPops(move.pops)})`;
    case "foundColony":
      return `found colony on ${move.tileId}, sending 1 ${formatPopName(move.pop, 1)} from ${move.sourceTileId}${formatCost(cost)}`;
    case "upgradeColonyToCity":
      return `upgrade colony to city on ${move.tileId}${formatCost(cost)}`;
    case "buildBuilding":
      return `build ${move.buildingId} on ${move.tileId}${move.claimVertexId ? ` claiming the luxury at ${move.claimVertexId}` : ""}${formatCost(cost)}`;
    case "growPop":
      return `grow 1 ${formatPopName(move.pop, 1)} on ${move.tileId}${formatCost(cost)}`;
    case "movePops":
      return `move ${formatPops(move.pops)} from ${move.sourceTileId} to ${move.targetTileId}${formatCost(cost)}`;
    case "resolveEvent":
      return move.decline
        ? "decline the pending event, to the bottom of the deck"
        : `resolve pending event${move.targetTileId ? ` targeting ${move.targetTileId}` : ""}`;
    case "resolveHunger":
      return `send away ${move.leave.map((l) => `1 ${formatPopName(l.pop, 1)} from ${l.tileId}`).join(", ")}`;
    case "bankSell":
      return `sell ${Object.values(cost)[0] ?? 1} ${move.material} to the bank for 1 gold`;
    case "bankBuy":
      return `buy 1 ${move.material} from the bank${formatCost(cost)}`;
    case "pickIdea":
    case "buyIdea":
      return `${move.type === "pickIdea" ? "choose" : "buy"} ${content.nationalIdeas.find((i) => i.id === move.ideaId)?.name ?? move.ideaId}${formatCost(cost)}`;
    case "dole":
      return `take the Dole${formatCost(cost)}`;
    case "civicCalm":
      return `${move.payment === "influence" ? "stabilize province" : "bread & circuses"}${formatCost(cost)}`;
    case "promotePop":
      return `promote a ${formatPopName(move.from, 1)} on ${move.tileId}${formatCost(cost)}`;
    case "demotePop":
      return `demote a ${formatPopName(move.from, 1)} on ${move.tileId}${formatCost(cost)}`;
    case "buyDevCard":
      return `buy a development card${formatCost(cost)}`;
    case "playDevCard":
      return `play ${move.card}${move.target ? ` on seat ${move.target}` : ""}${move.resource ? ` for ${move.resource}` : ""}${move.tileId ? ` in ${move.tileId}` : ""}`;
    case "buyRiotInsurance":
      return `declare riot insurance: ${move.optionId}${move.demoteTarget ? ` (demoting a ${formatPopName(move.demoteTarget.from, 1)} on ${move.demoteTarget.tileId})` : ""}`;
    case "resolveRiot":
      return "face the riot table";
    case "resolveRiotPop":
      return move.pay === "card"
        ? "discard a held card, drawn at random, in place of a pop"
        : "lose the pop";
    case "assemblyDraw":
      return `sound out ${move.politician}${formatCost(cost)}`;
    case "assemblyDiscardHeld":
      return "set the drawn resolution aside";
    case "assemblyPropose":
      return `propose the drawn or kept resolution${move.target ? ` against ${move.target}` : ""}`;
    case "assemblyProposeRepeal":
      return `move to repeal ${getResolutionCard(content, move.cardId)?.name ?? move.cardId}${formatCost(cost)}`;
    case "assemblyPass":
      return "hold your peace";
    case "assemblyBribe":
      return `buy a vote with ${move.payment}${formatCost(cost)}`;
    case "assemblyVote":
      return `vote ${move.yea ? "yea" : "nay"}`;
    case "assemblyClose":
      return "rise from the Assembly";
    case "assemblyReady":
      return "ready for the ballots";
    case "tradeOffer":
      return `offer ${move.to.length === 0 ? "the table" : `seats ${move.to.join(", ")}`} ${describeTermsPlain(move.terms.give)} for ${describeTermsPlain(move.terms.get)}`;
    case "tradeAnswer":
      return move.answer.kind === "counter"
        ? `counter ${move.offerId}: ${describeTermsPlain(move.answer.terms.get)} for ${describeTermsPlain(move.answer.terms.give)}`
        : `${move.answer.kind} ${move.offerId}`;
    case "tradeSettle":
      return `settle ${move.offerId} with seat ${move.partner}`;
    case "tradeWithdraw":
      return `withdraw ${move.offerId}`;
    case "dealEnd":
      return `end ${move.dealId}`;
    case "dealShortfall":
      return `${move.keep ? "keep" : "cancel"} ${move.dealId} after a short payment`;
    case "endTurn":
      return "end turn";
  }
}

/** A bundle in a line, goods by asset id: the CLI has no state to name them. */
function describeTermsPlain(bundle: TradeBundle): string {
  const lines = [
    ...Object.entries(bundle.resources)
      .filter(([, amount]) => (amount ?? 0) > 0)
      .map(([resource, amount]) => `${amount} ${resource}`),
    ...bundle.goods,
    ...(totalPops(bundle.pops) > 0 ? [formatPops(bundle.pops)] : []),
  ];
  return lines.length === 0 ? "nothing" : lines.join(", ");
}

function formatCost(cost: Partial<Resources>): string {
  const parts = Object.entries(cost)
    .filter(([, amount]) => (amount ?? 0) !== 0)
    .map(([resource, amount]) => `${resource} ${amount}`);

  return parts.length > 0 ? ` — costs ${parts.join(", ")}` : "";
}

/** The riot's forced menu: each unbought, affordable insurance (the concession once
 *  per settlement with a citizen to demote), and always the roll itself. Once rolled,
 *  each pop it takes: lose the pop, or a held card in its place. */
function enumerateRiotMoves(G: HegemonyState, playerID: PlayerId): DerivedCommand[] {
  if (G.pendingRiot?.losses) {
    return (["pop", "card"] as const)
      .filter((pay) => getResolveRiotPopStatus(G, playerID, pay).can)
      .map((pay) => ({ type: "resolveRiotPop", pay }));
  }

  const moves: DerivedCommand[] = [];

  for (const option of getRiotTable(G.definition.content).insurance ?? []) {
    if (!getBuyRiotInsuranceStatus(G, playerID, option.id).can) {
      continue;
    }

    if (!option.demotesPop) {
      moves.push({ type: "buyRiotInsurance", optionId: option.id });
      continue;
    }

    for (const tileId of G.players[playerID].settlements) {
      if (getDemotePopStatus(G, playerID, tileId, CONCESSION_FROM).can) {
        moves.push({
          type: "buyRiotInsurance",
          optionId: option.id,
          demoteTarget: { tileId, from: CONCESSION_FROM },
        });
      }
    }
  }

  moves.push({ type: "resolveRiot" });
  return moves;
}

function enumerateEventResolutions(G: HegemonyState, playerID: PlayerId): DerivedCommand[] {
  const pending = G.pendingPlayerEvent;
  if (!pending) {
    return [];
  }

  const popEffect = getAddPopsEffect(pending.card.effects);
  if (!popEffect) return [{ type: "resolveEvent" }];
  // The decline comes last, so a forced resolution still places the pop.
  return [
    ...getEventPopTargetTileIds(G, playerID, popEffect).map((targetTileId) => ({
      type: "resolveEvent" as const,
      targetTileId,
    })),
    ...(canDeclinePlayerEvent(G, playerID)
      ? [{ type: "resolveEvent" as const, decline: true }]
      : []),
  ];
}

function enumerateCapitalPlacements(G: HegemonyState, playerID: PlayerId): DerivedCommand[] {
  if (G.players[playerID].settlements.length > 0) {
    return [];
  }

  const compositions = setupPopCompositions(G, "capital");
  const moves: DerivedCommand[] = [];

  for (const tile of G.board.tiles) {
    if (tile.terrain === "oracle" || tile.settlements.length > 0 || isAdjacentToCity(G, tile)) {
      continue;
    }

    for (const pops of compositions) {
      moves.push({ type: "placeCapital", tileId: tile.id, pops });
    }
  }

  return moves;
}

function enumerateCityPlacements(G: HegemonyState, playerID: PlayerId): DerivedCommand[] {
  if (G.ruleset.setup[G.players[playerID].settlements.length] !== "city") {
    return [];
  }

  const compositions = setupPopCompositions(G, "city");
  const moves: DerivedCommand[] = [];

  for (const tile of G.board.tiles) {
    if (tile.terrain === "oracle" || tile.settlements.length > 0 || isAdjacentToCity(G, tile)) {
      continue;
    }

    for (const pops of compositions) {
      moves.push({ type: "placeCity", tileId: tile.id, pops });
    }
  }

  return moves;
}

function enumerateColonyPlacements(G: HegemonyState, playerID: PlayerId): DerivedCommand[] {
  const placed = G.players[playerID].settlements.length;
  const owesColony =
    placed >= setupCapitalCount(G.ruleset) &&
    placed < G.ruleset.setup.length &&
    G.ruleset.setup[placed] === "colony";

  if (!owesColony) {
    return [];
  }

  const compositions = setupPopCompositions(G, "colony");
  const moves: DerivedCommand[] = [];

  for (const tile of G.board.tiles) {
    if (!canPlaceColonyOnTile(G, playerID, tile, "setup").can) {
      continue;
    }

    for (const pops of compositions) {
      moves.push({ type: "placeColony", tileId: tile.id, pops });
    }
  }

  return moves;
}

function enumerateGameplayMoves(G: HegemonyState, playerID: PlayerId): DerivedCommand[] {
  const ownedTileIds = G.players[playerID].settlements;
  const moves: DerivedCommand[] = [];

  // What does not turn on the tile is read once for the pass: the price and standing
  // reasons, and the seat's own tiles. A standing reason closes every tile.
  const founding = foundColonyStanding(G, playerID);
  const open = founding.before.length + founding.after.length === 0;
  const settled = settledTiles(G, playerID);
  for (const tile of open ? G.board.tiles : []) {
    const status = getFoundColonyStatus(G, playerID, tile.id, founding, settled);

    if (!status.can) {
      continue;
    }

    for (const sourceTileId of ownedTileIds) {
      const source = getOwnedSettlement(G, sourceTileId, playerID);

      for (const pop of POP_TYPES) {
        if ((source?.pops[pop] ?? 0) > 0) {
          moves.push({
            type: "foundColony",
            tileId: tile.id,
            sourceTileId,
            pop,
            cost: status.cost ?? {},
          });
        }
      }
    }
  }

  for (const tileId of ownedTileIds) {
    const status = getUpgradeColonyToCityStatus(G, playerID, tileId);

    if (status.can) {
      moves.push({ type: "upgradeColonyToCity", tileId, cost: status.cost ?? {} });
    }
  }

  for (const tileId of ownedTileIds) {
    for (const { building, status } of getBuildBuildingOptions(G, playerID, tileId)) {
      if (!status.can) {
        continue;
      }

      // A Port is enumerated once per claimable good, claim explicit, so a bot's
      // choice between two reachable luxuries is a command, not a coin flip. With none
      // to claim, the Port rule lets it stand beside a claimed good, claiming nothing.
      const claimable = building.claimsLuxury ? claimableLuxuriesAt(G, tileId) : [];
      for (const asset of claimable) {
        moves.push({
          type: "buildBuilding",
          tileId,
          buildingId: building.id,
          claimVertexId: asset.vertexId,
          cost: status.cost ?? {},
        });
      }
      if (claimable.length > 0) continue;

      moves.push({
        type: "buildBuilding",
        tileId,
        buildingId: building.id,
        cost: status.cost ?? {},
      });
    }
  }

  for (const tileId of ownedTileIds) {
    for (const pop of GROWABLE_POPS) {
      const status = getGrowPopStatus(G, playerID, tileId, pop);

      if (status.can) {
        moves.push({ type: "growPop", tileId, pop, cost: status.cost ?? {} });
      }
    }
  }

  for (const sourceTileId of ownedTileIds) {
    const source = getOwnedSettlement(G, sourceTileId, playerID);
    if (!source) {
      continue;
    }

    for (const targetTileId of ownedTileIds) {
      if (sourceTileId === targetTileId) {
        continue;
      }

      const targetTile = getTile(G, targetTileId);
      const target = getOwnedSettlement(G, targetTileId, playerID);
      // Slots a slave could take up at the target: open, on working land, and unworked.
      const openSlots =
        targetTile && target && settlementSlaveResource(targetTile, G)
          ? settlementOpenSlots(targetTile, target, G) -
            settlementWorkingSlaves(targetTile, target, G)
          : 0;

      for (const pops of movePopsBundles(source.pops, openSlots)) {
        const status = getMovePopsStatus(G, playerID, sourceTileId, targetTileId, pops);

        if (status.can) {
          moves.push({
            type: "movePops",
            sourceTileId,
            targetTileId,
            pops,
            cost: status.cost ?? {},
          });
        }
      }
    }
  }

  // Bank trades are enumerated one unit at a time — a driver repeats the move to
  // trade in bulk (there is no per-turn cap).
  for (const material of TRADABLE_MATERIALS) {
    const sell = getBankSellStatus(G, playerID, material);
    if (sell.can) {
      moves.push({ type: "bankSell", material, cost: sell.cost ?? {} });
    }

    const buy = getBankBuyStatus(G, playerID, material);
    if (buy.can) {
      moves.push({ type: "bankBuy", material, cost: buy.cost ?? {} });
    }
  }

  const doleStatus = getDoleStatus(G, playerID);
  if (doleStatus.can) {
    moves.push({ type: "dole", cost: doleStatus.cost ?? {} });
  }

  for (const payment of CIVIC_CALM_PAYMENTS) {
    const status = getCivicCalmStatus(G, playerID, payment);
    if (status.can) {
      moves.push({ type: "civicCalm", payment, cost: status.cost ?? {} });
    }
  }

  for (const tileId of ownedTileIds) {
    for (const from of PROMOTE_FROM) {
      const status = getPromotePopStatus(G, playerID, tileId, from);
      if (status.can) {
        moves.push({ type: "promotePop", tileId, from, cost: status.cost ?? {} });
      }
    }

    for (const from of DEMOTE_FROM) {
      const status = getDemotePopStatus(G, playerID, tileId, from);
      if (status.can) {
        moves.push({ type: "demotePop", tileId, from, cost: status.cost ?? {} });
      }
    }
  }

  const buyStatus = getBuyDevCardStatus(G, playerID);
  if (buyStatus.can) moves.push({ type: "buyDevCard", cost: buyStatus.cost ?? {} });
  for (const play of devCardPlays(G, playerID)) moves.push({ type: "playDevCard", ...play });

  moves.push(...enumerateIdeaCommands(G, playerID, "buyIdea"));
  moves.push(...enumerateTradeCommands(G, playerID));
  if (!dealEndTurnReason(G)) moves.push({ type: "endTurn" });
  return moves;
}

/**
 * The bounded set of movePops selections offered from a source settlement: a single pop
 * of each present type (fine control), the whole stack of each type (relocate one class),
 * the entire population (seed a colony / abandon), and as many slaves as the target has
 * slots open for them (two of four slaves to a site with two free slots). Deduplicated,
 * so a source holding a single pop yields exactly one move. getMovePopsStatus still gates
 * each selection on target capacity, so overflowing bundles are dropped by the caller.
 */
function movePopsBundles(sourcePops: Pops, targetOpenSlots: number): Pops[] {
  const bundles: Pops[] = [];
  const seen = new Set<string>();

  const add = (pops: Pops) => {
    if (totalPops(pops) === 0) {
      return;
    }
    const key = `${pops.citizens},${pops.freemen},${pops.slaves}`;
    if (!seen.has(key)) {
      seen.add(key);
      bundles.push(pops);
    }
  };

  // A single pop of each present type — the old single-pop behaviour, kept for fine control.
  for (const pop of POP_TYPES) {
    if (sourcePops[pop] > 0) add({ ...EMPTY_POPS, [pop]: 1 });
  }
  // The whole stack of each type — relocate a class in one action.
  for (const pop of POP_TYPES) {
    if (sourcePops[pop] > 0) add({ ...EMPTY_POPS, [pop]: sourcePops[pop] });
  }
  // The entire settlement — seed a colony or abandon in one action.
  add({ ...sourcePops });
  // The slaves the target can put to work: any more would sit idle there.
  add({ ...EMPTY_POPS, slaves: Math.min(sourcePops.slaves, Math.max(0, targetOpenSlots)) });

  return bundles;
}

/** The pop splits one setup placement allows: the ruleset's count for the kind, with
 *  exactly its citizens. */
function setupPopCompositions(G: HegemonyState, kind: "capital" | "city" | "colony"): Pops[] {
  return popCompositions(G.ruleset.placementPopCounts[kind]).filter(
    (pops) => pops.citizens === G.ruleset.placementCitizens[kind],
  );
}

/**
 * Every way to split `total` pops across the three pop types, in deterministic
 * order (citizens descending, then freemen descending). total=3 → 10 splits,
 * total=1 → 3.
 */
export function popCompositions(total: number): Pops[] {
  const compositions: Pops[] = [];

  for (let citizens = total; citizens >= 0; citizens -= 1) {
    for (let freemen = total - citizens; freemen >= 0; freemen -= 1) {
      compositions.push({ citizens, freemen, slaves: total - citizens - freemen });
    }
  }

  return compositions;
}

function enumerateIdeaCommands(
  G: HegemonyState,
  playerID: PlayerId,
  type: "pickIdea" | "buyIdea",
): DerivedCommand[] {
  if (!getTakeIdeaStatus(G, playerID).can) return [];
  return getNationalIdeas(G).flatMap((idea) => {
    const targets = ideaTakesPop(idea) ? ideaPopTargets(G, playerID) : [undefined];
    return targets.flatMap((target) => {
      const status = getTakeIdeaStatus(G, playerID, idea.id, target);
      return status.can
        ? [{ type, ideaId: idea.id, ...(target ? { target } : {}), cost: status.cost }]
        : [];
    });
  });
}
