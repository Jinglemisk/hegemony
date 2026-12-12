import { votePurchaseLimit } from "../ideaRules";
import { applyUnrestTokenChange, describeUnrestTokenChange } from "../happiness";
import { PLAYER_IDS } from "../data";
import { lastYear } from "../year";
import type { HegemonyState, PlayerId } from "../types";
import { addLog, getOwnedSettlement, getPlayerName, getTile, realmPops } from "../core/query";
import { MOVE_OK, invalid } from "../core/results";
import type { MoveResult } from "../core/results";
import { shuffleWithSeed } from "../core/rng";
import { totalPops } from "../core/pops";
import { closeOffers } from "../trade";
import { POLITICIANS } from "./deck";
import { isPriceLaw, settlementVoteDelta } from "./laws";
import { getResolutionCard, getResolutionCards } from "../content";
import { getAuthoredGameContent } from "../content";
import type { GameContent } from "../content";
import type {
  AssemblyResult,
  AssemblySession,
  BallotItem,
  BallotOutcome,
  DirectiveCard,
  DirectiveEffect,
  PoliticianId,
  ResolutionCard,
} from "./types";

/**
 * The Assembly's flow (design §1.1–§1.5): cadence, the proposal round, the ballot,
 * and what a passed resolution does to the board.
 *
 * The whole session lives on `G.assembly`. While it is non-null the turn machine is
 * SUSPENDED — `endTurn` hands control here instead of opening the next turn, and
 * `closeAssembly` hands it back. The Assembly cannot be opened, skipped or dismissed
 * by a click, because no click is what put it on screen.
 */

// ── Cadence ───────────────────────────────────────────────────────────────────────

/** Every `everyYears` years, as the year opens, from the ruleset's first assembly year.
 *  `firstYear: 0` disables the whole subsystem, which is how the sim and the older
 *  test fixtures keep running an assembly-free game. */
export function shouldOpenAssembly(G: HegemonyState): boolean {
  const rules = G.ruleset.assembly;

  return (
    rules.firstYear > 0 &&
    G.phase === "gameplay" &&
    G.year >= rules.firstYear &&
    (G.year - rules.firstYear) % Math.max(1, rules.everyYears) === 0 &&
    !G.assembly
  );
}

/** The next sitting after this year; null when the Assembly is disabled. */
export function nextAssemblyYear(G: HegemonyState): number | null {
  const { firstYear, everyYears } = G.ruleset.assembly;
  if (firstYear === 0) return null;
  if (G.year < firstYear) return firstYear;
  const cadence = Math.max(1, everyYears);
  const next = firstYear + (Math.floor((G.year - firstYear) / cadence) + 1) * cadence;
  return next <= lastYear(G) ? next : null;
}

/** How many times the Assembly sits in a whole game: every sitting year the game
 *  reaches. */
export function assemblySittings(G: HegemonyState): number {
  const { firstYear, everyYears } = G.ruleset.assembly;
  const years = lastYear(G);
  if (firstYear === 0 || firstYear > years) return 0;
  return Math.floor((years - firstYear) / Math.max(1, everyYears)) + 1;
}

/** Turn order for this year — the opener leads, and everyone plays once. */
function turnOrder(G: HegemonyState): PlayerId[] {
  const start = PLAYER_IDS.indexOf(G.yearOpener);
  return PLAYER_IDS.map((_, index) => PLAYER_IDS[(start + index) % PLAYER_IDS.length]);
}

/** The seat the preparation waits on, in turn order: the first still to seal, then
 *  the first not yet Ready; null when all are Ready. */
function preparationActor(G: HegemonyState): PlayerId | null {
  const session = G.assembly!;
  const order = turnOrder(G);
  return (
    order.find((seat) => !session.proposalDone[seat]) ??
    order.find((seat) => !session.ready[seat]) ??
    null
  );
}

/**
 * Keep `G.currentPlayer` pointed at whoever the Assembly is waiting on.
 *
 * In PROPOSAL that is the first seat still to seal, then the first not yet Ready, so
 * each seat seals in turn behind its own notice and the Ready presses follow.
 *
 * In VOTING and CLOSING there is one such seat, and moving `currentPlayer` onto it
 * means every existing turn gate — the enumerator, the dispatcher, the UI's
 * `isActive`, the scoreboard highlight — works unchanged.
 *
 * PROPOSAL is asynchronous (owner ruling, 2026-07-20), so there is no single actor:
 * every undecided seat may act at once. We still park `currentPlayer` on the first
 * undecided seat so a headless driver has someone to play, but the UI does NOT gate on
 * it — it gates on {@link AssemblySession.proposalDone} for the viewer — and the
 * controller stops yanking the viewer to `currentPlayer` while the proposal round is
 * open, so the hotseat player can switch seats freely.
 */
function syncAssemblyActor(G: HegemonyState) {
  const session = G.assembly;

  if (!session) {
    return;
  }

  session.activePlayer =
    session.phase === "proposal"
      ? (preparationActor(G) ?? session.resumePlayer)
      : session.phase === "voting"
        ? session.voteOrder[session.voteIndex]
        : session.resumePlayer;

  G.currentPlayer = session.activePlayer;
}

