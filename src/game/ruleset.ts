import {
  ACTION_COSTS,
  DEV_CARD_COST,
  GROW_POP_COSTS,
  LUXURY_GOODS,
  SETTLEMENT_RULES,
  STARTING_RESOURCES,
} from "./data";
import { PLACEMENT_POP_COUNTS } from "./core/pops";
import { DEFAULT_SEATS } from "./seats";
import type { PoliticianId } from "./assembly/types";
import type { ArchipelagoLimits } from "./archipelago";
import type {
  BoardLayout,
  GrowablePop,
  PopType,
  Resource,
  Resources,
  SettlementKind,
  VictoryMetric,
} from "./types";

/** One bank rate pair: `sell` materials buy 1 gold; 1 material costs `buy` gold. */
export interface BankRatePair {
  sell: number;
  buy: number;
}

/** Bank exchange tunables (roadmap-appendix D6/Q14). The game has no bank since player
 *  trade (D9): `enabled` brings it back only so a batch can play the economy before
 *  trade beside the one after it, and no screen offers it. */
export interface BankRules {
  enabled: boolean;
  /** How per-material rates are derived from the board at game creation.
   *  `uniform` prices everything at baseline; `scarcity` classes materials by tile
   *  count (strictly rarest = scarce, strictly most common = abundant). The default
   *  is picked by a sim A/B — both stay available as knobs. */
  derivation: "uniform" | "scarcity";
  baseline: BankRatePair;
  abundant: BankRatePair;
  scarce: BankRatePair;
}

/** Civic calm: two payments, the same rise in the level for each use. The bonus lasts
 *  until the year turns and is never banked. */
export interface CivicCalmRules {
  happiness: number;
  influenceCost: number;
  goldCost: number;
}

/** The social ladder (D8): promote up with food/gold, demote down with influence. */
export interface LadderRules {
  promoteCosts: Record<"slaves" | "freemen", Partial<Resources>>;
  demoteCosts: Record<"citizens" | "freemen", Partial<Resources>>;
}

/** The piece supply: what one player may have standing at once. An upgrade turns a
 *  colony piece into a city piece and hands the colony piece back. The capital is its
 *  own piece and counts against neither. */
export interface PieceRules {
  colonies: number;
  cities: number;
}

/** National Ideas bought in play. The setup draft's pick is free and comes first. */
export interface IdeaRules {
  influenceCost: number;
  /** Ideas a seat may buy after its setup pick. */
  purchases: number;
}

/** The development deck's price and its two happiness rules
 *  (docs/plans/development-deck.md). The cards themselves are content. Both rules are on
 *  in the game; a batch turns one off to measure it, and no screen offers the switches. */
export interface DevCardRules {
  cost: Partial<Resources>;
  /** A standing level of `freeCardLevel` or higher, calm left out, draws a free card at
   *  the end of the seat's own turn. */
  freeCard: boolean;
  freeCardLevel: number;
  /** A riot may take a held card, drawn at random, in place of each pop: the seat's
   *  choice, pop by pop. */
  riotCard: boolean;
}

/** Player event cards (rules.md, Years and events). A seat may decline a pop card, which
 *  goes to the bottom of the player deck. On in the game; a batch turns it off to measure
 *  it, and no screen offers the switch. */
export interface EventRules {
  optionalPops: boolean;
}

/** Player trade (rules.md, Trade). Off, no seat offers and the Assembly's
 *  preparation has no Ready step: a seat that seals is ready. */
export interface TradeRules {
  enabled: boolean;
}

/** The Dole: influence buys food. With no bank, it is the one conversion trade is not. */
export interface DoleRules {
  influenceCost: number;
  food: number;
}

/** Per-turn caps on the utility actions (rules.md, Taking a turn): how many
 *  times a seat may use each in its own turn, one unit a use at the usual price. Promotions
 *  and demotions share the ladder's cap. Growing counts per settlement, and a standing
 *  `growLimit` Law scales it. Null is no cap, as the Dole had none before the package. */
export interface TurnCapRules {
  dole: number | null;
  calm: number | null;
  ladder: number | null;
  grow: number | null;
}

/**
 * The Ruleset is every tunable balance value for a single game, gathered into one
 * serializable object. It is the "how much" of the game — capacities, costs, the
 * per-pop income formula, economy scalars — as opposed to the "what exists"
 * (buildings, terrain, event cards), which stays in the {@link ./data} content
 * tables.
 *
 * It lives on {@link HegemonyState.ruleset} so it travels with the game and can be
 * swapped per session: a difficulty mode is a different Ruleset, a handicap is a
 * per-player override, and a "module" is a Ruleset patch plus extra content rows.
 * {@link DEFAULT_RULESET} reproduces the historical hardcoded values exactly, so
 * introducing this seam changes no behavior.
 */

