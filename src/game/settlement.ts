import { standingSlotBonus, occupiedBuildingSlots, colonyPieceBonus } from "./ideaRules";
import { colonyLimitDelta, effectiveRuleset, lawSlaveResource } from "./assembly/laws";
import { areNeighbours, hexDistance, isCoastalTile } from "./mapTopology";
import type {
  HegemonyState,
  HexTile,
  PlayerId,
  PopType,
  Pops,
  Settlement,
  MaterialResource,
} from "./types";
import { capitalize } from "./core/format";
import { EMPTY_POPS, addPops, clonePops, totalPops } from "./core/pops";
import { getOwnedSettlement, getTile } from "./core/query";
import type { ActionStatus } from "./core/results";

/** The kind's capacity, for previews of a settlement that does not exist yet. */
export function settlementPopCapacity(kind: Settlement["kind"], G: HegemonyState) {
  return effectiveRuleset(G).settlements[kind].popCapacity;
}

/** A settlement's pop capacity: its kind's, and nothing raises it. A capacity cut
 *  blocks new arrivals; it never penalizes existing pops. */
export function settlementCapacity(settlement: Settlement, G: HegemonyState) {
  return settlementPopCapacity(settlement.kind, G);
}

export function playerPopulationTotals(G: HegemonyState, playerID: PlayerId) {
  return G.players[playerID].settlements.reduce(
    (totals, tileId) => {
      const tile = getTile(G, tileId);
      const settlement = tile?.settlements.find((candidate) => candidate.owner === playerID);

      if (!settlement) {
        return totals;
      }

      totals.pops += totalPops(settlement.pops);
      totals.capacity += settlementCapacity(settlement, G);
      return totals;
    },
    { pops: 0, capacity: 0 },
  );
}

/**
 * The tile slots this settlement holds. A settlement alone on its tile holds them all;
 * colonies sharing a tile split them, and the colony founded first takes the odd one.
 */
export function settlementSlots(tile: HexTile, settlement: Settlement, G: HegemonyState) {
  const slots = Math.max(
    occupiedBuildingSlots(G, settlement),
    tile.slots + standingSlotBonus(G, settlement),
  );
  const sharers = tile.settlements.length;

  if (sharers <= 1) {
    return slots;
  }

  const index = tile.settlements.findIndex((candidate) => candidate.id === settlement.id);
  const share = Math.floor(slots / sharers);

  return index >= 0 && index < slots % sharers ? share + 1 : share;
}

/** Slots left for slaves to work: every building takes one. */
export function settlementOpenSlots(tile: HexTile, settlement: Settlement, G: HegemonyState) {
  return Math.max(0, settlementSlots(tile, settlement, G) - occupiedBuildingSlots(G, settlement));
}

/**
 * Slaves holding an open slot, each making 1 of the tile's resource. The rest sit
 * idle. The engine assigns them; nobody picks which slave works. On terrain with no
 * resource (hills) no slave works.
 */
/** The actual resource of the working-slave column, after standing rules. */
export function settlementSlaveResource(tile: HexTile, G: HegemonyState): MaterialResource | null {
  return lawSlaveResource(G) ?? tile.resource?.type ?? null;
}

export function settlementWorkingSlaves(tile: HexTile, settlement: Settlement, G: HegemonyState) {
  return settlementSlaveResource(tile, G)
    ? Math.min(settlement.pops.slaves, settlementOpenSlots(tile, settlement, G))
    : 0;
}

export function settlementIdleSlaves(tile: HexTile, settlement: Settlement, G: HegemonyState) {
  return settlement.pops.slaves - settlementWorkingSlaves(tile, settlement, G);
}

/** Slots neither built on nor worked: room for a slave or a building. */
export function settlementUnworkedSlots(tile: HexTile, settlement: Settlement, G: HegemonyState) {
  return settlementOpenSlots(tile, settlement, G) - settlementWorkingSlaves(tile, settlement, G);
}

export function settlementIncomeSource(tile: HexTile, settlement: Settlement) {
  return `${capitalize(settlement.kind)} on ${tile.terrain} ${tile.id}`;
}