/**
 * Convene for secret player proposals only. With no proposals, the sitting closes.
 */
export function openAssembly(G: HegemonyState, resumePlayer: PlayerId) {
  const order = turnOrder(G);
  const perSeat = <T>(value: T) =>
    PLAYER_IDS.reduce((all, id) => ({ ...all, [id]: value }), {} as Record<PlayerId, T>);

  G.assembly = {
    year: G.year,
    phase: "proposal",
    activePlayer: order[0],
    held: perSeat(null),
    draws: perSeat(0),
    proposals: perSeat<BallotItem | null>(null),
    proposalDone: perSeat(false),
    ready: perSeat(false),
    setAside: perSeat<string | null>(null),
    ballot: [],
    ballotIndex: 0,
    votes: [],
    voteOrder: order,
    voteIndex: 0,
    bribesUsed: perSeat(0),
    results: [],
    // Isonomia names one rival at the previous Assembly and fixes only that seat's
    // base vote at one for this sitting.
    isonomiaTarget: G.pendingIsonomiaTarget,
    resumePlayer,
  };

  G.pendingIsonomiaTarget = null;
  G.assembliesHeld += 1;

  addLog(G, `The Assembly convenes for Year ${G.year}.`);

  if (G.assembly.isonomiaTarget) {
    addLog(
      G,
      `Isonomia binds ${getPlayerName(G, G.assembly.isonomiaTarget)} to one base vote at this Assembly.`,
      G.assembly.isonomiaTarget,
    );
  }

  syncAssemblyActor(G);
}

/**
 * Take the top card of a politician's deck, reshuffling their discards back in when it
 * runs dry. Cards leave a deck permanently only by being ENACTED — a discarded fish and
 * a voted-down proposal both return to the pile, or four seats fishing across a
 * seven-year game would strip the agora bare.
 */
function drawFromPoliticianDeck(G: HegemonyState, politician: PoliticianId): ResolutionCard | null {
  if (G.politicianDecks[politician].length === 0 && G.politicianDiscards[politician].length > 0) {
    const reshuffled = shuffleWithSeed(
      G.politicianDiscards[politician],
      G.rng.politicians[politician],
    );
    G.politicianDecks[politician] = reshuffled.cards;
    G.rng.politicians[politician] = reshuffled.state;
    G.politicianDiscards[politician] = [];
  }

  const cardId = G.politicianDecks[politician].shift();
  return cardId ? getResolutionCard(G.definition.content, cardId) : null;
}

function discardCard(G: HegemonyState, card: ResolutionCard) {
  G.politicianDiscards[card.politician].push(card.id);
}

/** A draw is secret until the ballot is read, a discarded one included: it waits face
 *  down with its seat, and `beginVoting` lays it on the discard pile. */
function setAsideHeld(G: HegemonyState, playerID: PlayerId) {
  const session = G.assembly!;
  const held = session.held[playerID];
  if (!held) return;
  session.setAside[playerID] = held.card.id;
  session.held[playerID] = null;
}

// ── Proposal phase (async) ──────────────────────────────────────────────────────────
//
// Every seat acts independently and in secret. A seat may act as long as the phase is
// proposal and it has not yet finalized (proposalDone). There is no turn order here —
// the fairness the reverse-turn-order design guarded is now moot, because every seat
// draws simultaneously and nobody sees anyone else's card until the vote.

/** True when this seat may still draw/propose/pass this proposal round. */
function canAct(G: HegemonyState, playerID: PlayerId): boolean {
  const session = G.assembly;
  return Boolean(session && session.phase === "proposal" && !session.proposalDone[playerID]);
}

/** The once-per-sitting draw price. */
export function nextDrawCost(G: HegemonyState): number {
  const session = G.assembly;

  if (!session) {
    return 0;
  }

  return G.ruleset.assembly.drawCost;
}

/**
 * Fish: pay influence, take one random card from a politician you CHOOSE, and look at
 * it in secret. Picking the politician but not the card preserves deck identity and
 * lets the seat pursue a particular author prize without cherry-picking an effect.
 */
export function getAssemblyDrawStatus(
  G: HegemonyState,
  playerID: PlayerId,
  politician: PoliticianId,
) {
  const price = nextDrawCost(G);
  const session = G.assembly;
  const reason = !canAct(G, playerID)
    ? "You have already spoken this sitting."
    : session!.held[playerID]
      ? "Resolve the held card first."
      : session!.draws[playerID] > 0
        ? "One draw per seat per sitting."
        : G.players[playerID].resources.influence < price
          ? `Requires ${price} influence.`
          : !G.politicianDecks[politician]?.length && !G.politicianDiscards[politician]?.length
            ? "That politician has no cards left to draw."
            : null;
  return { can: reason === null, reason, price, cost: { influence: price } };
}

