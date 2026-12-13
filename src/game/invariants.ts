import { seatsOf } from "./seats";
import { getPlayerEventCards, getResolutionCards, getYearCards } from "./content";
import type { BallotItem, PoliticianId } from "./assembly/types";
import type { HegemonyState, PlayerId, Pops, Settlement } from "./types";
import { isClosedDeal } from "./deals";
import { playerPieces } from "./settlement";
import { devDeckInstances } from "./devCards";
import { COMMAND_SCHEMA_VERSION, STATE_SCHEMA_VERSION } from "./version";

export interface InvariantViolation {
  code: string;
  path: string;
  message: string;
}

export interface InvariantOptions {
  /** Full authored-card accounting is appropriate for authority snapshots, saves,
   * and replay proofs. Projected views intentionally replace private cards, while
   * focused rule fixtures may deliberately rig a partial deck. */
  strictCardConservation?: boolean;
}

export class GameInvariantError extends Error {
  readonly name = "GameInvariantError";

  constructor(readonly violations: InvariantViolation[]) {
    super(
      `game invariant violation${violations.length === 1 ? "" : "s"}: ${violations
        .map(({ code, path, message }) => `${code} at ${path}: ${message}`)
        .join("; ")}`,
    );
  }
}

/**
 * Validate the cheap structural guarantees every consumer relies on. This is kept
 * independent of command handling so importers, replay, and generated tests can run
 * the same checks at their own boundaries.
 */
