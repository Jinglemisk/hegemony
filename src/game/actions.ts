import { getBuildings, getLuxuryGood } from "./content";
import { claimableLuxuriesAt, releaseLuxuriesAfterPortLoss, transferLuxury } from "./luxury";
import type {
  BuildingId,
  HegemonyState,
  HexTile,
  PlayerId,
  PopType,
  Pops,
  PopulationTransfer,
} from "./types";
import { formatPopName, formatPops, formatRuleResourceDelta, formatTileLabel } from "./core/format";
import {
  EMPTY_POPS,
  addPops,
  clonePops,
  hasPops,
  isSetupPopSelection,
  isPositivePopSelection,
  subtractPops,
  totalPops,
} from "./core/pops";
import {
  addLog,
  getOwnedSettlement,
  getPlayerName,
  getSettlementById,
  getTile,
  markSettlementGrown,
} from "./core/query";
import { applyIncome, cloneResources, diffResources, payCost } from "./core/resources";
import { MOVE_OK, invalid } from "./core/results";
import type { MoveResult } from "./core/results";
import { canPlaceColonyOnTile, isAdjacentToCity, settlementRoom } from "./settlement";
import { setupCapitalCount } from "./ruleset";
import { calculateIncomeBreakdown, summarizeIncome } from "./economy/income";
import { settleDealsAtIncome } from "./deals";
import {
  getBuildBuildingStatus,
  getFoundColonyStatus,
  getGrowPopStatus,
  getMovePopsStatus,
  getUpgradeColonyToCityStatus,
  pendingDecisionReasons,
} from "./status";
import { drawPlayerEvent } from "./events";
import { getStandingEffects } from "./assembly/laws";
import { getFoundColonyRiders } from "./assembly/laws";
import { allocateEntityId } from "./entity";

export function placeCapital(
  G: HegemonyState,
  playerID: PlayerId,
  tileId: string,
  pops: Pops,
): MoveResult {
  const tile = getTile(G, tileId);
  const player = G.players[playerID];

  if (
    !tile ||
    player.settlements.length > 0 ||
    tile.settlements.length > 0 ||
    !isSetupPopSelection(
      pops,
      G.ruleset.placementPopCounts.capital,
      G.ruleset.placementCitizens.capital,
    )
  ) {
    return invalid();
  }

  if (tile.terrain === "oracle") {
    return invalid("The oracle cannot be settled.");
  }

  if (isAdjacentToCity(G, tile)) {
    return invalid("The metropolis cannot be adjacent to another city.");
  }

  tile.settlements.push({
    id: allocateEntityId(G, "settlement"),
    tileId: tile.id,
    owner: playerID,
    kind: "city",
    buildings: [],
    pops: clonePops(pops),
  });
  player.settlements.push(tile.id);
  addLog(
    G,
    `${getPlayerName(G, playerID)} founded their metropolis at ${formatTileLabel(G, tile.id)} with ${formatPops(pops)}.`,
    playerID,
  );
  return MOVE_OK;
}

/** Setup placement of the second city (standard mode's snake round two). Same rules
 *  as the capital — empty tile, never adjacent to any city — placed freely anywhere,
 *  Catan-style: the two starting cities are the player's expansion poles. */
export function placeCity(
  G: HegemonyState,
  playerID: PlayerId,
  tileId: string,
  pops: Pops,
): MoveResult {
  const tile = getTile(G, tileId);
  const player = G.players[playerID];
  const owesCity = G.ruleset.setup[player.settlements.length] === "city";

  if (
    !tile ||
    !owesCity ||
    tile.settlements.length > 0 ||
    !isSetupPopSelection(pops, G.ruleset.placementPopCounts.city, G.ruleset.placementCitizens.city)
  ) {
    return invalid();
  }

  if (tile.terrain === "oracle") {
    return invalid("The oracle cannot be settled.");
  }

  if (isAdjacentToCity(G, tile)) {
    return invalid("Cities cannot be adjacent to another city.");
  }

  tile.settlements.push({
    id: allocateEntityId(G, "settlement"),
    tileId: tile.id,
    owner: playerID,
    kind: "city",
    buildings: [],
    pops: clonePops(pops),
  });
  player.settlements.push(tile.id);
  addLog(
    G,
    `${getPlayerName(G, playerID)} founded their second city at ${formatTileLabel(G, tile.id)} with ${formatPops(pops)}.`,
    playerID,
  );
  return MOVE_OK;
}