export function assemblyDraw(
  G: HegemonyState,
  playerID: PlayerId,
  politician: PoliticianId,
): MoveResult {
  const session = G.assembly;

  const status = getAssemblyDrawStatus(G, playerID, politician);
  if (!status.can) return invalid(status.reason!);
  const cost = status.price;

  const card = drawFromPoliticianDeck(G, politician);

  if (!card) {
    return invalid("That politician has no cards left to draw.");
  }

  G.players[playerID].resources.influence -= cost;
  session!.draws[playerID] += 1;
  session!.held[playerID] = { card };
  addLog(
    G,
    `${getPlayerName(G, playerID)} paid ${cost} influence to sound out ${politicianName(politician)}.`,
    playerID,
  );
  // After the draw, so the kept card cannot be shuffled back into it.
  dropKeptLaw(G, playerID);
  return MOVE_OK;
}

/** The Law a seat kept from an earlier sitting, which it may propose with no draw. */
export function keptLaw(G: HegemonyState, playerID: PlayerId): ResolutionCard | null {
  const cardId = G.keptLaws[playerID];
  return cardId ? getResolutionCard(G.definition.content, cardId) : null;
}

/** A seat that draws, repeals or passes instead of proposing its kept Law lets it go:
 *  the card goes to its politician's discards, in the open, as it was read out. */
function dropKeptLaw(G: HegemonyState, playerID: PlayerId) {
  const card = keptLaw(G, playerID);
  if (!card) return;
  G.keptLaws[playerID] = null;
  discardCard(G, card);
  addLog(
    G,
    `${getPlayerName(G, playerID)} lets the kept ${card.name} go to the discards.`,
    playerID,
  );
}

/** Discard the draw. Its price is sunk; there is no second draw. */
export function assemblyDiscardHeld(G: HegemonyState, playerID: PlayerId): MoveResult {
  const session = G.assembly;

  if (!canAct(G, playerID) || !session!.held[playerID]) {
    return invalid();
  }

  setAsideHeld(G, playerID);
  addLog(G, `${getPlayerName(G, playerID)} set the drawn resolution aside.`, playerID);
  return MOVE_OK;
}

/** True when a new Law would automatically replace the oldest. */
export function isAtLawCap(G: HegemonyState): boolean {
  return G.activeLaws.length >= G.ruleset.assembly.lawCap;
}

/** Laws already standing — the set a proposal may not duplicate and a repeal must name. */
export function activeLawIds(G: HegemonyState): string[] {
  return G.activeLaws.map((law) => law.cardId);
}

/** A new Law survives this sitting and the sitting immediately after it. */
export function lawCanBeRemoved(G: HegemonyState, cardId: string): boolean {
  const law = G.activeLaws.find((active) => active.cardId === cardId);
  return Boolean(law && G.year > law.enactedYear + Math.max(1, G.ruleset.assembly.everyYears));
}
export function repealableLawIds(G: HegemonyState): string[] {
  return activeLawIds(G).filter((id) => lawCanBeRemoved(G, id));
}
/** Automatic casualties, recomputed when the vote resolves. At the cap the oldest
 * leaves; a new price Law also replaces the previous price Law. */
export function lawReplacementIds(G: HegemonyState, card: ResolutionCard): string[] {
  if (card.kind !== "law") return [];
  const ids: string[] = [];
  if (isAtLawCap(G)) {
    const oldest = [...G.activeLaws].sort((a, b) => a.order - b.order)[0];
    if (oldest) ids.push(oldest.cardId);
  }
  if (isPriceLaw(card)) {
    for (const law of G.activeLaws) {
      const standing = getResolutionCard(G.definition.content, law.cardId);
      if (standing && isPriceLaw(standing)) ids.push(law.cardId);
    }
  }
  return [...new Set(ids)];
}
/** Why a Law cannot take effect now: it already stands, or it is blocked, as it would
 *  replace a Law still in its minimum tenure. */
export function lawProposalReason(G: HegemonyState, card: ResolutionCard): string | null {
  if (card.kind !== "law") return null;
  if (activeLawIds(G).includes(card.id)) return "That Law already stands.";
  if (lawReplacementIds(G, card).some((id) => !lawCanBeRemoved(G, id)))
    return "A Law this would replace is still in its minimum tenure.";
  return null;
}
/** Why the seat cannot seal its card: a Directive not aimed at one rival, or a Law that
 *  cannot stand. With kept Laws a blocked Law may still be sealed: it is checked again at
 *  its turn on the ballot. */
export function proposalReason(
  G: HegemonyState,
  playerID: PlayerId,
  card: ResolutionCard,
  target?: PlayerId,
): string | null {
  if (card.kind === "directive" && (!target || target === playerID || !PLAYER_IDS.includes(target)))
    return "Choose one rival for this Directive.";
  if (G.ruleset.assembly.keptLaws && card.kind === "law" && !activeLawIds(G).includes(card.id))
    return null;
  return lawProposalReason(G, card);
}

export function assemblyPropose(
  G: HegemonyState,
  playerID: PlayerId,
  target?: PlayerId,
): MoveResult {
  const session = G.assembly;
  // The drawn card, or else the kept one, which costs no draw.
  const held = session?.held[playerID]?.card ?? null;
  const card = held ?? keptLaw(G, playerID);

  if (!canAct(G, playerID) || !card) {
    return invalid();
  }

  const reason = proposalReason(G, playerID, card, target);
  if (reason) return invalid(reason);

  session!.proposals[playerID] = {
    kind: "enact",
    card,
    proposer: playerID,
    target: card.kind === "directive" ? target : undefined,
    ...(held ? {} : { kept: true as const }),
  };
  if (held) session!.held[playerID] = null;
  else G.keptLaws[playerID] = null;
  addLog(
    G,
    `${getPlayerName(G, playerID)} seals a resolution to lay before the Assembly.`,
    playerID,
  );
  finalizeProposal(G, playerID);
  return MOVE_OK;
}