export function collectInvariantViolations(
  G: HegemonyState,
  options: InvariantOptions = {},
): InvariantViolation[] {
  const violations: InvariantViolation[] = [];
  const add = (code: string, path: string, message: string) =>
    violations.push({ code, path, message });

  if (G.stateSchemaVersion !== STATE_SCHEMA_VERSION) {
    add("version.state", "stateSchemaVersion", `expected ${STATE_SCHEMA_VERSION}`);
  }
  if (G.commandSchemaVersion !== COMMAND_SCHEMA_VERSION) {
    add("version.command", "commandSchemaVersion", `expected ${COMMAND_SCHEMA_VERSION}`);
  }
  if (G.definitionId !== G.definition?.identity.id) {
    add("definition.identity", "definitionId", "does not match the pinned definition");
  }
  if (G.ruleset !== G.definition?.ruleset) {
    add("definition.ruleset", "ruleset", "is not the pinned definition ruleset reference");
  }
  if (!Number.isSafeInteger(G.nextEntityId) || G.nextEntityId < 1) {
    add("identity.counter", "nextEntityId", "must be a positive safe integer");
  }

  const seats = seatsOf(G);
  const seatKeys = Object.keys(G.players);
  if (seatKeys.length !== seats.length || !seats.every((seat) => G.players[seat]?.id === seat)) {
    add("seats.players", "players", `expected the seats ${seats.join(", ")}`);
  }

  const settlementIds = new Set<string>();
  const settlementById = new Map<string, Settlement>();
  const ownerTileKeys = new Set<string>();

  for (const [tileIndex, tile] of G.board.tiles.entries()) {
    for (const [settlementIndex, settlement] of tile.settlements.entries()) {
      const path = `board.tiles[${tileIndex}].settlements[${settlementIndex}]`;
      if (!settlement.id) add("identity.missing", `${path}.id`, "settlement has no stable id");
      if (settlementIds.has(settlement.id)) {
        add("identity.duplicate", `${path}.id`, `duplicate settlement id ${settlement.id}`);
      }
      settlementIds.add(settlement.id);
      settlementById.set(settlement.id, settlement);

      if (settlement.tileId !== tile.id) {
        add("settlement.location", `${path}.tileId`, `expected containing tile ${tile.id}`);
      }
      if (!seatsOf(G).includes(settlement.owner)) {
        add("settlement.owner", `${path}.owner`, `unknown player ${settlement.owner}`);
      }
      const ownerTileKey = `${settlement.owner}:${tile.id}`;
      if (ownerTileKeys.has(ownerTileKey)) {
        add("settlement.ambiguous", path, "one player cannot own two settlements on one tile");
      }
      ownerTileKeys.add(ownerTileKey);
      validatePops(settlement.pops, `${path}.pops`, add, false);
    }
  }

  const heldIdeas = seatsOf(G)
    .flatMap((id) => G.players[id]?.nationalIdeas ?? [])
    .map((i) => i.id);
  if (new Set(heldIdeas).size !== heldIdeas.length) {
    add("ideas.exclusive", "players.*.nationalIdeas", "an Idea is held by one seat only");
  }

  const { purchases } = G.ruleset.ideas;
  for (const playerID of seatsOf(G)) {
    const ideas = G.players[playerID]?.nationalIdeas;
    if (
      !Array.isArray(ideas) ||
      ideas.length > 1 + purchases ||
      new Set(ideas.map((i) => i.id)).size !== ideas.length ||
      ideas.some(
        (i) =>
          !G.definition.content.nationalIdeas.some((d) => d.id === i.id) ||
          !["setup", "purchase"].includes(i.acquired) ||
          !Number.isSafeInteger(i.year) ||
          i.year < 1 ||
          i.year > G.year,
      ) ||
      ideas.filter((i) => i.acquired === "setup").length > 1 ||
      ideas.filter((i) => i.acquired === "purchase").length > purchases
    ) {
      add(
        "ideas.ownership",
        `players.${playerID}.nationalIdeas`,
        `requires at most one setup Idea and ${purchases} distinct purchase${purchases === 1 ? "" : "s"} from the pinned catalog`,
      );
    }
    const indexed = G.players[playerID]?.settlements ?? [];
    const boardOwned = G.board.tiles
      .filter((tile) => tile.settlements.some((settlement) => settlement.owner === playerID))
      .map((tile) => tile.id);
    if (!sameMultiset(indexed, boardOwned)) {
      add(
        "settlement.index",
        `players.${playerID}.settlements`,
        `index [${indexed.join(", ")}] disagrees with board [${boardOwned.join(", ")}]`,
      );
    }
    // Food is short only inside its owner's own turn: ending the turn settles it
    // before the riot check, so no debt reaches a rival's turn or the Assembly.
    const ownTurn =
      G.phase === "gameplay" && G.currentPlayer === playerID && !G.pendingRiot && !G.assembly;
    if ((G.players[playerID]?.resources.food ?? 0) < 0 && !ownTurn) {
      add(
        "resources.foodDebt",
        `players.${playerID}.resources.food`,
        "food cannot be negative outside its owner's turn",
      );
    }
    // Happiness is derived, never held: no stock of it, and a whole count of tokens.
    if (G.players[playerID] && "happiness" in G.players[playerID].resources) {
      add(
        "happiness.stored",
        `players.${playerID}.resources.happiness`,
        "happiness is a level read off the board and cannot be stored",
      );
    }
    const tokens = G.players[playerID]?.unrestTokens;
    if (G.players[playerID] && !(Number.isSafeInteger(tokens) && (tokens ?? -1) >= 0)) {
      add(
        "happiness.tokens",
        `players.${playerID}.unrestTokens`,
        "must be a non-negative safe integer",
      );
    }
    // Pieces are conserved: nobody stands more colonies or cities than their supply.
    if (G.players[playerID] && G.ruleset?.pieces) {
      const pieces = playerPieces(G, playerID);
      if (pieces.colonies > pieces.colonySupply) {
        add(
          "pieces.colonies",
          `players.${playerID}.settlements`,
          `${pieces.colonies} colonies stand against a supply of ${pieces.colonySupply}`,
        );
      }
      if (pieces.cities > pieces.citySupply) {
        add(
          "pieces.cities",
          `players.${playerID}.settlements`,
          `${pieces.cities} cities stand against a supply of ${pieces.citySupply}`,
        );
      }
    }

    if (new Set(indexed).size !== indexed.length) {
      add(
        "settlement.indexDuplicate",
        `players.${playerID}.settlements`,
        "contains duplicate tiles",
      );
    }
  }

  const transferIds = new Set<string>();
  for (const [index, transfer] of G.transfers.entries()) {
    const path = `transfers[${index}]`;
    if (!transfer.id || transferIds.has(transfer.id)) {
      add("transfer.identity", `${path}.id`, "transfer id is missing or duplicated");
    }
    transferIds.add(transfer.id);
    if (!seatsOf(G).includes(transfer.owner)) {
      add("transfer.owner", `${path}.owner`, `unknown player ${transfer.owner}`);
    }
    if (!transfer.fromSettlementId || !transfer.toSettlementId) {
      add("transfer.reference", path, "requires stable source and target settlement ids");
    }
    if (transfer.giver !== undefined && !seatsOf(G).includes(transfer.giver)) {
      add("transfer.giver", `${path}.giver`, `unknown player ${transfer.giver}`);
    }
    for (const [field, settlementId, owner] of [
      ["fromSettlementId", transfer.fromSettlementId, transfer.giver ?? transfer.owner],
      ["toSettlementId", transfer.toSettlementId, transfer.owner],
    ] as const) {
      const settlement = settlementById.get(settlementId);
      // A destination can disappear while pops are travelling; arrival then returns
      // them to the stable source. Existing endpoints must always retain ownership:
      // the source is the giver's when the pops were traded.
      if (settlement && settlement.owner !== owner) {
        add("transfer.ownership", `${path}.${field}`, "endpoint belongs to another player");
      }
    }
    validatePops(transfer.pops, `${path}.pops`, add, true);
  }

  validateOffers(G, add);
  validateDeals(G, add);

  // Luxury goods (rules.md, Luxury goods): unique physical objects with at most
  // one owner, a real claim origin, and non-negative suppression. Activity is never
  // stored, so there is no `active` flag to cross-check — that is the point.
  const luxuryIds = new Set<string>();
  const luxuryGoodIds = new Set<string>();
  const luxuryVertexIds = new Set<string>();
  const tileIds = new Set(G.board.tiles.map((tile) => tile.id));

  for (const [index, asset] of (G.board.luxuries ?? []).entries()) {
    const path = `board.luxuries[${index}]`;
    if (!asset.id || luxuryIds.has(asset.id)) {
      add("luxury.identity", `${path}.id`, "asset id is missing or duplicated");
    }
    luxuryIds.add(asset.id);
    if (luxuryGoodIds.has(asset.goodId)) {
      add("luxury.unique", `${path}.goodId`, `duplicate good ${asset.goodId} — goods are unique`);
    }
    luxuryGoodIds.add(asset.goodId);
    if (luxuryVertexIds.has(asset.vertexId)) {
      add("luxury.vertex", `${path}.vertexId`, "two goods cannot share one vertex");
    }
    luxuryVertexIds.add(asset.vertexId);
    for (const tileId of asset.tileIds) {
      if (!tileIds.has(tileId)) {
        add("luxury.reference", `${path}.tileIds`, `claimable tile ${tileId} is not on the board`);
      }
    }
    if (asset.owner !== null && !seatsOf(G).includes(asset.owner)) {
      add("luxury.owner", `${path}.owner`, `unknown player ${asset.owner}`);
    }
    if (asset.owner !== null && !asset.claimedAtSettlementId) {
      add("luxury.origin", `${path}.claimedAtSettlementId`, "an owned good has no claim origin");
    }
    if (asset.owner === null && asset.claimedAtSettlementId !== null) {
      add("luxury.origin", `${path}.claimedAtSettlementId`, "an unclaimed good has an origin");
    }
    if (!Number.isSafeInteger(asset.suppressedTurns) || asset.suppressedTurns < 0) {
      add("luxury.suppression", `${path}.suppressedTurns`, "must be a non-negative integer");
    }
  }

  for (const id of [...settlementIds, ...transferIds]) {
    const allocated = Number(id.match(/-(\d+)$/)?.[1]);
    if (Number.isSafeInteger(allocated) && allocated >= G.nextEntityId) {
      add("identity.counter", "nextEntityId", `must be greater than allocated identity ${id}`);
    }
  }

  validateDevCards(G, add, options.strictCardConservation === true);
  if (options.strictCardConservation) {
    validateEventCards(G, "year", getYearCards(G.definition.content), add);
    validateEventCards(G, "player", getPlayerEventCards(G.definition.content), add);
    validateResolutionCards(G, add);
  }
  validateAssembly(G, add);

  return violations;
}

