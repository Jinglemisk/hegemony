import { EMPTY_RESOURCES } from "../data";
import { getBuilding } from "../content";
import type { GameContent } from "../content";
import type {
  HegemonyState,
  HexTile,
  PlayerId,
  PopType,
  Resource,
  Resources,
  Settlement,
  Terrain,
  YearTerm,
} from "../types";
import { formatPopName } from "../core/format";
import { getPlayerName, getTile, isCapital, zeroedYearTerm } from "../core/query";
import {
  countPlayerPopType,
  settlementIncomeSource,
  settlementWorkingSlaves,
  settlementSlaveResource,
} from "../settlement";
import type { Ruleset } from "../ruleset";
import { hungerMouths } from "../hunger";
import { dealIncomeLines } from "../deals";
import {
  buildingIdle,
  getLawIncomeContributions,
  effectiveRuleset,
  standingSources,
} from "../assembly/laws";

export type IncomeContribution = {
  resource: Resource;
  amount: number;
  source: string;
  detail: string;
  /**
   * The settlement this line comes from, when one does.
   *
   * `source` is the engine's own label and stays a plain string — the simulator,
   * the telemetry and every test read it. This id exists so the frontend can put
   * the settlement's NAME on the row instead ("ARGOS", not "City on plains
   * -2,0") without the engine having to know that settlements have names, which
   * is a presentation fact and not a rule. Purely additive; nothing in the rules
   * reads it.
   */
  settlementId?: string;
  /** The standing deal this line settles (deals.ts): paid out of stock at income, not
   *  produced. */
  dealId?: string;
};

/** Where the granary stands. Free pops eat at income, which may take food below zero.
 *  Ending the turn short, one pop leaves per missing food and food returns to zero. */
export type HungerStatus = {
  /** Food held now. Below zero only during its owner's turn. */
  stockpile: number;
  income: number;
  /** Food after the next income; below zero is a shortfall to cover on that turn. */
  projectedStockpile: number;
  /** Pops that leave if the turn ended now. */
  unfed: number;
};

/** One term of a class's yield: the tile's resource, or a flat line (negative = upkeep). */
type PopIncomeTerm = { resource: Resource; amount: number; primary: boolean };

/**
 * Base income produced by `count` pops of a single type, term by term, before building
 * effects. This is the ONE definition of the per-pop yield formula, driven by
 * {@link Ruleset.popIncome}: {@link popIncome} sums it and the income
 * breakdown prints it line by line, so the two can never drift.
 *
 * `working` is how many of the `count` hold a work slot: only they make the tile's
 * resource. It matters for slaves, whose idle ones still count toward unrest.
 */
function popIncomeTerms(
  pop: PopType,
  count: number,
  primaryResource: Resource | null,
  ruleset: Ruleset,
  working: number,
): PopIncomeTerm[] {
  const rule = ruleset.popIncome[pop];

  return [
    // Hills have no resource, so slaves make nothing there; freemen and citizens
    // produce wherever they live.
    ...(primaryResource
      ? [{ resource: primaryResource, amount: rule.primaryResource * working, primary: true }]
      : []),
    ...(Object.entries(rule.flat) as Array<[Resource, number]>).map(([resource, perPop]) => ({
      resource,
      amount: perPop * count,
      primary: false,
    })),
  ];
}

/**
 * {@link popIncomeTerms} summed into one bundle.
 *
 * `ruleset` is REQUIRED. It used to default to DEFAULT_RULESET, which silently
 * decoupled callers from `G.ruleset` — the UI omitted it and reported 2 gold per
 * freeman while a patched engine paid 4 (R7). A missing ruleset is now a type
 * error rather than a wrong number on screen.
 */
export function popIncome(
  pop: PopType,
  count: number,
  primaryResource: Resource | null,
  ruleset: Ruleset,
  working: number = count,
): Resources {
  const income: Resources = { ...EMPTY_RESOURCES };

  for (const term of popIncomeTerms(pop, count, primaryResource, ruleset, working)) {
    income[term.resource] += term.amount;
  }

  return income;
}

/** The printed slave column on an unsettled tile, before buildings or a year card. */
export function tileSlaveColumn(G: HegemonyState, tile: HexTile) {
  const resource = settlementSlaveResource(tile, G);
  const income = popIncome("slaves", 1, resource, effectiveRuleset(G));
  return { resource, perPop: resource ? income[resource] : 0 };
}