/**
 * Propose striking a standing Law. It is voted like any other item (§1.4) — removing a
 * law is as political as passing one, so whoever a Law is hurting has to marshal a
 * coalition rather than simply buy their way out. It consumes the seat's one proposal.
 */
export function getAssemblyRepealStatus(G: HegemonyState, playerID: PlayerId, cardId?: string) {
  const price = G.ruleset.assembly.repealCost;
  const reason = !canAct(G, playerID)
    ? "You have already spoken this sitting."
    : cardId
      ? !lawCanBeRemoved(G, cardId)
        ? "That Law is absent or still in its minimum tenure."
        : null
      : repealableLawIds(G).length === 0
        ? "No standing Law can be repealed."
        : null;
  const blocked =
    reason ??
    (G.players[playerID].resources.influence < price ? `Requires ${price} influence.` : null);
  return { can: blocked === null, reason: blocked, price, cost: { influence: price } };
}

export function assemblyProposeRepeal(
  G: HegemonyState,
  playerID: PlayerId,
  cardId: string,
): MoveResult {
  const session = G.assembly;

  const status = getAssemblyRepealStatus(G, playerID, cardId);
  if (!status.can) return invalid(status.reason!);
  const cost = status.price;

  G.players[playerID].resources.influence -= cost;
  setAsideHeld(G, playerID);
  dropKeptLaw(G, playerID);

  // The Law it names stays sealed until the ballot is read; the price is public.
  session!.proposals[playerID] = { kind: "repeal", cardId, proposer: playerID };
  addLog(
    G,
    `${getPlayerName(G, playerID)} pays ${cost} influence to seal a motion of repeal.`,
    playerID,
  );
  finalizeProposal(G, playerID);
  return MOVE_OK;
}

/** Say nothing this assembly. Always legal — a seat with no influence must still be
 *  able to reach the vote. */
export function assemblyPass(G: HegemonyState, playerID: PlayerId): MoveResult {
  const session = G.assembly;

  if (!canAct(G, playerID)) {
    return invalid();
  }

  setAsideHeld(G, playerID);
  dropKeptLaw(G, playerID);
  session!.proposals[playerID] = null;
  addLog(G, `${getPlayerName(G, playerID)} holds their peace.`, playerID);
  finalizeProposal(G, playerID);
  return MOVE_OK;
}

/** Mark a seat sealed. With trade off, sealing is Ready; with trade on, the seat may
 *  still trade and presses Ready when it is done. */
function finalizeProposal(G: HegemonyState, playerID: PlayerId) {
  const session = G.assembly!;
  session.proposalDone[playerID] = true;

  if (!G.ruleset.trade.enabled) {
    markReady(G, playerID);
    return;
  }

  syncAssemblyActor(G);
}

/** When the last seat is Ready, the preparation ends: open offers close, and nothing
 *  trades from the ballots to the recap. */
function markReady(G: HegemonyState, playerID: PlayerId) {
  const session = G.assembly!;
  session.ready[playerID] = true;

  if (turnOrder(G).every((seat) => session.ready[seat])) {
    if (G.offers.length > 0) addLog(G, "The open offers close as the ballots begin.");
    closeOffers(G);
    beginVoting(G);
    return;
  }

  syncAssemblyActor(G);
}

export function getAssemblyReadyStatus(G: HegemonyState, playerID: PlayerId) {
  const session = G.assembly;
  const reason =
    session?.phase !== "proposal"
      ? "The Assembly is not preparing."
      : !session.proposalDone[playerID]
        ? "Seal a proposal or pass first."
        : session.ready[playerID]
          ? "Already Ready."
          : null;
  return { can: reason === null, reason };
}

/** Done preparing: the seat makes no new offers, though it still answers them. */
export function assemblyReady(G: HegemonyState, playerID: PlayerId): MoveResult {
  const status = getAssemblyReadyStatus(G, playerID);
  if (!status.can) return invalid(status.reason!);

  addLog(G, `${getPlayerName(G, playerID)} is ready for the ballots.`, playerID);
  markReady(G, playerID);
  return MOVE_OK;
}

// ── Voting phase ──────────────────────────────────────────────────────────────────

/**
 * Assemble the ballot and open the vote. The proposals were secret and arrived in
 * whatever real-time order the seats acted; the ballot orders them deterministically —
 * the repeals first, then the Laws and Directives, each in turn order — so the vote
 * sequence never depends on who happened to click first.
 */