export function placeColony(
  G: HegemonyState,
  playerID: PlayerId,
  tileId: string,
  pops: Pops,
): MoveResult {
  const tile = getTile(G, tileId);
  const player = G.players[playerID];

  // Valid during setup once the capital is down and while the player still owes
  // colonies (setup = one capital + N colonies, so N can exceed 1 in e.g. deathmatch).
  const placed = player.settlements.length;
  const owesColony =
    placed >= setupCapitalCount(G.ruleset) &&
    placed < G.ruleset.setup.length &&
    G.ruleset.setup[placed] === "colony";

  if (
    !tile ||
    !owesColony ||
    !canPlaceColonyOnTile(G, playerID, tile, "setup").can ||
    !isSetupPopSelection(
      pops,
      G.ruleset.placementPopCounts.colony,
      G.ruleset.placementCitizens.colony,
    )
  ) {
    return invalid();
  }

  addColony(G, playerID, tile, pops);
  return MOVE_OK;
}

export function foundColony(
  G: HegemonyState,
  playerID: PlayerId,
  tileId: string,
  sourceTileId: string,
  pop: PopType,
): MoveResult {
  const status = getFoundColonyStatus(G, playerID, tileId);
  const tile = getTile(G, tileId);
  const foundingPops = { ...EMPTY_POPS, [pop]: 1 };

  if (!tile || !status.can) {
    return invalid(...status.reasons);
  }

  const colonyId = allocateEntityId(G, "settlement");
  const transfer = schedulePopulationTransfer(
    G,
    playerID,
    sourceTileId,
    tileId,
    foundingPops,
    false,
    colonyId,
  );

  if (!transfer.ok) {
    // Allocation is the only mutation before validation; restore the counter so a
    // rejected direct mutator call cannot perturb future deterministic identities.
    G.nextEntityId -= 1;
    return transfer;
  }

  payCost(G.players[playerID].resources, status.cost ?? G.ruleset.actionCosts.foundColony);
  addColony(G, playerID, tile, EMPTY_POPS, colonyId);
  applyFoundColonyRiders(G, playerID, tile);
  addLog(
    G,
    `${getPlayerName(G, playerID)} sent ${formatPops(foundingPops)} to seed the new colony at ${formatTileLabel(G, tile.id)}.`,
    playerID,
  );
  return MOVE_OK;
}

/** Law and Idea riders use room left after the sent pop, which arrives next turn. */
function applyFoundColonyRiders(G: HegemonyState, playerID: PlayerId, tile: HexTile) {
  for (const rider of getFoundColonyRiders(G, playerID)) {
    if (rider.grantPop) {
      const settlement = getOwnedSettlement(G, tile.id, playerID);

      if (settlement) {
        const granted = Math.min(rider.amount, settlementRoom(G, settlement));
        settlement.pops[rider.grantPop] += granted;
        if (granted > 0)
          addLog(
            G,
            `${rider.label}: ${granted} ${formatPopName(rider.grantPop, granted)} ${granted === 1 ? "sails" : "sail"} with the colonists.`,
          );
      }
    }
  }
}

export function upgradeColonyToCity(
  G: HegemonyState,
  playerID: PlayerId,
  tileId: string,
): MoveResult {
  const status = getUpgradeColonyToCityStatus(G, playerID, tileId);
  const tile = getTile(G, tileId);
  const settlement = tile?.settlements.find(
    (candidate) => candidate.owner === playerID && candidate.kind === "colony",
  );

  if (!tile || !settlement || !status.can) {
    return invalid(...status.reasons);
  }

  payCost(G.players[playerID].resources, status.cost ?? G.ruleset.actionCosts.upgradeColonyToCity);
  // An upgrade spends Master builder's discount, as a building does.
  G.players[playerID].buildDiscount = {};
  const displaced = tile.settlements.filter(
    (candidate) => candidate.owner !== playerID && candidate.kind === "colony",
  );
  const displacedPlayers = displaced.map((candidate) => candidate.owner);
  tile.settlements = tile.settlements.filter((candidate) => candidate.owner === playerID);
  settlement.kind = "city";
  for (const effect of getStandingEffects(G, playerID))
    if (effect.type === "onUpgradeCity" && settlementRoom(G, settlement) > 0)
      settlement.pops[effect.grantPop] += 1;

  for (const displacedPlayer of displacedPlayers) {
    G.players[displacedPlayer].settlements = G.players[displacedPlayer].settlements.filter(
      (id) => id !== tile.id,
    );
  }

  const displacementText =
    displacedPlayers.length > 0
      ? ` ${displacedPlayers.map((id) => getPlayerName(G, id)).join(", ")} lost a shared colony.`
      : "";
  addLog(
    G,
    `${getPlayerName(G, playerID)} upgraded a colony to a city at ${formatTileLabel(G, tile.id)}.${displacementText}`,
    playerID,
  );
  // A colony driven off takes its buildings with it, a Port among them.
  for (const colony of displaced) releaseLuxuriesAfterPortLoss(G, colony.owner, tile.id);
  return MOVE_OK;
}