/**
 * Net resource income a settlement prints: pop yields + building effects, before
 * the year's card. {@link settlementYieldThisYear} is what it pays this year.
 */
export function settlementNetYield(
  tile: HexTile,
  settlement: Settlement,
  G: HegemonyState,
): Resources {
  const income = summarizeIncome(
    settlementIncomeLines(tile, settlement, G).map(({ line }) => line),
  );

  for (const entry of getLawIncomeContributions(G, settlement.owner)) {
    if (entry.settlementId === settlement.id) income[entry.resource] += entry.amount;
  }

  return income;
}

/** The class column each year card zeroes. A terrain card only bites on that terrain. */
export const YEAR_TERM_COLUMNS: Record<
  Exclude<YearTerm, "luxuryHappiness">,
  { pop: PopType; resource: Resource; terrain?: Terrain }
> = {
  plainsFood: { pop: "slaves", resource: "food", terrain: "plains" },
  forestWood: { pop: "slaves", resource: "wood", terrain: "forest" },
  mountainStone: { pop: "slaves", resource: "stone", terrain: "mountain" },
  freemenGold: { pop: "freemen", resource: "gold" },
  citizenInfluence: { pop: "citizens", resource: "influence" },
};

/**
 * What this year's card takes from one settlement's next income: the whole of the
 * class column it zeroes, the building's raise included. Null when the card zeroes
 * nothing here, or when the owner has already collected this year: their next income
 * falls under next year's card, which nobody has seen.
 */
export function yearCardLoss(
  G: HegemonyState,
  tile: HexTile,
  settlement: Settlement,
): { pop: PopType; resource: Resource; amount: number } | null {
  const term = zeroedYearTerm(G);

  if (!term || term === "luxuryHappiness" || G.players[settlement.owner].collectedThisTurn) {
    return null;
  }

  const column = YEAR_TERM_COLUMNS[term];

  if (column.terrain && tile.terrain !== column.terrain) {
    return null;
  }

  if (column.pop === "slaves" && settlementSlaveResource(tile, G) !== column.resource) return null;
  const amount = settlementClassColumn(tile, settlement, column.pop, G).income[column.resource];

  return amount > 0 ? { pop: column.pop, resource: column.resource, amount } : null;
}

/** What a settlement pays at its owner's next income: what it prints, less what the
 *  year's card zeroes. */
export function settlementNextYield(
  G: HegemonyState,
  tile: HexTile,
  settlement: Settlement,
): Resources {
  const income = settlementNetYield(tile, settlement, G);
  const loss = yearCardLoss(G, tile, settlement);

  if (loss) {
    income[loss.resource] -= loss.amount;
  }

  return income;
}

/** A class column at the owner's next income, with the year card applied. */
export function settlementNextClassColumn(
  G: HegemonyState,
  tile: HexTile,
  settlement: Settlement,
  pop: PopType,
) {
  const column = settlementClassColumn(tile, settlement, pop, G);
  const loss = yearCardLoss(G, tile, settlement);
  const zeroed = loss?.pop === pop;
  if (zeroed) {
    column.income[loss.resource] = 0;
    column.perPop = 0;
  }
  return { ...column, zeroed };
}

export function calculateIncome(G: HegemonyState, playerID: PlayerId): Resources {
  return summarizeIncome(incomeLines(G, playerID, false));
}

export function calculateIncomeBreakdown(
  G: HegemonyState,
  playerID: PlayerId,
): IncomeContribution[] {
  return incomeLines(G, playerID, true);
}

/** The lines of a seat's next income. `worded` writes each line's source and detail; the
 *  sum alone skips them, as the bots forecast income for every move they weigh. */
