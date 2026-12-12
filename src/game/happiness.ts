import { getBuilding, getBuildings } from "./content";
import { pluralName } from "./core/format";
import { getOwnedSettlement, popsInTransit, realmPops, zeroedYearTerm } from "./core/query";
import { addLawHappiness, getLawHappinessContributions } from "./assembly/laws";
import { activeClaims, luxuryHappinessBonus } from "./luxury";
import type { HegemonyState, PlayerId, Settlement, UnrestTokenChange } from "./types";

/**
 * Happiness is a level: a number read off the board each turn and never stored.
 *
 *   level = Temples + 2 per luxury − half the slaves − Unrest tokens, +2 if calm
 *
 * A level of −3 this turn is −3 next turn if nothing on the board changes. The only
 * part that persists is the count of Unrest tokens on the player.
 *
 * Each standing Law that changes happiness contributes one extra line.
 */
export type HappinessContributionId = "temples" | "luxuries" | "slaves" | "tokens" | "calm" | "law";

export interface HappinessContribution {
  id: HappinessContributionId;
  amount: number;
  /** What a player counts to get the amount: "3 Temples", "5 slaves", a Law's name. */
  detail: string;
}

/** The happiness a settlement's buildings state: +1 for its Temple. */
export function settlementBuildingHappiness(G: HegemonyState, settlement: Settlement): number {
  return settlement.buildings.reduce(
    (sum, buildingId) =>
      sum +
      (getBuilding(G.definition.content, buildingId)?.effects ?? []).reduce(
        (effectSum, effect) =>
          effect.type === "happiness" ? effectSum + effect.amount : effectSum,
        0,
      ),
    0,
  );
}

/** Every two slaves in the realm cost 1 happiness; an odd slave costs nothing. The
 *  realm's slaves include those on the move. */
export function slaveUnhappiness(G: HegemonyState, slaves: number): number {
  const per = G.ruleset.economy.slavesPerUnhappiness;

  return per > 0 ? Math.floor(slaves / per) : 0;
}

/** The numbers behind a realm's level, in the order a player reads its terms. */
function levelTerms(G: HegemonyState, playerID: PlayerId) {
  const player = G.players[playerID];
  let temples = 0;
  for (const tileId of player.settlements) {
    const settlement = getOwnedSettlement(G, tileId, playerID);
    if (settlement) temples += settlementBuildingHappiness(G, settlement);
  }
  // A slave on the move is still in the realm, so a move cannot take it off the count.
  const { slaves } = realmPops(G, playerID);
  return {
    temples,
    luxuries: luxuryHappinessBonus(G, playerID),
    slaves,
    slaveLoss: -slaveUnhappiness(G, slaves),
    tokens: -player.unrestTokens,
    calm: player.calmUsesThisTurn * G.ruleset.civicCalm.happiness,
  };
}

/** Every term of a realm's level, zero ones included, in the order a player reads
 *  them. The level is their sum. */
export function happinessContributions(
  G: HegemonyState,
  playerID: PlayerId,
): HappinessContribution[] {
  const player = G.players[playerID];
  const terms = levelTerms(G, playerID);
  const moving = popsInTransit(G, playerID).slaves;
  // The term is named for the buildings that state happiness: "Temples".
  const happinessBuildings = getBuildings(G.definition.content)
    .filter((building) => building.effects.some((effect) => effect.type === "happiness"))
    .map((building) => pluralName(building.name))
    .join(", ");
  const goods = activeClaims(G, playerID).length;
  const blockade = zeroedYearTerm(G) === "luxuryHappiness" ? G.activeYearCard?.name : null;

  return [
    { id: "temples", amount: terms.temples, detail: happinessBuildings },
    {
      id: "luxuries",
      amount: terms.luxuries,
      detail:
        `${goods} ${goods === 1 ? "luxury" : "luxuries"}` +
        (blockade ? `, none counted this year (${blockade})` : ""),
    },
    {
      id: "slaves",
      amount: terms.slaveLoss,
      detail: `${terms.slaves} slaves` + (moving ? ` (${moving} on the move)` : ""),
    },
    {
      id: "tokens",
      amount: terms.tokens,
      detail: `${player.unrestTokens} Unrest ${player.unrestTokens === 1 ? "token" : "tokens"}`,
    },
    { id: "calm", amount: terms.calm, detail: "Calm bought this year" },
    ...getLawHappinessContributions(G, playerID).map((law): HappinessContribution => ({
      id: "law",
      amount: law.amount,
      detail: law.label,
    })),
  ];
}

/** The terms summed as {@link happinessContributions} lists them, without their wording:
 *  the bots read the level thousands of times a move. */
function sumLevel(G: HegemonyState, playerID: PlayerId, withCalm: boolean): number {
  const terms = levelTerms(G, playerID);
  let level = 0 + terms.temples + terms.luxuries + terms.slaveLoss + terms.tokens;
  if (withCalm) level += terms.calm;
  return addLawHappiness(G, playerID, terms.slaves, level);
}

/** The level the riot and revolt lines test: every term, this year's calm included. */
export function happinessLevel(G: HegemonyState, playerID: PlayerId): number {
  return sumLevel(G, playerID, true);
}

/** The level without calm: what Beloved of the People reads, so a victory card
 *  cannot be bought for one turn. */
export function standingHappiness(G: HegemonyState, playerID: PlayerId): number {
  return sumLevel(G, playerID, false);
}

/** Apply the printed token verb. Clear-one floors at zero; Festival clears all. */
export function applyUnrestTokenChange(
  G: HegemonyState,
  playerID: PlayerId,
  change: UnrestTokenChange,
): number {
  const player = G.players[playerID];
  const before = player.unrestTokens;
  player.unrestTokens =
    change === "placeOne" ? before + 1 : change === "clearAll" ? 0 : Math.max(0, before - 1);
  return player.unrestTokens - before;
}

export function describeUnrestTokenChange(change: number): string {
  if (change > 0) return "places an Unrest token";
  if (change < 0) return `clears ${-change === 1 ? "an Unrest token" : `${-change} Unrest tokens`}`;
  return "finds no Unrest token to clear";
}