function addColony(
  G: HegemonyState,
  playerID: PlayerId,
  tile: HexTile,
  pops: Pops,
  settlementId = allocateEntityId(G, "settlement"),
) {
  const settlement = {
    id: settlementId,
    tileId: tile.id,
    owner: playerID,
    kind: "colony" as const,
    buildings: [],
    pops: clonePops(pops),
  };
  tile.settlements.push(settlement);
  G.players[playerID].settlements.push(tile.id);
  addLog(
    G,
    `${getPlayerName(G, playerID)} founded a colony at ${formatTileLabel(G, tile.id)} with ${formatPops(pops)}.`,
    playerID,
  );
  return settlement;
}

export function collectIncome(
  G: HegemonyState,
  playerID: PlayerId,
  mode: "manual" | "automatic" = "manual",
): MoveResult {
  const player = G.players[playerID];

  // Income belongs to turn start; a committed turn awaiting its riot cannot collect.
  if (player.collectedThisTurn || pendingDecisionReasons(G).length > 0) {
    return invalid();
  }

  // Stratokles's General Strike: the work stops. The turn still passes — the strike
  // costs exactly the income, not the tempo — and the counter burns down here rather
  // than in the turn-end unrest check.
  if (player.incomeSuppressedTurns > 0) {
    player.incomeSuppressedTurns -= 1;
    player.collectedThisTurn = true;
    addLog(G, `${getPlayerName(G, playerID)} collects nothing — the city is on strike.`, playerID);
    // A strike stops the work, not the seat's deals.
    settleDealsAtIncome(G, playerID);
    drawPlayerEvent(G, playerID);
    return MOVE_OK;
  }

  // What the realm makes; its deals settle after, from what it then holds.
  const income = summarizeIncome(
    calculateIncomeBreakdown(G, playerID).filter((line) => !line.dealId),
  );
  const beforeIncome = cloneResources(player.resources);
  // Food may go below zero here: the seat has its turn to cover it before hunger.
  applyIncome(player.resources, income, G.ruleset.economy.stockpileFloors);
  const appliedIncome = diffResources(player.resources, beforeIncome);
  player.collectedThisTurn = true;
  addLog(
    G,
    `${getPlayerName(G, playerID)} ${mode === "automatic" ? "automatically collected" : "collected"} income (${formatRuleResourceDelta(appliedIncome)}).`,
    playerID,
  );
  settleDealsAtIncome(G, playerID);

  drawPlayerEvent(G, playerID);
  return MOVE_OK;
}

export function buildBuilding(
  G: HegemonyState,
  playerID: PlayerId,
  tileId: string,
  buildingId: BuildingId,
  claimVertexId?: string,
): MoveResult {
  const tile = getTile(G, tileId);
  const building = getBuildings(G.definition.content).find(
    (candidate) => candidate.id === buildingId,
  );
  const settlement = tile?.settlements.find((candidate) => candidate.owner === playerID);
  const status = getBuildBuildingStatus(G, playerID, tileId, buildingId, claimVertexId);

  if (!tile || !building || !settlement || !status.can) {
    return invalid(...status.reasons);
  }

  // A new Port claims an unclaimed good beside it (rules.md, Luxury goods). Resolve
  // WHICH good before paying anything: with two reachable, the choice is the player's —
  // a typed command field, never a default the engine guesses. With none left to claim,
  // legality has already allowed it under the Port rule: it stands as a backup, or as a
  // way to take a good in trade.
  let claim = null;
  if (building.claimsLuxury) {
    const claimable = claimableLuxuriesAt(G, tileId);
    claim =
      claimVertexId === undefined
        ? claimable.length === 1
          ? claimable[0]
          : null
        : (claimable.find((asset) => asset.vertexId === claimVertexId) ?? null);

    if (!claim && claimable.length > 0) {
      return invalid("Choose which luxury good this Port claims.");
    }
  }

  payCost(G.players[playerID].resources, status.cost ?? building.cost);
  G.players[playerID].buildDiscount = {};
  settlement.buildings.push(building.id);

  if (claim) {
    // First Port wins: legality already proved the good unclaimed, and the claim
    // travels the same ownership seam player trade will use.
    const transferred = transferLuxury(G, claim.id, playerID);
    if (!transferred.ok) {
      return transferred;
    }
    claim.claimedAtSettlementId = settlement.id;
    const good = getLuxuryGood(G.definition.content, claim.goodId);
    addLog(
      G,
      `${getPlayerName(G, playerID)} built ${building.name} and claimed ${good?.name ?? claim.goodId}.`,
      playerID,
    );
    return MOVE_OK;
  }

  addLog(G, `${getPlayerName(G, playerID)} built ${building.name}.`, playerID);
  return MOVE_OK;
}