function beginVoting(G: HegemonyState) {
  const session = G.assembly!;

  for (const seat of session.voteOrder) {
    const cardId = session.setAside[seat];
    const card = cardId ? getResolutionCard(G.definition.content, cardId) : null;
    if (card) discardCard(G, card);
    session.setAside[seat] = null;
  }

  session.ballot = ballotOrder(
    G,
    session.voteOrder
      .map((seat) => session.proposals[seat])
      .filter((item): item is BallotItem => item !== null),
  );

  if (session.ballot.length === 0) {
    // Nothing was laid before the house — the agora rises without a vote.
    session.phase = "closing";
    addLog(G, "The Assembly rises with nothing on the bema.");
    syncAssemblyActor(G);
    return;
  }

  session.phase = "voting";
  session.ballotIndex = 0;
  addLog(
    G,
    `The Assembly turns to the ballot — ${session.ballot.length} resolution${session.ballot.length === 1 ? "" : "s"}, voted ${G.ruleset.assembly.keptLaws ? "repeals first, then in turn" : "in turn"}.`,
  );
  // A kept Law proposed again was sealed like any proposal; it is named as the ballot is read.
  for (const item of session.ballot)
    if (item.kind === "enact" && item.kept)
      addLog(
        G,
        `${getPlayerName(G, item.proposer)} proposes the kept ${item.card.name} again.`,
        item.proposer,
      );
  openBallotItem(G);
  syncAssemblyActor(G);
}

/** The order the ballot is voted in, from proposals in turn order: with kept Laws the
 *  repeals come first, so a Law is checked after the room they free. */
function ballotOrder(G: HegemonyState, items: BallotItem[]): BallotItem[] {
  if (!G.ruleset.assembly.keptLaws) return items;
  return [
    ...items.filter((item) => item.kind === "repeal"),
    ...items.filter((item) => item.kind !== "repeal"),
  ];
}

/**
 * Open the item at the ballot's index for the vote. With kept Laws a Law is checked again
 * at its turn: one still blocked is not voted, and its seat keeps the card for the next
 * sitting. When no item is left, the house rises.
 */
function openBallotItem(G: HegemonyState) {
  const session = G.assembly!;
  session.votes = [];
  session.voteIndex = 0;

  for (; session.ballotIndex < session.ballot.length; session.ballotIndex += 1) {
    const item = session.ballot[session.ballotIndex];
    const reason =
      G.ruleset.assembly.keptLaws && item.kind === "enact" ? lawProposalReason(G, item.card) : null;
    if (!reason || item.kind !== "enact") return;
    keepLaw(G, item, reason);
  }

  session.phase = "closing";
  // The sitting's recap is one Chronicle entry, to be read again later.
  const verdicts = session.results.map(
    (done) =>
      `${ballotItemName(G, done.item)} ${
        done.outcome === "kept"
          ? "kept"
          : `${done.outcome === "carried" ? "carried" : "fell"} ${done.yea}–${done.nay}`
      }`,
  );
  addLog(G, `The Assembly rises: ${verdicts.join("; ")}.`);
}

/** A Law still blocked at its turn goes back to its seat, which may propose it next time. */
function keepLaw(G: HegemonyState, item: Extract<BallotItem, { kind: "enact" }>, reason: string) {
  G.keptLaws[item.proposer] = item.card.id;
  const summary = `${item.card.name} is not voted. ${reason} ${getPlayerName(G, item.proposer)} keeps it for the next sitting.`;
  addLog(G, summary, item.proposer);
  G.assembly!.results.push({ item, outcome: "kept", yea: 0, nay: 0, votes: [], summary });
}

/** What a seat's base vote is made of: the seat, its citizens, and the votes a standing
 *  Law gives or takes per settlement (Rural Bloc's colonies-minus-cities). Isonomia
 *  overrides all of it with one. */
export function voteWeightParts(G: HegemonyState, playerID: PlayerId) {
  // A citizen on the move still votes.
  const { citizens } = realmPops(G, playerID);
  let rural = 0;

  for (const tileId of G.players[playerID].settlements) {
    const settlement = getOwnedSettlement(G, tileId, playerID);

    if (settlement) rural += settlementVoteDelta(G, playerID, settlement.kind);
  }

  return { citizens, rural, isonomia: G.assembly?.isonomiaTarget === playerID };
}

/** A seat's base voting strength: one plus their citizens, or exactly one when Isonomia names them. */
export function baseVoteWeight(G: HegemonyState, playerID: PlayerId): number {
  const { citizens, rural, isonomia } = voteWeightParts(G, playerID);
  return isonomia ? 1 : Math.max(1, 1 + citizens + rural);
}

/** Votes bought so far plus the base — what this seat would cast right now. */
export function currentVoteWeight(G: HegemonyState, playerID: PlayerId): number {
  return baseVoteWeight(G, playerID) + (G.assembly?.bribesUsed[playerID] ?? 0);
}

/** Votes a seat may still buy this sitting: the cap left, and no more than it can pay. */
export function votesLeftToBuy(G: HegemonyState, playerID: PlayerId): number {
  const price = G.ruleset.assembly.briberyCost;
  const { gold, influence } = G.players[playerID].resources;
  const affordable =
    price > 0 ? Math.floor(gold / price) + Math.floor(influence / price) : Infinity;
  const capLeft = votePurchaseLimit(G, playerID) - (G.assembly?.bribesUsed[playerID] ?? 0);
  return Math.max(0, Math.min(capLeft, affordable));
}