export function assertGameInvariants(G: HegemonyState, options: InvariantOptions = {}): void {
  const violations = collectInvariantViolations(G, options);
  if (violations.length > 0) throw new GameInvariantError(violations);
}

function validatePops(
  pops: Pops,
  path: string,
  add: (code: string, path: string, message: string) => void,
  requirePositive: boolean,
) {
  let total = 0;
  for (const [kind, amount] of Object.entries(pops)) {
    if (!Number.isSafeInteger(amount) || amount < 0) {
      add("pops.invalid", `${path}.${kind}`, "must be a non-negative safe integer");
    }
    total += amount;
  }
  if (requirePositive && total <= 0) add("pops.emptyTransfer", path, "transfer must carry a pop");
}

function sameMultiset(left: string[], right: string[]): boolean {
  if (left.length !== right.length) return false;
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.every((value, index) => value === sortedRight[index]);
}

function validateEventCards(
  G: HegemonyState,
  deck: "year" | "player",
  definitions: Array<{ id: string; count: number }>,
  add: (code: string, path: string, message: string) => void,
) {
  const expected = new Map(definitions.map((card) => [card.id, card.count]));
  const actual = new Map<string, number>();
  const count = (card: { id: string } | undefined | null) => {
    if (card) actual.set(card.id, (actual.get(card.id) ?? 0) + 1);
  };

  const draw = deck === "year" ? G.yearDrawPile : G.playerDrawPile;
  const discard = deck === "year" ? G.yearDiscardPile : G.playerDiscardPile;
  draw.forEach(count);
  discard.forEach(count);
  if (deck === "year") count(G.activeYearCard);
  else count(G.pendingPlayerEvent?.card);

  for (const [cardId, expectedCount] of expected) {
    const actualCount = actual.get(cardId) ?? 0;
    if (actualCount !== expectedCount) {
      add(
        "cards.conservation",
        `${deck}Cards.${cardId}`,
        `expected ${expectedCount} live copies, found ${actualCount}`,
      );
    }
  }
  for (const cardId of actual.keys()) {
    if (!expected.has(cardId)) add("cards.unknown", `${deck}Cards.${cardId}`, "unknown card id");
  }
}

