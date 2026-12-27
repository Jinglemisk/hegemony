import { POLITICIANS } from "../game/assembly/deck";
import { formatPopName, formatPops } from "../game/core/format";
import { getOwnedSettlement, getTile } from "../game/core/query";
import type { GameCommand } from "../game/legalMoves";
import type { HegemonyState, HexTile, PlayerId, PopType, SettlementKind } from "../game/types";
import { titleChanges, titleHolders } from "../game/victory";
import { BUILDING_RASTERS, IDEA_RASTERS, POP_RASTERS, RESOURCE_RASTERS } from "./iconRegistry";
import { namePlaces, settlementNameOf } from "./settlementNames";

/**
 * Plain-language narration for setup placements and rival bot beats. Every sentence uses
 * the canonical game vocabulary so `<Prose links={false}>` automatically inserts each
 * term's painted icon (Metropolis, City, Colony, Wood, Food, Stone, Hill, buildings,
 * classes, titles, National Ideas).
 */

export type SetupPlacementSummary = {
  seat: PlayerId;
  playerName: string;
  kind: SettlementKind;
  tileId: string;
  tileSlots: number;
  tileYield: string;
  /** e.g. "John placed a Metropolis on the tile 5 wood" */
  sentence: string;
};

export type BotDeed = {
  actor: PlayerId;
  actorName: string;
  /** Short banner kicker, e.g. "Nikos’s turn" or "Nikos · Assembly". */
  kicker: string;
  /** Live deed sentence passed through `<Prose links={false}>`. */
  sentence: string;
  /** Painted raster path for the deed's subject. */
  icon: string;
  /** True for high-impact beats (raids, Fate cards, colonies, upgrades, title grabs). */
  major: boolean;
};

const PROMOTE_TO: Partial<Record<PopType, PopType>> = {
  slaves: "freemen",
  freemen: "citizens",
};

const DEMOTE_TO: Partial<Record<PopType, PopType>> = {
  citizens: "freemen",
  freemen: "slaves",
};

function titleCase(word: string): string {
  return word.length ? `${word.charAt(0).toUpperCase()}${word.slice(1).toLowerCase()}` : word;
}

function polisName(G: HegemonyState, owner: PlayerId, tileId: string): string {
  const settlement = getOwnedSettlement(G, tileId, owner);
  if (!settlement) {
    const tile = getTile(G, tileId);
    return tile ? describeTileForBanner(tile) : tileId;
  }
  return titleCase(settlementNameOf(G.board.tiles, settlement.id));
}

/** A tile as its map badge reads it: "5 wood", "4 food", "3 stone", or "4 hill". */
export function describeTileForBanner(
  tile: Pick<HexTile, "slots" | "resource" | "terrain">,
): string {
  const yieldWord = tile.resource ? tile.resource.type : tile.terrain;
  return `${tile.slots} ${yieldWord}`;
}

function placementPhrase(kind: SettlementKind): string {
  switch (kind) {
    case "capital":
      return "a Metropolis";
    case "city":
      return "a second City";
    case "colony":
      return "a Colony";
  }
}

/** Build the adaptive placement sentence: "John placed a Metropolis on the tile 5 wood". */
export function formatSetupPlacementSentence(
  playerName: string,
  kind: SettlementKind,
  tile: Pick<HexTile, "slots" | "resource" | "terrain">,
): string {
  return `${playerName} placed ${placementPhrase(kind)} on the tile ${describeTileForBanner(tile)}`;
}

function entityNumber(id: string): number {
  const match = /-(\d+)$/.exec(id);
  return match ? Number(match[1]) : 0;
}

/** The most recently placed settlement on the board, derived purely from state `G`. */
export function latestSetupPlacement(G: HegemonyState): SetupPlacementSummary | null {
  let newest: { tile: HexTile; settlement: HexTile["settlements"][number]; seq: number } | null =
    null;

  for (const tile of G.board.tiles) {
    for (const settlement of tile.settlements) {
      const seq = entityNumber(settlement.id);
      if (!newest || seq > newest.seq) {
        newest = { tile, settlement, seq };
      }
    }
  }

  if (!newest) return null;

  const { tile, settlement } = newest;
  const seat = settlement.owner;
  const player = G.players[seat];
  const roundIndex = player.settlements.indexOf(tile.id);
  const setupKind = roundIndex >= 0 ? G.ruleset.setup[roundIndex] : undefined;
  const kind: SettlementKind =
    setupKind ?? (settlement.kind === "colony" ? "colony" : roundIndex === 0 ? "capital" : "city");
  const tileYield = tile.resource ? tile.resource.type : tile.terrain;

  return {
    seat,
    playerName: player.name,
    kind,
    tileId: tile.id,
    tileSlots: tile.slots,
    tileYield,
    sentence: formatSetupPlacementSentence(player.name, kind, tile),
  };
}