function incomeLines(G: HegemonyState, playerID: PlayerId, worded: boolean): IncomeContribution[] {
  const contributions: IncomeContribution[] = [];
  const income = { ...EMPTY_RESOURCES };

  for (const tileId of G.players[playerID].settlements) {
    const tile = getTile(G, tileId);
    const settlement = tile?.settlements.find((candidate) => candidate.owner === playerID);

    if (!tile || !settlement) {
      continue;
    }

    const lines = worded
      ? settlementIncomeLines(tile, settlement, G)
      : unwordedIncomeLines(tile, settlement, G);
    for (const { line } of lines) {
      addIncomeContribution(contributions, income, line);
    }

    // The year's card takes its whole term back as one line that names the card.
    const loss = yearCardLoss(G, tile, settlement);
    if (loss) {
      addIncomeContribution(contributions, income, {
        resource: loss.resource,
        amount: -loss.amount,
        source: worded ? settlementIncomeSource(tile, settlement) : "",
        settlementId: settlement.id,
        detail: worded ? `${G.activeYearCard?.name}: ${G.activeYearCard?.text}` : "",
      });
    }
  }

  // Standing Laws land AFTER the settlement, building and year-card passes: a
  // Law is a patch over the ruleset, and the surplus-conversion effect (a tariff on
  // the harvest) can only be assessed once the harvest is known.
  applyStandingLawIncomeEffects(G, playerID, contributions, income);

  for (const source of standingSources(G, playerID)) {
    for (const effect of source.effects)
      if (effect.type === "realmIncome")
        addIncomeContribution(contributions, income, {
          resource: effect.resource,
          amount: effect.amount,
          source: source.label,
          detail: source.kind === "idea" ? "National Idea" : "Standing law",
        });
  }

  // A deal's lines come last: they move stock between seats rather than make it.
  for (const line of dealIncomeLines(G, playerID)) {
    addIncomeContribution(contributions, income, {
      resource: line.resource,
      amount: line.amount,
      source: `Deal with ${getPlayerName(G, line.partner)}`,
      detail: "Yearly deal",
      dealId: line.dealId,
    });
  }
  return contributions;
}

/** Pops that leave if `playerID` ended the turn now: one per missing food. */
export function unfedAtTurnEnd(G: HegemonyState, playerID: PlayerId): number {
  // Only free pops eat, so only they can go unfed; a shortfall deeper than their
  // number (a Law taking food) still ends at zero food. A pop on the move is not
  // counted: the hunger pick takes pops from settlements, so counting one would ask
  // for a pick the seat cannot make.
  const mouths = hungerMouths(G).reduce(
    (sum, pop) => sum + countPlayerPopType(G, playerID, pop),
    0,
  );
  return Math.min(mouths, Math.max(0, -G.players[playerID].resources.food));
}

export function getHungerStatus(
  G: HegemonyState,
  playerID: PlayerId,
  foodIncome: number,
): HungerStatus {
  const stockpile = G.players[playerID].resources.food;

  return {
    stockpile,
    income: foodIncome,
    // A shortfall is settled at turn end, so the next income starts from zero at worst.
    projectedStockpile: Math.max(0, stockpile) + foodIncome,
    unfed: unfedAtTurnEnd(G, playerID),
  };
}

/**
 * The Assembly's standing Laws. Each lands as its own breakdown line named after the
 * Law that caused it, so a player who
 * wonders where a number came from can always trace it back to a stele in the agora.
 */
function applyStandingLawIncomeEffects(
  G: HegemonyState,
  playerID: PlayerId,
  contributions: IncomeContribution[],
  income: Resources,
) {
  for (const contribution of getLawIncomeContributions(G, playerID)) {
    addIncomeContribution(contributions, income, {
      resource: contribution.resource,
      amount: contribution.amount,
      source: contribution.label,
      settlementId: contribution.settlementId,
      detail: "Standing law",
    });
  }
}

// A settlement's unworded lines are kept by what they are read from: the effective
// ruleset and the owner's standing effects, each one frozen object per set of Laws and
// Ideas, and under them the settlement, its share of the tile and the tile's yield, by
// value. A forecast asks for the same settlement's income again with every state a bot
// scores, and almost every state leaves almost every settlement as it was.
type UnwordedLines = WeakMap<
  Ruleset,
  WeakMap<ReturnType<typeof standingSources>, Map<string, SettlementIncomeLine[]>>
>;
let unwordedLines: UnwordedLines = new WeakMap();
// One budget for every map together. There is a map per set of Laws and Ideas, and the
// definition keeps each alive, so a cap on each let a long batch grow by 15 MB a game.
const UNWORDED_LINES_KEPT = 8192;
let unwordedLinesKept = 0;
const frozenRulesets = new WeakSet<Ruleset>();
function deepFrozen(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return true;
  return Object.isFrozen(value) && Object.values(value).every(deepFrozen);
}
/** Whether the parts of a ruleset a settlement's income reads can never change. */
function incomeRulesFrozen(ruleset: Ruleset): boolean {
  if (frozenRulesets.has(ruleset)) return true;
  const frozen =
    Object.isFrozen(ruleset) &&
    Object.isFrozen(ruleset.economy) &&
    deepFrozen(ruleset.economy.baseIncome) &&
    deepFrozen(ruleset.popIncome);
  if (frozen) frozenRulesets.add(ruleset);
  return frozen;
}