/**
 * The open vote on the current item, read off public numbers: the tally so far, the
 * caster's votes now, and every seat still to cast with its votes now and at most.
 * Whether a tally carries is {@link wouldPass}.
 */
export function voteOutlook(G: HegemonyState) {
  const session = G.assembly;
  if (!session || session.phase !== "voting") return null;
  const tally = (yea: boolean) =>
    session.votes.filter((vote) => vote.yea === yea).reduce((sum, vote) => sum + vote.weight, 0);
  const waiting = session.voteOrder.slice(session.voteIndex).map((playerID) => {
    const weight = currentVoteWeight(G, playerID);
    return { playerID, weight, most: weight + votesLeftToBuy(G, playerID) };
  });
  const [caster, ...rest] = waiting;
  return { yea: tally(true), nay: tally(false), caster, rest };
}

/** The pass rule: more yea than nay carries, and a tie carries only when the ruleset
 *  says ties pass. */
export function wouldPass(G: HegemonyState, yea: number, nay: number): boolean {
  return yea > nay || (yea === nay && G.ruleset.assembly.tiesPass);
}

/** Whether the seats still to cast could carry a ballot now at `yea` to `nay`, or sink it. */
export function restCanTurn(G: HegemonyState, yea: number, nay: number, restMost: number): boolean {
  return wouldPass(G, yea, nay)
    ? !wouldPass(G, yea, nay + restMost)
    : wouldPass(G, yea + restMost, nay);
}

/** What a bought vote may be paid in. */
export type VotePayment = "gold" | "influence";
export const VOTE_PAYMENTS: VotePayment[] = ["gold", "influence"];

/**
 * Buy a vote. Capped per player per assembly so a hoard cannot simply buy any outcome.
 */
export function getAssemblyBuyVoteStatus(
  G: HegemonyState,
  playerID: PlayerId,
  payment: VotePayment,
) {
  const session = G.assembly;
  const rules = G.ruleset.assembly;
  const cost = { [payment]: rules.briberyCost };
  const reason =
    !session || session.phase !== "voting" || session.voteOrder[session.voteIndex] !== playerID
      ? "You can only buy votes when it is your turn to cast."
      : session.bribesUsed[playerID] >= votePurchaseLimit(G, playerID)
        ? `At most ${votePurchaseLimit(G, playerID)} votes bought per sitting.`
        : G.players[playerID].resources[payment] < rules.briberyCost
          ? `Requires ${rules.briberyCost} ${payment}.`
          : null;
  return { can: reason === null, reason, cost, price: rules.briberyCost };
}

export function assemblyBribe(
  G: HegemonyState,
  playerID: PlayerId,
  payment: VotePayment,
): MoveResult {
  if (!VOTE_PAYMENTS.includes(payment)) return invalid("Choose gold or influence.");
  const status = getAssemblyBuyVoteStatus(G, playerID, payment);
  if (!status.can) return invalid(status.reason!);
  const session = G.assembly!;
  const rules = G.ruleset.assembly;

  G.players[playerID].resources[payment] -= rules.briberyCost;
  session.bribesUsed[playerID] += 1;
  addLog(
    G,
    `${getPlayerName(G, playerID)} buys a vote for ${rules.briberyCost} ${payment}.`,
    playerID,
  );
  return MOVE_OK;
}

/**
 * Cast openly and in turn — every vote is visible as it lands (§1.3). That makes the
 * last voter a kingmaker on close cards and invites live vote-trading, which is the
 * negotiation-friendly choice this design took deliberately.
 */
export function assemblyVote(G: HegemonyState, playerID: PlayerId, yea: boolean): MoveResult {
  const session = G.assembly;

  if (!session || session.phase !== "voting" || session.voteOrder[session.voteIndex] !== playerID) {
    return invalid("It is not your turn to vote.");
  }

  const bribed = session.bribesUsed[playerID];
  session.votes.push({
    playerID,
    yea,
    weight: baseVoteWeight(G, playerID) + bribed,
    bribed,
  });
  const weight = baseVoteWeight(G, playerID) + bribed;
  addLog(
    G,
    `${getPlayerName(G, playerID)} votes ${yea ? "yea" : "nay"} with ${weight} vote${weight === 1 ? "" : "s"}.`,
    playerID,
  );
  session.voteIndex += 1;

  if (session.voteIndex >= session.voteOrder.length) {
    resolveBallotItem(G);
  } else {
    syncAssemblyActor(G);
  }

  return MOVE_OK;
}