/**
 * The pieces a player has standing against their supply. Setup's colonies use colony
 * pieces. The capital is its own piece, so the cities setup places are not counted.
 */
export function playerPieces(G: HegemonyState, playerID: PlayerId) {
  const kinds = G.players[playerID].settlements.flatMap(
    (tileId) => getOwnedSettlement(G, tileId, playerID)?.kind ?? [],
  );
  const colonies = kinds.filter((kind) => kind === "colony").length;
  const setupCities = G.ruleset.setup.filter((kind) => kind !== "colony").length;
  const cities = Math.max(0, kinds.length - colonies - setupCities);

  const colonySupply = G.ruleset.pieces.colonies + colonyPieceBonus(G, playerID);
  const colonyLimit = Math.max(0, colonySupply + colonyLimitDelta(G, playerID));
  return {
    colonies,
    cities,
    colonySupply,
    colonyLimit,
    coloniesRemaining: Math.max(0, colonyLimit - colonies),
    citySupply: G.ruleset.pieces.cities,
    citiesRemaining: Math.max(0, G.ruleset.pieces.cities - cities),
  };
}

/** Pops on their way to a settlement, by class: they hold room there until they arrive. */
export function popsInTransitTo(G: HegemonyState, settlementId: string): Pops {
  const pops = clonePops(EMPTY_POPS);
  for (const transfer of G.transfers) {
    if (transfer.toSettlementId === settlementId) addPops(pops, transfer.pops);
  }
  return pops;
}

/** Room for more pops: capacity less the pops there and those on their way. */
export function settlementRoom(G: HegemonyState, settlement: Settlement) {
  return Math.max(
    0,
    settlementCapacity(settlement, G) -
      totalPops(settlement.pops) -
      totalPops(popsInTransitTo(G, settlement.id)),
  );
}

export function isAdjacentToCity(G: HegemonyState, tile: HexTile) {
  return G.board.tiles.some((candidate) => {
    if (hexDistance(candidate, tile) > G.ruleset.placement.cityExclusionRadius) {
      return false;
    }

    return candidate.settlements.some((settlement) => settlement.kind !== "colony");
  });
}

/** The tiles a player's settlements stand on. A pass over the board reads them once and
 *  hands them to {@link canPlaceColonyOnTile}. */
export function settledTiles(G: HegemonyState, playerID: PlayerId): HexTile[] {
  const tiles: HexTile[] = [];
  for (const tileId of G.players[playerID].settlements) {
    const tile = getTile(G, tileId);
    if (tile) tiles.push(tile);
  }
  return tiles;
}

/** Colony contiguity (roadmap-appendix D3): a new colony must border one of the
 *  player's settlements — colonies count as sources, so expansion chains. */
export function isContiguousForPlayer(
  G: HegemonyState,
  playerID: PlayerId,
  tile: HexTile,
  settled = settledTiles(G, playerID),
) {
  return settled.some((owned) => areNeighbours(owned, tile));
}

/** Whether the player holds any settlement on the island's shoreline — the gate for
 *  the coastal-leapfrog rule (sailing along the coast, roadmap-appendix Q13a). */
export function playerHoldsCoast(
  G: HegemonyState,
  playerID: PlayerId,
  settled = settledTiles(G, playerID),
) {
  return settled.some((owned) => isCoastalTile(owned, G.board.tiles));
}

/** Whether a sail reaches the tile under the ruleset's sea reach: within that many hexes
 *  of one of the player's coastal settlements. With no reach set, every shore does. */
function withinSeaReach(G: HegemonyState, settled: HexTile[], tile: HexTile) {
  const reach = G.ruleset.placement.seaReach;
  if (reach === null) return true;
  return settled.some(
    (owned) => isCoastalTile(owned, G.board.tiles) && hexDistance(owned, tile) <= reach,
  );
}