/** Per-pop base income: flat yields into named resources, plus a yield into the
 *  settlement tile's own (material) resource. The data form of {@link popIncome}. */
export interface PopIncomeRule {
  /** Flat per-pop yield into fixed resources (negative = upkeep). */
  flat: Partial<Record<Resource, number>>;
  /** Per-pop yield into the settlement tile's primary material resource. */
  primaryResource: number;
}

export interface SettlementRule {
  popCapacity: number;
  canBuildBuildings: boolean;
}

export interface EconomyRules {
  /** Every this many slaves in a realm take 1 from the level, rounded down. */
  slavesPerUnhappiness: number;
  /** The level's two lines, tested at the end of the player's own turn. */
  unrest: UnrestRules;
  /** Bank exchange rates & derivation (D6/Q14). */
  bank: BankRules;
  /** What every settlement makes at income on its own, before upkeep, by resource (D10).
   *  All zero by default (owner, 2026-10-24): only pops make anything. */
  baseIncome: Partial<Record<Resource, number>>;
  /** Lower bounds a charge from an event or a table stops at, and income for every
   *  stock but food: income takes food below its floor (`applyIncome`). Costs remain
   *  affordability-gated and are never rescued by clamping. */
  stockpileFloors: Partial<Record<Resource, number>>;
  /** Luxury goods (rules.md, Luxury goods): the coastal moorings, Port claims and the
   *  happiness they give. */
  luxury: LuxuryRules;
}

export interface LuxuryRules {
  /** How many coastal luxury goods the board seats: 2n − 1 for n seats (owner, Q81). */
  coastalGoods: number;
  /** Marker distribution: false = evenly spaced around the coast, true = a seeded
   *  random draw. A `?tune` A/B dial today, a game-setup option later. */
  randomPlacement: boolean;
  /** What each active good adds to the level. */
  happinessPerGood: number;
  /** A good counts only while its holder has a Port beside it: losing the last such Port
   *  sends it back to the board, a Port may stand beside a claimed good, and a good goes in
   *  trade only to a seat with a Port beside it (rules.md, Luxury goods). Off, a good
   *  stays its holder's for the game with no Port, a Port needs an unclaimed good, and goods
   *  trade freely. On in the game; a batch turns it off to measure it, and no screen offers
   *  the switch. */
  needsPort: boolean;
}

/** The level's two lines. At or below the first a riot rolls on the riot table
 *  (game/riot.ts); at or below the second a revolt sends a share of the slaves away. */
export interface UnrestRules {
  riotThreshold: number;
  revoltThreshold: number;
  /** The share of a realm's slaves a revolt sends away, rounded down. */
  revoltSlaveShare: number;
}

/** The victory race (roadmap-appendix D1): six public "Most X, minimum Y" cards; the
 *  sole leader above the minimum holds a card, and holding `cardsToWin` at the start of
 *  your own turn wins the game. Minimums are the game-length dial. */
export interface VictoryRules {
  cardsToWin: number;
  minimums: Record<VictoryMetric, number>;
  /** The game's length in years (owner, 2026-10-24: 6, 12, 14 or 18). After the last
   *  year the tally decides; a game longer than the year deck reshuffles its spent
   *  cards. Null is an open game: only the race ends it, or the safety stop. */
  years: number | null;
  /** What each thing a seat holds counts in the realm tally, which breaks a tie on
   *  victory cards after the last year. A good counts for its owner, lent out or not. */
  tiebreak: { city: number; colony: number; building: number; good: number };
}

export interface PlacementRules {
  /** Colonies must border an owned settlement (roadmap-appendix D3). Off = colonies
   *  may be founded anywhere — kept as a knob so sims can A/B the geometry. */
  colonyContiguity: boolean;
  /** Coastal leapfrog (roadmap-appendix Q13a): holding any settlement on a coastal
   *  tile lets you found colonies on any other coastal tile — sailing, not teleporting. */
  coastalLeapfrog: boolean;
  /** Island hopping (rules.md, Taking a turn): founding across water reaches only coastal
   *  tiles within this many hexes of one of the seat's own coastal settlements, in play
   *  and on the founding voyage, where the capital is the only one. Null is any shore to
   *  any shore. Founding beside an own settlement is never limited. */
  seaReach: number | null;
  /** A tile holds at most this many colonies (and no city may share). One by default: a
   *  tile holds one settlement. The Continental board's patch makes it two, so two rivals'
   *  colonies may share a tile and split its slots (rules.md, Settlements). */
  maxColoniesPerTile: number;
  /** Cities repel other cities within this hex distance — 1 means no two cities may sit
   *  adjacent. Both the upgrade and the founding-voyage paths read it (was inline `> 1`). */
  cityExclusionRadius: number;
}