/**
 * The development deck is conserved: its pile, discards and hands hold every card. The
 * count holds on any state, a projection's hidden cards included; strict accounting
 * also proves each card instance is in exactly one place.
 */
function validateDevCards(
  G: HegemonyState,
  add: (code: string, path: string, message: string) => void,
  strict: boolean,
) {
  const deck = devDeckInstances(G.definition.content, seatsOf(G).length);
  const held = seatsOf(G).flatMap((playerID) =>
    (G.devHands[playerID] ?? []).map((card) => card.id),
  );
  const live = [...G.devDrawPile, ...G.devDiscardPile, ...held];
  if (live.length !== deck.length) {
    add(
      "cards.devCount",
      "devHands",
      `expected ${deck.length} development cards, found ${live.length}`,
    );
  } else if (strict && !sameMultiset(live, deck)) {
    add("cards.devConservation", "devHands", "every development card must be in exactly one place");
  }
}

function validateResolutionCards(
  G: HegemonyState,
  add: (code: string, path: string, message: string) => void,
) {
  const expected = new Set(getResolutionCards(G.definition.content).map((card) => card.id));
  const actual = new Map<string, number>();
  const countId = (cardId: string) => actual.set(cardId, (actual.get(cardId) ?? 0) + 1);
  const countItem = (item: BallotItem | null | undefined) => {
    if (item?.kind === "enact") countId(item.card.id);
  };

  for (const politician of Object.keys(G.politicianDecks) as PoliticianId[]) {
    G.politicianDecks[politician].forEach(countId);
    G.politicianDiscards[politician].forEach(countId);
  }
  G.activeLaws.forEach((law) => countId(law.cardId));
  Object.values(G.keptLaws).forEach((cardId) => cardId && countId(cardId));

  const session = G.assembly;
  if (session?.phase === "proposal") {
    Object.values(session.held).forEach((held) => held && countId(held.card.id));
    Object.values(session.proposals).forEach(countItem);
    Object.values(session.setAside).forEach((cardId) => cardId && countId(cardId));
  } else if (session?.phase === "voting") {
    session.ballot.slice(session.ballotIndex).forEach(countItem);
  }

  for (const cardId of expected) {
    const count = actual.get(cardId) ?? 0;
    if (count !== 1) {
      add(
        "cards.resolutionConservation",
        `resolutionCards.${cardId}`,
        `expected 1 live copy, found ${count}`,
      );
    }
  }
  for (const cardId of actual.keys()) {
    if (!expected.has(cardId))
      add("cards.unknownResolution", `resolutionCards.${cardId}`, "unknown card id");
  }
}