/**
 * Colony placement legality. `context` picks the geometry rule:
 * - "gameplay" (founding): border your realm, OR sail — a coastal target is legal
 *   while you hold any coastal settlement (leapfrog, Q13a).
 * - "setup" (the founding voyage, Q12): border your metropolis, OR any coastal tile —
 *   apoikiai were coastal foundations; no prior coastal holding required.
 * A sea reach (island hopping) holds either sail to that many hexes from the player's
 * coast, so an inland metropolis's founding colony must border it.
 */
export function canPlaceColonyOnTile(
  G: HegemonyState,
  playerID: PlayerId,
  tile: HexTile,
  context: "gameplay" | "setup" = "gameplay",
  settled?: HexTile[],
): ActionStatus {
  const status: ActionStatus = {
    can: false,
    reasons: [],
  };

  if (tile.terrain === "oracle") {
    status.reasons.push("The oracle cannot be settled.");
  }

  if (tile.settlements.some((settlement) => settlement.kind !== "colony")) {
    status.reasons.push("Tile already has a city.");
  }

  if (tile.settlements.some((settlement) => settlement.owner === playerID)) {
    status.reasons.push("You already have a settlement here.");
  }

  const most = G.ruleset.placement.maxColoniesPerTile;
  if (tile.settlements.length >= most) {
    status.reasons.push(
      most === 1
        ? "A tile holds one settlement on this board."
        : `A tile can hold at most ${most} colonies.`,
    );
  }

  const held = settled ?? settledTiles(G, playerID);
  if (G.ruleset.placement.colonyContiguity && held.length > 0) {
    const contiguous = isContiguousForPlayer(G, playerID, tile, held);
    const bySea =
      context === "setup"
        ? isCoastalTile(tile, G.board.tiles)
        : G.ruleset.placement.coastalLeapfrog &&
          isCoastalTile(tile, G.board.tiles) &&
          playerHoldsCoast(G, playerID, held);

    if (!contiguous && !bySea) {
      status.reasons.push(
        context === "setup"
          ? "The founding colony must border your metropolis or lie on the coast."
          : "Must border one of your settlements — or be a coastal tile while you hold the coast.",
      );
    } else if (!contiguous && !withinSeaReach(G, held, tile)) {
      const reach = G.ruleset.placement.seaReach;
      status.reasons.push(
        context === "setup"
          ? `The sea is too wide: the founding colony sails at most ${reach} hexes from a coastal metropolis.`
          : `The sea is too wide: sail at most ${reach} hexes from one of your coastal settlements.`,
      );
    }
  }

  status.can = status.reasons.length === 0;
  return status;
}

/**
 * Where a settlement on `tileId` would let the player found colonies, by itself: the
 * tiles {@link canPlaceColonyOnTile} accepts with that tile as the whole realm. The map
 * shows it while a placement is hovered, so it is the founding rule, not a copy of it.
 */
export function colonyReachFrom(
  G: HegemonyState,
  playerID: PlayerId,
  tileId: string,
  context: "gameplay" | "setup" = "gameplay",
): string[] {
  const from = G.board.tiles.find((tile) => tile.id === tileId);
  if (!from) return [];
  return G.board.tiles
    .filter(
      (tile) => tile.id !== tileId && canPlaceColonyOnTile(G, playerID, tile, context, [from]).can,
    )
    .map((tile) => tile.id);
}

export function playerHasMovablePop(G: HegemonyState, playerID: PlayerId) {
  return G.players[playerID].settlements.some((tileId) => {
    const settlement = getOwnedSettlement(G, tileId, playerID);

    return settlement ? totalPops(settlement.pops) > 0 : false;
  });
}

/** Pops of one class standing in the player's settlements: the ones hunger, a riot or
 *  a revolt can take. Rules that count the realm use `realmPops`, which adds those on
 *  the move. */
export function countPlayerPopType(G: HegemonyState, playerID: PlayerId, pop: PopType) {
  return G.players[playerID].settlements.reduce((count, tileId) => {
    const settlement = getOwnedSettlement(G, tileId, playerID);

    return count + (settlement?.pops[pop] ?? 0);
  }, 0);
}