/** Assembly cadence, prices and prizes. */
export interface AssemblyRules {
  /** Assemblies convene as a year opens, from this year. **0 disables the subsystem**,
   *  which a fixture can use to play on without a sitting. */
  firstYear: number;
  /** Years from one sitting to the next: 2 is every other year. */
  everyYears: number;
  /** Standing Laws before a new one replaces the oldest. */
  lawCap: number;
  /** One-time reward paid when a player's authored resolution passes. */
  prizes: Record<PoliticianId, Partial<Resources>>;
  /** Influence for the first draw of your proposal turn. */
  drawCost: number;
  /** Influence to put a repeal of a standing Law on the ballot. */
  repealCost: number;
  /** Gold or influence per bought vote, and the per-player ceiling for one assembly. */
  briberyCost: number;
  briberyCap: number;
  /** Whether a tied vote carries. The design's default is that ties fail. */
  tiesPass: boolean;
  /** Repeals are voted first, and a Law still blocked at its turn is kept by its seat for
   *  the next sitting (rules.md, The Assembly). Off, the ballot runs in seat order
   *  and a blocked Law cannot be proposed. On in the game; a batch turns it off to
   *  measure it, and no screen offers the switch. */
  keptLaws: boolean;
}

export interface Ruleset {
  startingResources: Resources;
  placementPopCounts: Record<"city" | "capital" | "colony", number>;
  /** Citizens each setup placement must hold, exactly. Setup's citizens are the only
   *  ones never promoted. */
  placementCitizens: Record<"city" | "capital" | "colony", number>;
  settlements: Record<SettlementKind, SettlementRule>;
  placement: PlacementRules;
  victory: VictoryRules;
  actionCosts: {
    foundColony: Partial<Resources>;
    upgradeColonyToCity: Partial<Resources>;
  };
  growPopCosts: Record<GrowablePop, Partial<Resources>>;
  /** The paid pop move: this much per pop, one move a turn. The pop sent to found a
   *  colony moves free. */
  movePopCost: Partial<Resources>;
  pieces: PieceRules;
  dole: DoleRules;
  turnCaps: TurnCapRules;
  popIncome: Record<PopType, PopIncomeRule>;
  economy: EconomyRules;
  civicCalm: CivicCalmRules;
  ladder: LadderRules;
  ideas: IdeaRules;
  devCards: DevCardRules;
  events: EventRules;
  /** The Assembly & Politicians layer (Phase 3-B). */
  assembly: AssemblyRules;
  trade: TradeRules;
  /**
   * The settlements each player places during setup, in round order — capitals
   * first, then colonies. Length = settlements per player before gameplay begins.
   * Standard is one capital then one colony; a deathmatch mode makes it three
   * colonies. The turn machine derives the setup phase targets from this list.
   */
  setup: SettlementKind[];
  /** The island generator's limits a table chose in the lobby, over its defaults
   *  (`ARCHIPELAGO_LIMITS`). Absent in every built-in ruleset, so their hashes, saves and
   *  scripts stay as they were; only the Archipelago reads it. */
  archipelago?: ArchipelagoRules;
  /** How many seats play, two to five (`seats.ts`). Absent in every built-in ruleset and
   *  read as four, so four-seat games, saves and scripts keep their definition hashes. */
  seats?: number;
}

/** The island generator's limits a game may set. */
export type ArchipelagoRules = Partial<
  Pick<ArchipelagoLimits, "islands" | "islandSize" | "islandsPerGroup" | "groups">
>;

/**
 * The baseline ruleset. Tables that already lived in {@link ./data} are referenced
 * here so there is still a single source; the per-pop formula and economy scalars
 * (previously hardcoded inside the engine) are made explicit. Every value equals
 * what the engine used before the Ruleset seam existed.
 */