export function growPop(
  G: HegemonyState,
  playerID: PlayerId,
  tileId: string,
  pop: PopType,
): MoveResult {
  const status = getGrowPopStatus(G, playerID, tileId, pop);
  const tile = getTile(G, tileId);
  const settlement = getOwnedSettlement(G, tileId, playerID);

  if (!tile || !settlement || !status.can || !status.cost) {
    return invalid(...status.reasons);
  }

  payCost(G.players[playerID].resources, status.cost);
  settlement.pops[pop] += 1;
  markSettlementGrown(G, playerID, tileId);
  addLog(
    G,
    `${getPlayerName(G, playerID)} grew 1 ${formatPopName(pop, 1)} in ${formatTileLabel(G, tileId)}.`,
    playerID,
  );
  return MOVE_OK;
}

export function movePops(
  G: HegemonyState,
  playerID: PlayerId,
  sourceTileId: string,
  targetTileId: string,
  pops: Pops,
): MoveResult {
  const status = getMovePopsStatus(G, playerID, sourceTileId, targetTileId, pops);

  if (!status.can) {
    return invalid(...status.reasons);
  }

  const moved = schedulePopulationTransfer(G, playerID, sourceTileId, targetTileId, pops);

  if (moved.ok) {
    payCost(G.players[playerID].resources, status.cost ?? {});
    G.players[playerID].moveUsedThisTurn = true;
  }

  return moved;
}

/** Traded pops that have worked this year, bound for a seat whose income this year is
 *  still to come: they land after it, so they make nothing and eat nothing twice. */
export function landsAfterIncome(G: HegemonyState, transfer: PopulationTransfer): boolean {
  return transfer.workedYear === G.year && !G.players[transfer.owner].collectedThisTurn;
}

/** Land the seat's pops on the move. A turn opens with two calls: before its income,
 *  which leaves the pops that land after it, and once the income is collected. */
export function resolveArrivingPops(G: HegemonyState, playerID: PlayerId) {
  const arrivals = G.transfers.filter(
    (transfer) => transfer.owner === playerID && !landsAfterIncome(G, transfer),
  );

  if (arrivals.length === 0) {
    return;
  }

  G.transfers = G.transfers.filter((transfer) => !arrivals.includes(transfer));

  for (const transfer of arrivals) {
    const target = getSettlementById(G, transfer.toSettlementId);

    if (target?.owner === playerID) {
      addPops(target.pops, transfer.pops);
      addLog(
        G,
        `${getPlayerName(G, playerID)}'s ${formatPops(transfer.pops)} arrived at ${formatTileLabel(G, transfer.toTileId)}` +
          (transfer.workedYear === G.year
            ? `, after the income: ${totalPops(transfer.pops) === 1 ? "it" : "they"} worked this year for ${getPlayerName(G, transfer.giver!)}.`
            : "."),
        playerID,
      );
      continue;
    }

    const source = getSettlementById(G, transfer.fromSettlementId);

    if (source?.owner === playerID) {
      addPops(source.pops, transfer.pops);
      addLog(
        G,
        `${getPlayerName(G, playerID)}'s ${formatPops(transfer.pops)} returned to ${formatTileLabel(G, transfer.fromTileId)}.`,
        playerID,
      );
    }
  }
}

function schedulePopulationTransfer(
  G: HegemonyState,
  playerID: PlayerId,
  sourceTileId: string,
  targetTileId: string,
  pops: Pops,
  requireTarget = true,
  targetSettlementId?: string,
): MoveResult {
  const sourceSettlement = getOwnedSettlement(G, sourceTileId, playerID);
  const targetSettlement = getOwnedSettlement(G, targetTileId, playerID);

  if (!sourceSettlement || (requireTarget && !targetSettlement) || !isPositivePopSelection(pops)) {
    return invalid();
  }

  if (!hasPops(sourceSettlement.pops, pops)) {
    return invalid();
  }

  subtractPops(sourceSettlement.pops, pops);
  G.transfers.push({
    id: allocateEntityId(G, "transfer"),
    owner: playerID,
    fromSettlementId: sourceSettlement.id,
    toSettlementId: targetSettlement?.id ?? targetSettlementId ?? "",
    fromTileId: sourceTileId,
    toTileId: targetTileId,
    pops: clonePops(pops),
  });

  if (requireTarget) {
    addLog(
      G,
      `${getPlayerName(G, playerID)} moved ${formatPops(pops)} from ${formatTileLabel(G, sourceTileId)} to ${formatTileLabel(G, targetTileId)}.`,
      playerID,
    );
  }

  return MOVE_OK;
}