/** {@link settlementIncomeLines} without the wording, kept where its inputs are frozen.
 *  The lines are shared between calls: read, never changed. */
function unwordedIncomeLines(
  tile: HexTile,
  settlement: Settlement,
  G: HegemonyState,
): SettlementIncomeLine[] {
  const ruleset = effectiveRuleset(G, settlement.kind);
  if (!incomeRulesFrozen(ruleset) || !Object.isFrozen(G.definition.content))
    return settlementIncomeLines(tile, settlement, G, false);
  // Under frozen content the sources are one array per set of Laws and Ideas, and name
  // the content they were read from.
  const standing = standingSources(G, settlement.owner);
  if (unwordedLinesKept >= UNWORDED_LINES_KEPT) {
    unwordedLines = new WeakMap();
    unwordedLinesKept = 0;
  }
  let byStanding = unwordedLines.get(ruleset);
  if (!byStanding) unwordedLines.set(ruleset, (byStanding = new WeakMap()));
  let bySettlement = byStanding.get(standing);
  if (!bySettlement) byStanding.set(standing, (bySettlement = new Map()));
  const { pops } = settlement;
  const sharers = tile.settlements.length;
  const key =
    `${settlement.id}|${settlement.kind}|${pops.citizens},${pops.freemen},${pops.slaves}|` +
    `${settlement.buildings.join()}|${tile.slots}|${tile.resource?.type ?? ""}|${sharers}|` +
    `${sharers > 1 ? tile.settlements.findIndex((other) => other.id === settlement.id) : 0}|` +
    `${isCapital(G, settlement.owner, settlement.tileId)}`;
  let lines = bySettlement.get(key);
  if (!lines) {
    bySettlement.set(key, (lines = settlementIncomeLines(tile, settlement, G, false)));
    unwordedLinesKept += 1;
  }
  return lines;
}

/** One line of a settlement's income, tagged with the class column it belongs to. */
type SettlementIncomeLine = {
  line: IncomeContribution;
  pop?: PopType;
  /** A class building's raise: the building, and what each pop of the class makes. */
  raise?: { by: string; perPop: number };
};

/** How a class's line names its pops, the upkeep line adding " upkeep". */
const POP_LINE_NAMES: Record<PopType, string> = {
  citizens: "citizens",
  freemen: "freeman pops",
  slaves: "slave pops",
};

/**
 * A settlement's income before the year's card and the Laws: its pops' terms, then its
 * buildings. The breakdown, the printed yield and the class columns all read these, so
 * a new term lands here once. Lines of zero stay in; the breakdown drops them.
 */
function settlementIncomeLines(
  tile: HexTile,
  settlement: Settlement,
  G: HegemonyState,
  worded = true,
): SettlementIncomeLine[] {
  const ruleset = effectiveRuleset(G, settlement.kind);
  const source = worded ? settlementIncomeSource(tile, settlement) : "";
  const primary = settlementSlaveResource(tile, G);
  const workingSlaves = settlementWorkingSlaves(tile, settlement, G);
  // What every settlement makes on its own (D10), zero unless the game sets it.
  const lines: SettlementIncomeLine[] = Object.entries(ruleset.economy.baseIncome).map(
    ([resource, amount]) => ({
      line: {
        resource: resource as Resource,
        amount,
        source,
        settlementId: settlement.id,
        detail: "base income",
      },
    }),
  );

  for (const pop of ["citizens", "freemen", "slaves"] as const) {
    const count = settlement.pops[pop];
    // A slave makes the tile's resource only from an open slot; the rest are idle.
    const working = pop === "slaves" ? workingSlaves : count;

    for (const term of popIncomeTerms(pop, count, primary, ruleset, working)) {
      lines.push({
        pop,
        line: {
          resource: term.resource,
          amount: term.amount,
          source,
          settlementId: settlement.id,
          detail: !worded
            ? ""
            : term.primary
              ? `${working} working ${formatPopName(pop, working)}` +
                (count > working ? `, ${count - working} idle` : "")
              : `${count} ${POP_LINE_NAMES[pop]}` + (term.amount < 0 ? " upkeep" : ""),
        },
      });
    }
  }

  applyIncomeBuildingEffects(
    lines,
    settlement,
    source,
    primary,
    workingSlaves,
    ruleset,
    G.definition.content,
    G,
    worded,
  );

  return lines;
}