/** Tally, enact or reject, then move to the next item — or close the assembly. */
function resolveBallotItem(G: HegemonyState) {
  const session = G.assembly!;
  const item = session.ballot[session.ballotIndex];
  const yea = session.votes
    .filter((vote) => vote.yea)
    .reduce((total, vote) => total + vote.weight, 0);
  const nay = session.votes
    .filter((vote) => !vote.yea)
    .reduce((total, vote) => total + vote.weight, 0);
  // Earlier ballot items may make this proposal illegal.
  const blockedReason =
    item.kind === "repeal"
      ? lawCanBeRemoved(G, item.cardId)
        ? null
        : "The Law is absent or protected by minimum tenure."
      : lawProposalReason(G, item.card);
  const outcome: BallotOutcome = !wouldPass(G, yea, nay)
    ? "fell"
    : blockedReason
      ? "blocked"
      : "carried";

  const result: AssemblyResult = {
    item,
    outcome,
    yea,
    nay,
    votes: [...session.votes],
    summary:
      outcome === "blocked"
        ? `The proposal cannot take effect. ${blockedReason}`
        : summarize(G, item, outcome === "carried"),
  };

  if (outcome === "carried") {
    enact(G, item);
  } else {
    reject(G, item);
  }

  addLog(G, result.summary);
  session.results.push(result);
  session.ballotIndex += 1;
  openBallotItem(G);
  syncAssemblyActor(G);
}

/** A ballot item as the house names it: the card, or "Repeal" and the Law it strikes. */
export function ballotItemName(G: HegemonyState, item: BallotItem): string {
  return item.kind === "repeal"
    ? `Repeal ${getResolutionCard(G.definition.content, item.cardId)?.name ?? item.cardId}`
    : item.card.name;
}

function summarize(G: HegemonyState, item: BallotItem, passed: boolean): string {
  const name =
    item.kind === "repeal"
      ? (getResolutionCard(G.definition.content, item.cardId)?.name ?? item.cardId)
      : item.card.name;

  if (item.kind === "repeal") {
    return passed
      ? `${name} is struck from the record.`
      : `${name} survives the vote and still stands.`;
  }

  if (!passed) {
    return `${name} is voted down.`;
  }

  const reward = formatPrize(G.ruleset.assembly.prizes[item.card.politician]);
  const prize = reward ? ` ${getPlayerName(G, item.proposer!)} receives ${reward}.` : "";

  return item.card.kind === "law"
    ? `${name} is enacted — a new stele stands in the agora.${prize}`
    : `${name} carries against ${getPlayerName(G, item.target!)}.${prize}`;
}

function reject(G: HegemonyState, item: BallotItem) {
  if (item.kind === "enact") {
    discardCard(G, item.card);
  }
}

/** What a passing vote actually does to the board. */
function enact(G: HegemonyState, item: BallotItem) {
  if (item.kind === "repeal") {
    if (lawCanBeRemoved(G, item.cardId)) removeLaw(G, item.cardId);
    return;
  }

  if (item.card.kind === "directive") {
    if (!item.proposer || !item.target || item.target === item.proposer) {
      return;
    }
    applyDirective(G, item.card, item.target);
    // The monument is momentum, not a rule: it takes no cap slot and can never be
    // repealed, which is exactly why Stratokles's track only ever rises.
    G.tallyMonuments.push({
      cardId: item.card.id,
      author: item.proposer,
      enactedYear: G.year,
      order: G.lawOrder++,
    });
    discardCard(G, item.card);
    recordAuthoredPass(G, item.proposer, item.card.politician);
    return;
  }

  if (lawProposalReason(G, item.card)) return;
  for (const cardId of lawReplacementIds(G, item.card)) removeLaw(G, cardId);

  G.activeLaws.push({
    cardId: item.card.id,
    author: item.proposer,
    enactedYear: G.year,
    order: G.lawOrder++,
  });

  recordAuthoredPass(G, item.proposer, item.card.politician);
}

function recordAuthoredPass(G: HegemonyState, author: PlayerId, politician: PoliticianId) {
  const prize = G.ruleset.assembly.prizes[politician];

  for (const [resource, amount] of Object.entries(prize) as Array<
    [keyof HegemonyState["players"][PlayerId]["resources"], number | undefined]
  >) {
    if (amount) {
      G.players[author].resources[resource] += amount;
    }
  }

  // Voice is not paid here: it reads the standing Laws, so a passed Law counts for
  // its author while it stands and a Directive never does.
  G.assemblyPassedByPlayer[author] += 1;
}

function formatPrize(prize: Partial<HegemonyState["players"][PlayerId]["resources"]>): string {
  return Object.entries(prize)
    .filter(([, amount]) => Boolean(amount))
    .map(([resource, amount]) => `+${amount} ${resource}`)
    .join(", ");
}

/**
 * Apply a ballot item's board effect as if its vote had carried — enacts the Law (or
 * monument), resolves a Directive, or removes a repealed Law, exactly as a passing vote
 * does. Exposed for the sim's influence-aware bot, which calls it on a **clone** to score
 * "what if this resolution passed" without duplicating the enactment. Mutates `G`; never
 * call it on live state you mean to keep.
 */
export function enactForEval(G: HegemonyState, item: BallotItem): void {
  enact(G, item);
}

/** The board as it would stand if this Directive carried against `target`: a copy,
 *  for the proposer to see what the card does to each rival before sealing it. */
export function previewDirective(
  G: HegemonyState,
  card: DirectiveCard,
  target: PlayerId,
): HegemonyState {
  const after = structuredClone(G);
  applyDirective(after, card, target);
  return after;
}

/** Take a Law off the board and return its card to its politician's discard pile, so
 *  the agora can debate it again in a later year. */