/** Offers stay inside a trading window: the turn, or the Assembly's preparation. */
function validateOffers(
  G: HegemonyState,
  add: (code: string, path: string, message: string) => void,
) {
  const ids = new Set<string>();
  const window = G.phase === "gameplay" && (!G.assembly || G.assembly.phase === "proposal");
  if (G.offers.length > 0 && (!window || !G.ruleset.trade.enabled)) {
    add("offer.window", "offers", "offers are open outside a trading window");
  }
  for (const [index, offer] of G.offers.entries()) {
    const path = `offers[${index}]`;
    if (!offer.id || ids.has(offer.id)) {
      add("offer.identity", `${path}.id`, "offer id is missing or duplicated");
    }
    ids.add(offer.id);
    if (!G.assembly && offer.from !== G.currentPlayer) {
      add("offer.owner", `${path}.from`, "a turn's offers belong to its seat");
    }
    if (
      offer.to.length === 0 ||
      offer.to.includes(offer.from) ||
      new Set(offer.to).size !== offer.to.length ||
      !offer.to.every((seat) => seatsOf(G).includes(seat))
    ) {
      add("offer.recipients", `${path}.to`, "must name distinct rivals");
    }
    for (const seat of Object.keys(offer.answers) as PlayerId[]) {
      if (!offer.to.includes(seat)) {
        add("offer.answer", `${path}.answers.${seat}`, "only a recipient answers");
      }
    }
  }
}

/** A deal joins two seats, stands no later than its year, and lends each good once, from
 *  its owner in the deal to the other seat. A closed deal stays only while a payment
 *  waits on it. */
function validateDeals(
  G: HegemonyState,
  add: (code: string, path: string, message: string) => void,
) {
  const ids = new Set<string>();
  const lent = new Set<string>();
  for (const [index, deal] of G.deals.entries()) {
    const path = `deals[${index}]`;
    if (!deal.id || ids.has(deal.id))
      add("deal.identity", `${path}.id`, "deal id is missing or duplicated");
    ids.add(deal.id);
    const [a, b] = deal.seats;
    if (a === b || !seatsOf(G).includes(a) || !seatsOf(G).includes(b)) {
      add("deal.seats", `${path}.seats`, "must name two distinct seats");
    }
    const closed = isClosedDeal(deal);
    const waits = Object.entries(deal.waiting);
    if (
      deal.madeYear > G.year ||
      (deal.endsYear !== null && (deal.endsYear > G.year || (deal.endsYear < G.year && !closed)))
    ) {
      add("deal.calendar", path, "made after this year, or ended in another year and still open");
    }
    if (closed && !waits.some(([, amounts]) => Object.values(amounts ?? {}).some(Boolean))) {
      add("deal.spent", path, "closed with nothing waiting, and still on the state");
    }
    for (const [seat, amounts] of waits) {
      if (!deal.seats.includes(seat as PlayerId))
        add("deal.waiting", `${path}.waiting.${seat}`, "not a seat of the deal");
      for (const amount of Object.values(amounts ?? {})) {
        if (!Number.isInteger(amount) || (amount ?? 0) < 0) {
          add(
            "deal.waiting",
            `${path}.waiting.${seat}`,
            "waiting counts are whole and not negative",
          );
        }
      }
    }
    for (const [seat, line] of Object.entries(deal.yearly)) {
      if (!deal.seats.includes(seat as PlayerId))
        add("deal.line", `${path}.yearly.${seat}`, "not a seat of the deal");
      for (const amount of Object.values(line ?? {})) {
        if (!Number.isInteger(amount) || (amount ?? 0) < 0) {
          add("deal.line", `${path}.yearly.${seat}`, "yearly counts are whole and not negative");
        }
      }
    }
    for (const loan of deal.loans) {
      const asset = G.board.luxuries.find((candidate) => candidate.id === loan.assetId);
      if (!asset || asset.owner === null || lent.has(loan.assetId)) {
        add("deal.loan", `${path}.loans`, "lends an unowned good, or one lent twice");
      } else if (
        !deal.seats.includes(asset.owner) ||
        loan.borrower === asset.owner ||
        !deal.seats.includes(loan.borrower)
      ) {
        add("deal.loan", `${path}.loans`, "a good goes from its owner to the deal's other seat");
      }
      lent.add(loan.assetId);
    }
  }
}