/** Instructional prompt while a human seat chooses where to place a starting settlement. */
export function setupPromptSentence(
  phase: "setupCapital" | "setupCity" | "setupColony",
  playerName: string,
  multiHuman: boolean,
): string {
  const lead = multiHuman ? `${playerName}: place your` : "Place your";
  switch (phase) {
    case "setupCapital":
      return `${lead} Metropolis — not adjacent to another City`;
    case "setupCity":
      return `${lead} second City — not adjacent to another City`;
    case "setupColony":
      return `${lead} founding Colony — coast or beside Metropolis`;
  }
}

/** Waiting line when a bot seat is about to place the very first settlement. */
export function setupWaitingSentence(
  phase: "setupCapital" | "setupCity" | "setupColony",
  playerName: string,
): string {
  switch (phase) {
    case "setupCapital":
      return `${playerName} is placing a Metropolis…`;
    case "setupCity":
      return `${playerName} is placing a second City…`;
    case "setupColony":
      return `${playerName} is placing a Colony…`;
  }
}

/** Narrate one bot step for the live AI-turn banner. */
export function describeBotDeed(
  prevG: HegemonyState,
  nextG: HegemonyState,
  actor: PlayerId,
  command: GameCommand,
): BotDeed {
  const actorName = nextG.players[actor].name;
  const addedLogs = nextG.log.slice(prevG.log.length);
  const claimed =
    prevG.phase === "gameplay"
      ? titleChanges(nextG, titleHolders(prevG)).find((change) => change.to === actor)
      : undefined;
  const withTitle = (sentence: string) =>
    claimed ? `${sentence} · Claimed ${claimed.card.name}` : sentence;

  const isAssembly = Boolean(prevG.assembly || nextG.assembly);
  const baseKicker =
    command.type === "tradeAnswer"
      ? `${actorName} · Answering trade`
      : isAssembly
        ? `${actorName} · Assembly`
        : `${actorName}’s turn`;

  switch (command.type) {
    case "placeCapital":
    case "placeCity":
    case "placeColony": {
      const kind: SettlementKind =
        command.type === "placeCapital"
          ? "capital"
          : command.type === "placeCity"
            ? "city"
            : "colony";
      const tile = getTile(nextG, command.tileId);
      return {
        actor,
        actorName,
        kicker: `${actorName} · Opening setup`,
        sentence: tile
          ? formatSetupPlacementSentence(actorName, kind, tile)
          : `${actorName} placed ${placementPhrase(kind)}`,
        icon: `settlements/${kind}`,
        major: true,
      };
    }

    case "resolveEvent": {
      const card = prevG.pendingPlayerEvent?.card;
      const cardName = card?.name ?? "Fate card";
      if (command.decline) {
        return {
          actor,
          actorName,
          kicker: baseKicker,
          sentence: `Declined ${cardName}`,
          icon: "events/year",
          major: false,
        };
      }
      const momentEntry = [...addedLogs]
        .reverse()
        .find((entry) => entry.moment?.kind === "playerEvent");
      const change =
        momentEntry?.moment?.kind === "playerEvent" && momentEntry.moment.change
          ? namePlaces(nextG.board.tiles, momentEntry.moment.change, actor)
          : null;
      return {
        actor,
        actorName,
        kicker: `${actorName} · Fate card`,
        sentence: withTitle(change ? `${cardName}: ${change}` : `Resolved ${cardName}`),
        icon: "events/year",
        major: true,
      };
    }

    case "foundColony": {
      const tile = getTile(nextG, command.tileId);
      const place = polisName(nextG, actor, command.tileId);
      const onTile = tile ? ` on the tile ${describeTileForBanner(tile)}` : "";
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle(`Founded Colony ${place}${onTile}`),
        icon: "settlements/colony",
        major: true,
      };
    }

    case "upgradeColonyToCity": {
      const place = polisName(nextG, actor, command.tileId);
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle(`Upgraded ${place} to a City`),
        icon: "settlements/city",
        major: true,
      };
    }

    case "buildBuilding": {
      const building = nextG.definition.content.buildings.find((b) => b.id === command.buildingId);
      const name = building?.name ?? command.buildingId;
      const place = polisName(nextG, actor, command.tileId);
      const luxury = command.claimVertexId
        ? nextG.board.luxuries.find((asset) => asset.vertexId === command.claimVertexId)
        : undefined;
      const good = luxury
        ? nextG.definition.content.luxuryGoods.find((g) => g.id === luxury.goodId)
        : undefined;
      const suffix = good ? ` and claimed ${good.name}` : "";
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle(`Built a ${name} in ${place}${suffix}`),
        icon: BUILDING_RASTERS[command.buildingId],
        major: Boolean(claimed || good),
      };
    }

    case "growPop": {
      const place = polisName(nextG, actor, command.tileId);
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle(`Grew a ${formatPopName(command.pop, 1)} in ${place}`),
        icon: POP_RASTERS[command.pop],
        major: Boolean(claimed),
      };
    }

    case "movePops": {
      const from = polisName(prevG, actor, command.sourceTileId);
      const to = polisName(nextG, actor, command.targetTileId);
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle(`Moved ${formatPops(command.pops)} from ${from} to ${to}`),
        icon: "pops/crowd",
        major: Boolean(claimed),
      };
    }

    case "promotePop": {
      const place = polisName(nextG, actor, command.tileId);
      const to = PROMOTE_TO[command.from];
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle(
          to
            ? `Promoted a ${formatPopName(command.from, 1)} to ${formatPopName(to, 1)} in ${place}`
            : `Promoted a pop in ${place}`,
        ),
        icon: "pops/promote",
        major: Boolean(claimed),
      };
    }

    case "demotePop": {
      const place = polisName(nextG, actor, command.tileId);
      const to = DEMOTE_TO[command.from];
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle(
          to
            ? `Demoted a ${formatPopName(command.from, 1)} to ${formatPopName(to, 1)} in ${place}`
            : `Demoted a pop in ${place}`,
        ),
        icon: "pops/demote",
        major: Boolean(claimed),
      };
    }

    case "bankSell":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle(`Sold ${command.material} to the bank for gold`),
        icon: RESOURCE_RASTERS[command.material],
        major: Boolean(claimed),
      };

    case "bankBuy":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle(`Bought ${command.material} from the bank`),
        icon: RESOURCE_RASTERS[command.material],
        major: Boolean(claimed),
      };

    case "dole":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle("Took the Dole for food"),
        icon: "unrest/bread-dole",
        major: Boolean(claimed),
      };

    case "civicCalm":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle("Bought Calm for the realm"),
        icon: "unrest/calm-verb",
        major: Boolean(claimed),
      };

    case "pickIdea":
    case "buyIdea": {
      const idea = nextG.definition.content.nationalIdeas.find((i) => i.id === command.ideaId);
      const verb = command.type === "pickIdea" ? "Drafted" : "Bought";
      return {
        actor,
        actorName,
        kicker: command.type === "pickIdea" ? `${actorName} · National Idea` : baseKicker,
        sentence: withTitle(`${verb} ${idea?.name ?? command.ideaId}`),
        icon: IDEA_RASTERS[command.ideaId],
        major: true,
      };
    }

    case "buyDevCard": {
      const momentEntry = [...addedLogs]
        .reverse()
        .find((entry) => entry.moment?.kind === "devCard");
      const devMoment = momentEntry?.moment?.kind === "devCard" ? momentEntry.moment : null;
      if (devMoment) {
        const card = nextG.definition.content.devCards.find(
          (entry) => entry.id === devMoment.cardId,
        );
        const outcome = namePlaces(nextG.board.tiles, devMoment.outcome, actor);
        return {
          actor,
          actorName,
          kicker: baseKicker,
          sentence: withTitle(`Drew ${card?.name ?? devMoment.cardId}: ${outcome}`),
          icon: "events/convoy",
          major: true,
        };
      }
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle("Bought a development card"),
        icon: "events/convoy",
        major: Boolean(claimed),
      };
    }

    case "playDevCard": {
      const momentEntry = [...addedLogs]
        .reverse()
        .find((entry) => entry.moment?.kind === "devCard");
      const cardId =
        momentEntry?.moment?.kind === "devCard"
          ? momentEntry.moment.cardId
          : command.card.split("#")[0];
      const card = nextG.definition.content.devCards.find((entry) => entry.id === cardId);
      const targetName = command.target ? nextG.players[command.target].name : null;
      const outcome =
        momentEntry?.moment?.kind === "devCard"
          ? namePlaces(nextG.board.tiles, momentEntry.moment.outcome, actor)
          : null;
      const on = targetName ? ` on ${targetName}` : "";
      const detail = outcome ? `: ${outcome}` : "";
      return {
        actor,
        actorName,
        kicker: targetName ? `${actorName} · Rival card` : baseKicker,
        sentence: withTitle(`Played ${card?.name ?? cardId}${on}${detail}`),
        icon: cardId === "agitators" ? "unrest/unrest" : "events/convoy",
        major: true,
      };
    }

    case "resolveHunger": {
      const count = command.leave.length;
      return {
        actor,
        actorName,
        kicker: `${actorName} · Hunger`,
        sentence: `Lost ${count} ${count === 1 ? "pop" : "pops"} to hunger`,
        icon: "unrest/starvation",
        major: true,
      };
    }

    case "buyRiotInsurance": {
      const opt = nextG.definition.content.riotTable.insurance?.find(
        (entry) => entry.id === command.optionId,
      );
      return {
        actor,
        actorName,
        kicker: `${actorName} · Riot`,
        sentence: `Bought ${opt?.label ?? "riot insurance"}`,
        icon: "unrest/riot",
        major: false,
      };
    }

    case "resolveRiot": {
      const momentEntry = [...addedLogs].reverse().find((entry) => entry.moment?.kind === "riot");
      const label =
        momentEntry?.moment?.kind === "riot"
          ? `Rolled ${momentEntry.moment.modified}: ${momentEntry.moment.rowLabel}`
          : "Rolled on the riot table";
      return {
        actor,
        actorName,
        kicker: `${actorName} · Riot`,
        sentence: label,
        icon: "unrest/riot",
        major: true,
      };
    }

    case "resolveRiotPop":
      return {
        actor,
        actorName,
        kicker: `${actorName} · Riot`,
        sentence:
          command.pay === "card" ? "Discarded a card in place of a pop" : "Lost a pop in the riot",
        icon: "unrest/riot",
        major: false,
      };

    case "tradeOffer": {
      const target =
        command.to.length === 0 || command.to.length > 1
          ? "the table"
          : nextG.players[command.to[0]].name;
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: `Offered a trade to ${target}`,
        icon: "market/handshake",
        major: false,
      };
    }

    case "tradeAnswer":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence:
          command.answer.kind === "accept"
            ? "Accepted the trade offer"
            : command.answer.kind === "counter"
              ? "Countered the trade offer"
              : "Declined the trade offer",
        icon: "market/handshake",
        major: command.answer.kind === "accept",
      };

    case "tradeSettle":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: `Settled a trade with ${nextG.players[command.partner].name}`,
        icon: "market/handshake",
        major: true,
      };

    case "tradeWithdraw":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: "Withdrew a trade offer",
        icon: "market/handshake",
        major: false,
      };

    case "dealEnd":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: "Ended a standing trade deal",
        icon: "market/handshake",
        major: false,
      };

    case "dealShortfall":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: command.keep ? "Kept a short trade deal" : "Broke off a short trade deal",
        icon: "market/handshake",
        major: false,
      };

    case "assemblyDraw": {
      const pol = POLITICIANS.find((entry) => entry.id === command.politician);
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: `Drew a resolution from ${pol?.name ?? command.politician}`,
        icon: "assembly/agora",
        major: false,
      };
    }

    case "assemblyDiscardHeld":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: "Discarded a held resolution",
        icon: "assembly/agora",
        major: false,
      };

    case "assemblyPropose":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: "Sealed a resolution for the Assembly",
        icon: "assembly/law",
        major: false,
      };

    case "assemblyProposeRepeal": {
      const law = nextG.definition.content.resolutions.find((r) => r.id === command.cardId);
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: `Proposed to repeal ${law?.name ?? "a standing Law"}`,
        icon: "assembly/repeal",
        major: false,
      };
    }

    case "assemblyPass":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: "Held their peace in the Assembly",
        icon: "assembly/agora",
        major: false,
      };

    case "assemblyBribe":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: `Bought a vote with ${command.payment}`,
        icon: "assembly/vote",
        major: false,
      };

    case "assemblyVote":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: `Voted ${command.yea ? "Yea" : "Nay"}`,
        icon: "assembly/vote",
        major: false,
      };

    case "assemblyReady":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: "Ready for the ballots",
        icon: "assembly/agora",
        major: false,
      };

    case "assemblyClose":
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: "Closed the Assembly sitting",
        icon: "assembly/agora",
        major: false,
      };

    case "endTurn": {
      const revoltEntry = [...addedLogs].reverse().find((entry) => entry.moment?.kind === "revolt");
      if (revoltEntry?.moment?.kind === "revolt") {
        const gone = revoltEntry.moment.left.length;
        return {
          actor,
          actorName,
          kicker: `${actorName} · Revolt`,
          sentence: gone
            ? `Revolt: ${gone} of ${revoltEntry.moment.slaves} slaves walked away`
            : "Revolt: Unrest tokens cleared",
          icon: "unrest/revolt",
          major: true,
        };
      }
      const freeEntry = [...addedLogs].reverse().find((entry) => entry.moment?.kind === "freeCard");
      if (freeEntry?.moment?.kind === "freeCard") {
        return {
          actor,
          actorName,
          kicker: baseKicker,
          sentence: withTitle("Drew a free development card"),
          icon: "events/convoy",
          major: true,
        };
      }
      return {
        actor,
        actorName,
        kicker: baseKicker,
        sentence: withTitle("Ended turn"),
        icon: "events/end-turn",
        major: Boolean(claimed),
      };
    }
  }
}