function removeLaw(G: HegemonyState, cardId: string) {
  const index = G.activeLaws.findIndex((law) => law.cardId === cardId);

  if (index === -1) {
    return;
  }

  G.activeLaws.splice(index, 1);
  const card = getResolutionCard(G.definition.content, cardId);

  if (card) {
    discardCard(G, card);
  }
}

// ── Directives ────────────────────────────────────────────────────────────────────

/** Resolve a Directive against the rival named on its ballot item. */
function applyDirective(G: HegemonyState, card: DirectiveCard, target: PlayerId) {
  for (const effect of card.effects) {
    applyDirectiveEffect(G, card, effect, target);
  }
}

function applyDirectiveEffect(
  G: HegemonyState,
  card: DirectiveCard,
  effect: DirectiveEffect,
  target: PlayerId,
) {
  switch (effect.type) {
    case "resourceDelta": {
      const resources = G.players[target].resources;
      const amount =
        effect.amount >= 0
          ? effect.amount
          : -Math.min(-effect.amount, Math.max(0, resources[effect.resource]));
      resources[effect.resource] += amount;
      addLog(G, `${card.name}: ${getPlayerName(G, target)} bears the decree.`, target);
      break;
    }

    case "unrestTokens": {
      const change = applyUnrestTokenChange(G, target, effect.change);
      addLog(
        G,
        `${card.name}: ${getPlayerName(G, target)} ${describeUnrestTokenChange(change)}.`,
        target,
      );
      break;
    }

    case "losePopFromLargest":
      loseFromLargestSettlement(G, target, effect.count, card.name);
      break;

    case "suppressIncome":
      G.players[target].incomeSuppressedTurns += effect.turns;
      addLog(G, `${card.name}: work stops in ${getPlayerName(G, target)}'s polis.`, target);
      break;

    case "repealNewestTargetLaw": {
      const newest = G.activeLaws
        .filter((law) => law.author === target)
        .sort((a, b) => b.order - a.order)[0];

      if (!newest || !lawCanBeRemoved(G, newest.cardId)) {
        addLog(
          G,
          `${card.name}: ${getPlayerName(G, target)} had no authored stele whose tenure had ended.`,
          target,
        );
        break;
      }

      removeLaw(G, newest.cardId);
      addLog(
        G,
        `${card.name}: ${getResolutionCard(G.definition.content, newest.cardId)?.name ?? newest.cardId} is thrown down.`,
      );
      break;
    }

    case "equalVotesNextAssembly":
      G.pendingIsonomiaTarget = target;
      addLog(
        G,
        `${card.name}: ${getPlayerName(G, target)} will have one base vote at the next Assembly.`,
        target,
      );
      break;
  }
}

/** Within the named rival's holdings, the mob takes from where there is most to take. */
function loseFromLargestSettlement(
  G: HegemonyState,
  playerID: PlayerId,
  count: number,
  source: string,
) {
  for (let removed = 0; removed < count; removed += 1) {
    let largestTileId: string | null = null;
    let largestSize = 0;

    for (const tileId of G.players[playerID].settlements) {
      const settlement = getTile(G, tileId)?.settlements.find(
        (candidate) => candidate.owner === playerID,
      );
      const size = settlement ? totalPops(settlement.pops) : 0;

      if (size > largestSize) {
        largestSize = size;
        largestTileId = tileId;
      }
    }

    if (!largestTileId) {
      return;
    }

    const settlement = getTile(G, largestTileId)!.settlements.find(
      (candidate) => candidate.owner === playerID,
    )!;
    // The mob takes the lowest rung first — the ones with least to lose riot hardest.
    const pop =
      settlement.pops.slaves > 0 ? "slaves" : settlement.pops.freemen > 0 ? "freemen" : "citizens";
    settlement.pops[pop] -= 1;
    G.players[playerID].popsLostToUnrest += 1;
    addLog(
      G,
      `${source}: ${getPlayerName(G, playerID)} loses a ${pop === "slaves" ? "slave" : pop === "freemen" ? "freeman" : "citizen"} to the mob.`,
      playerID,
    );
  }
}

function politicianName(politician: PoliticianId): string {
  return POLITICIANS.find((candidate) => candidate.id === politician)?.name ?? politician;
}

/** Every politician's deck, shuffled — built once at game creation. */
export function createPoliticianDecks(
  seed: number,
  content: GameContent = getAuthoredGameContent(),
): {
  decks: Record<PoliticianId, string[]>;
  discards: Record<PoliticianId, string[]>;
  rng: number;
} {
  let rng = seed >>> 0;
  const decks = {} as Record<PoliticianId, string[]>;
  const discards = {} as Record<PoliticianId, string[]>;

  for (const politician of POLITICIANS) {
    const shuffled = shuffleWithSeed(
      getResolutionCards(content)
        .filter((card) => card.politician === politician.id)
        .map((card) => card.id),
      rng,
    );
    decks[politician.id] = shuffled.cards;
    discards[politician.id] = [];
    rng = shuffled.state;
  }

  return { decks, discards, rng };
}

export type { AssemblySession, BallotItem, AssemblyResult };