function applyIncomeBuildingEffects(
  lines: SettlementIncomeLine[],
  settlement: Settlement,
  settlementLabel: string,
  primaryResource: Resource | null,
  workingSlaves: number,
  ruleset: Ruleset,
  content: GameContent,
  G: HegemonyState,
  worded: boolean,
) {
  for (const buildingId of settlement.buildings) {
    if (buildingIdle(G, settlement.owner, buildingId)) continue;
    const building = getBuilding(content, buildingId);

    for (const standing of standingSources(G, settlement.owner))
      for (const effect of standing.effects)
        if (effect.type === "buildingFood" && effect.building === buildingId)
          lines.push({
            line: {
              resource: "food",
              amount: effect.amount,
              source: settlementLabel,
              settlementId: settlement.id,
              detail: worded ? `${standing.label}: ${building?.name ?? buildingId} food` : "",
            },
          });

    for (const effect of building?.effects ?? []) {
      // A Temple's happiness is a term of the level, not income (game/happiness.ts).
      if (effect.type === "happiness") {
        continue;
      }
      if (effect.type === "income") {
        lines.push({
          line: {
            resource: effect.resource,
            amount: effect.amount,
            source: settlementLabel,
            settlementId: settlement.id,
            detail: building?.name ?? buildingId,
          },
        });
        continue;
      }

      // A class building raises its column's printed value: every pop of the class
      // here makes `amount` instead of the base. For slaves that is the working
      // ones, so an Estate pays nothing for idle slaves or on a hill.
      const pops = effect.pop === "slaves" ? workingSlaves : settlement.pops[effect.pop];
      const by = building?.name ?? buildingId;

      for (const [resource, base] of classOutputs(effect.pop, primaryResource, ruleset)) {
        lines.push({
          pop: effect.pop,
          raise: { by, perPop: effect.amount },
          line: {
            resource,
            amount: pops * Math.max(0, effect.amount - base),
            source: settlementLabel,
            settlementId: settlement.id,
            detail: worded
              ? `${by}: ${pops} ${formatPopName(effect.pop, pops)} make ${effect.amount}`
              : "",
          },
        });
      }
    }
  }
}

/** What one pop of a class makes before any building: the positive lines of its rule. */
function classOutputs(
  pop: PopType,
  primaryResource: Resource | null,
  ruleset: Ruleset,
): Array<[Resource, number]> {
  const rule = ruleset.popIncome[pop];

  return [
    ...(Object.entries(rule.flat) as Array<[Resource, number]>).filter(([, per]) => per > 0),
    ...(primaryResource && rule.primaryResource > 0
      ? ([[primaryResource, rule.primaryResource]] as Array<[Resource, number]>)
      : []),
  ];
}

/**
 * One class column of a settlement: what each pop of the class makes here, the
 * building that raised it, and the class's whole income with that raise in it. The
 * settlement page prints its three columns from this.
 */
export function settlementClassColumn(
  tile: HexTile,
  settlement: Settlement,
  pop: PopType,
  G: HegemonyState,
): { perPop: number; raisedBy: string | null; income: Resources } {
  const lines = settlementIncomeLines(tile, settlement, G).filter((entry) => entry.pop === pop);
  const ruleset = effectiveRuleset(G, settlement.kind);
  let perPop = classOutputs(pop, settlementSlaveResource(tile, G), ruleset)[0]?.[1] ?? 0;
  let raisedBy: string | null = null;

  for (const { raise } of lines) {
    if (raise && raise.perPop > perPop) {
      perPop = raise.perPop;
      raisedBy = raise.by;
    }
  }

  return { perPop, raisedBy, income: summarizeIncome(lines.map(({ line }) => line)) };
}

export function addIncomeContribution(
  contributions: IncomeContribution[],
  income: Resources,
  contribution: IncomeContribution,
) {
  if (contribution.amount === 0) {
    return;
  }

  contributions.push(contribution);
  income[contribution.resource] += contribution.amount;
}

export function summarizeIncome(contributions: IncomeContribution[]): Resources {
  const income = { ...EMPTY_RESOURCES };

  for (const contribution of contributions) {
    income[contribution.resource] += contribution.amount;
  }

  return income;
}