export const DEFAULT_RULESET: Ruleset = {
  startingResources: STARTING_RESOURCES,
  placementPopCounts: PLACEMENT_POP_COUNTS,
  placementCitizens: { capital: 1, city: 0, colony: 0 },
  settlements: SETTLEMENT_RULES,
  placement: {
    colonyContiguity: true,
    coastalLeapfrog: true,
    seaReach: null,
    maxColoniesPerTile: 1,
    cityExclusionRadius: 1,
  },
  victory: {
    // Design rule (roadmap-appendix D1, 2026-07-12): no card may be holdable at game
    // start or on the first turn — every minimum sits above anything a legal setup
    // plus one lucky opening turn can produce (start: 1 city + 1 colony, 6 pops,
    // 1 citizen, 4 gold, a level of 0, no Laws). The minimums are the paper's
    // (section 5.10). Treasurer counts gold only, and Voice counts the standing
    // Laws a player authored.
    cardsToWin: 3,
    minimums: { cities: 3, pops: 14, citizens: 5, gold: 30, happiness: 4, voice: 2 },
    years: 14,
    // Owner, 2026-11-28: a tie on cards counts the realm, not happiness, which the
    // Beloved card already counts.
    tiebreak: { city: 3, colony: 2, building: 1, good: 1 },
  },
  actionCosts: ACTION_COSTS,
  growPopCosts: GROW_POP_COSTS,
  movePopCost: { food: 1 },
  pieces: { colonies: 4, cities: 3 },
  dole: { influenceCost: 3, food: 1 },
  // Before the agency package: the Dole had no cap, calm and the ladder 1, growing 1.
  turnCaps: { dole: 3, calm: 3, ladder: 3, grow: 3 },
  // One pop, one output. A slave makes 1 of its tile's resource when it holds an open
  // slot and eats nothing; a freeman makes 1 gold and a citizen 1 influence, and each
  // eats 1 food. Slaves cost happiness by the realm's count, not per pop: see
  // `economy.slavesPerUnhappiness`.
  popIncome: {
    citizens: { flat: { influence: 1, food: -1 }, primaryResource: 0 },
    freemen: { flat: { gold: 1, food: -1 }, primaryResource: 0 },
    slaves: { flat: {}, primaryResource: 1 },
  },
  economy: {
    slavesPerUnhappiness: 2,
    unrest: { riotThreshold: -3, revoltThreshold: -6, revoltSlaveShare: 0.5 },
    bank: {
      enabled: false,
      // One price per verb: every material sells 3 for 1 gold and costs 2 gold. The
      // scarcity classes stay as a knob for sims.
      derivation: "uniform",
      baseline: { sell: 3, buy: 2 },
      abundant: { sell: 4, buy: 2 },
      scarce: { sell: 2, buy: 3 },
    },
    baseIncome: { wood: 0, stone: 0, gold: 0, food: 0, influence: 0 },
    // No stock goes below zero: a charge takes what the seat holds and no more. Income
    // alone passes the food floor: it may take food below zero during its owner's turn
    // (core/resources `applyIncome`), and turn end settles the shortfall as hunger.
    stockpileFloors: { food: 0, wood: 0, stone: 0, gold: 0, influence: 0 },
    luxury: {
      coastalGoods: defaultGoods(DEFAULT_SEATS),
      randomPlacement: false,
      happinessPerGood: 2,
      needsPort: true,
    },
  },
  civicCalm: { happiness: 2, influenceCost: 2, goldCost: 2 },
  ladder: {
    promoteCosts: { slaves: { food: 2 }, freemen: { gold: 2 } },
    demoteCosts: { citizens: { influence: 1 }, freemen: { influence: 1 } },
  },
  ideas: { influenceCost: 6, purchases: 1 },
  devCards: { cost: DEV_CARD_COST, freeCard: true, freeCardLevel: 3, riotCard: true },
  events: { optionalPops: true },
  assembly: {
    // Every other year from Year 2: up to seven sittings in a fourteen-year game.
    firstYear: 2,
    everyYears: 2,
    lawCap: 4,
    // Small stock prizes; Stratokles keeps the Step 5 gold ruling.
    prizes: {
      demosthenes: { food: 2 },
      perdiccas: { stone: 2 },
      kleistophenes: { wood: 2 },
      stratokles: { gold: 2 },
    },
    drawCost: 2,
    repealCost: 3,
    briberyCost: 2,
    briberyCap: 2,
    tiesPass: false,
    keptLaws: true,
  },
  trade: { enabled: true },
  setup: ["capital", "colony"],
};

/** The luxury goods a table of `seats` gets unless it chooses otherwise: 2n − 1, capped
 *  at the goods that exist (owner, 2026-12-13): 3, 5, 7 and 7 for two to five seats. */