function validateAssembly(
  G: HegemonyState,
  add: (code: string, path: string, message: string) => void,
) {
  const session = G.assembly;
  if (!session) return;

  if (session.year < 1 || session.year !== G.year) {
    add("assembly.calendar", "assembly", "session must belong to the current year");
  }
  if (
    new Set(session.voteOrder).size !== seatsOf(G).length ||
    !seatsOf(G).every((playerID) => session.voteOrder.includes(playerID))
  ) {
    add("assembly.voteOrder", "assembly.voteOrder", "must contain every player exactly once");
  }

  for (const playerID of seatsOf(G)) {
    if (session.held[playerID] && session.proposals[playerID]) {
      add("assembly.cardState", `assembly.held.${playerID}`, "held and proposed cards overlap");
    }
    if (session.ready[playerID] && !session.proposalDone[playerID]) {
      add("assembly.readyState", `assembly.ready.${playerID}`, "Ready before sealing");
    }
    if (session.proposalDone[playerID] && session.held[playerID]) {
      add(
        "assembly.proposalState",
        `assembly.proposalDone.${playerID}`,
        "finalized seat still holds a card",
      );
    }
    const proposal = session.proposals[playerID];
    if (
      proposal?.kind === "enact" &&
      proposal.card.kind === "directive" &&
      (!proposal.target || proposal.target === playerID)
    ) {
      add("assembly.directiveTarget", `assembly.proposals.${playerID}.target`, "must name a rival");
    }
  }

  if (session.phase === "proposal") {
    if (session.ballot.length !== 0 || session.ballotIndex !== 0 || session.voteIndex !== 0) {
      add("assembly.phase", "assembly", "proposal phase cannot have an active ballot");
    }
    if (session.ready[session.activePlayer]) {
      add("assembly.actor", "assembly.activePlayer", "proposal actor is already Ready");
    }
  } else if (session.phase === "voting") {
    if (
      session.ballot.length === 0 ||
      session.ballotIndex < 0 ||
      session.ballotIndex >= session.ballot.length
    ) {
      add("assembly.ballotIndex", "assembly.ballotIndex", "must select a live ballot item");
    }
    if (session.voteIndex < 0 || session.voteIndex >= session.voteOrder.length) {
      add("assembly.voteIndex", "assembly.voteIndex", "must select a live voter");
    } else if (session.activePlayer !== session.voteOrder[session.voteIndex]) {
      add("assembly.actor", "assembly.activePlayer", "does not match the active voter");
    }
    if (new Set(session.votes.map((vote) => vote.playerID)).size !== session.votes.length) {
      add("assembly.duplicateVote", "assembly.votes", "a player voted twice on one item");
    }
  } else if (session.activePlayer !== session.resumePlayer) {
    add("assembly.actor", "assembly.activePlayer", "closing actor must be the suspended player");
  }
}