export function defaultGoods(seats: number): number {
  return Math.min(LUXURY_GOODS.length, 2 * seats - 1);
}

/** What a seat count brings to the rules: the count and its goods. Null at four, so a
 *  four-seat game keeps the built-in definition. */
export function seatsRulesetPatch(seats: number): RulesetPatch | null {
  return seats === DEFAULT_SEATS
    ? null
    : { seats, economy: { luxury: { coastalGoods: defaultGoods(seats) } } };
}

/** Recursively merge a partial patch onto a base value; arrays and primitives replace, plain objects merge. */
export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends readonly unknown[]
    ? T[K]
    : T[K] extends object
      ? DeepPartial<T[K]>
      : T[K];
};

export type RulesetPatch = DeepPartial<Ruleset>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function deepMerge<T>(base: T, patch: unknown): T {
  if (!isPlainObject(base) || !isPlainObject(patch)) {
    return (patch === undefined ? base : patch) as T;
  }

  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      continue;
    }
    out[key] = deepMerge((base as Record<string, unknown>)[key], value);
  }
  return out as T;
}

/**
 * Author a game mode as `standard + a small patch`, instead of restating the whole
 * ruleset. `deriveRuleset(DEFAULT_RULESET, { startingResources: { wood: 40 } })`
 * keeps every other value and overrides only what the patch names.
 */
export function deriveRuleset(base: Ruleset, patch: RulesetPatch): Ruleset {
  return deepMerge(base, patch);
}

/** Combine two ruleset patches (b wins on conflicts); null when both are absent. Used to
 *  fold a tune-panel patch into a `--ruleset-patch` file in the headless sim. */
export function mergeRulesetPatches(
  a: RulesetPatch | null,
  b: RulesetPatch | null,
): RulesetPatch | null {
  if (!a) return b;
  if (!b) return a;
  return deepMerge(a, b);
}

/**
 * What a board brings to the rules, as a ruleset patch: a game's settings resolve to a
 * ruleset patch and a board (docs/plans/game-settings.md). Archipelago hops 3 hexes across
 * water (owner, Q81); Continental and Scenario keep any shore. Only Continental lets two
 * rivals' colonies share a tile (owner, 2026-11-02). No rule reads the board's name, so
 * this patch is the one way a board changes a rule.
 */
const BOARD_RULESET_PATCHES: Record<BoardLayout, RulesetPatch | null> = {
  continental: { placement: { maxColoniesPerTile: 2 } },
  archipelago: { placement: { seaReach: 3 } },
  scenario: null,
};

/** The board's patch with `patch` over it: a value the given patch sets, such as
 *  `placement.seaReach` or `placement.maxColoniesPerTile`, wins over the board's. Null
 *  when neither has anything. */
export function boardRulesetPatch(
  board: BoardLayout,
  patch: RulesetPatch | null = null,
): RulesetPatch | null {
  return mergeRulesetPatches(BOARD_RULESET_PATCHES[board], patch);
}

/** How many capitals lead the setup sequence — the settlement count that ends the setupCapital phase. */
export function setupCapitalCount(ruleset: Ruleset): number {
  return ruleset.setup.filter((kind) => kind === "capital").length;
}

export type GameModeId = "standard" | "fastStart" | "deathmatch";

/**
 * The mode registry: each entry is a ruleset (usually a {@link deriveRuleset} patch
 * over {@link DEFAULT_RULESET}) plus display copy. Adding a mode is a new entry here;
 * `createGame` selects one via {@link ./config.GAME_CONFIG.mode}. This is the "tracks"
 * for difficulty / handicaps / future modules — no plugin loader, just data.
 */
export const GAME_MODES: Record<
  GameModeId,
  { label: string; description: string; ruleset: Ruleset }
> = {
  standard: {
    label: "Standard",
    description: "The baseline: a metropolis, then a founding colony on any coast — snake order.",
    ruleset: DEFAULT_RULESET,
  },
  fastStart: {
    label: "Fast Start",
    description: "Open with a richer treasury so expansion comes sooner.",
    ruleset: deriveRuleset(DEFAULT_RULESET, {
      startingResources: { wood: 16, stone: 8, gold: 8, food: 24 },
    }),
  },
  deathmatch: {
    label: "Deathmatch",
    description: "Each player founds three colonies at setup instead of one.",
    ruleset: deriveRuleset(DEFAULT_RULESET, {
      setup: ["capital", "colony", "colony", "colony"],
    }),
  },
};
