import type { Pops } from "../game/types";

/** One shared scorer; these are initial build preferences, not balance claims. */
export type ScoreWeights = {
  pops: Pops;
  materials: { food: number; wood: number; stone: number; gold: number };
  cities: number;
  colonies: number;
  level: number;
  influence: number;
  luxury: number;
  politics: number;
  frontier: number;
};

/**
 * Every number a master-family bot plays by. Game rules are not here: they are the
 * ruleset's. Two bots that differ only in their profile run the same code.
 */
export type MasterProfile = {
  /** `master`, `slaver`, `civic`, `trader`, or the full spec it was resolved from. */
  id: string;
  look: {
    /** How many turns of income the score projects forward. The horizon is what lets
     *  one-ply search see delayed payoffs: a class building's raise is invisible at the
     *  moment of purchase and only becomes worth its cost when multiplied out. */
    years: number;
  };
  /** The within-turn beam. Kept small so batch runtime stays sane; the top-W frontier
   *  and the depth cap bound the transitions per decision. */
  search: {
    /** Nodes kept at each depth. */
    width: number;
    /** Actions a line may run to. */
    depth: number;
    /** What a move must add to the score to be played over standing still: rounding
     *  and no more. The turn's search, riot insurance and the card rules share it. */
    minGain: number;
  };
  opening: {
    /** A capital or founding colony goes on a tile drawn, with the seat's stream, from
     *  this many of the best tiles, each at its best pop split. At 1 it takes the best. */
    amongBest: number;
    /** How many tiles survive the tile-ranking pass before every pop split is scored. */
    topTiles: number;
    /** How many frontier tiles a placement is credited with. Colonies are founded one
     *  at a time, so the whole coastline must not sum up once a seat holds the coast:
     *  that made a food-4 shore beat the food-10 breadbasket. The best few reachable
     *  sites are what a placement really buys. */
    frontierTop: number;
    /** A good a Port on the site could claim, at the default luxury weight. A
     *  reachable future claim is a thumb on the scale, not a mandate: at half a
     *  realized claim's value the capital abandoned the scenario board's food-10
     *  breadbasket for a mooring, which trades certain income for an option. Sized
     *  like a good frontier tile, it breaks ties toward the coast and no more. */
    luxuryReach: number;
    /** A colony that could still be upgraded, at the default city weight. A founding
     *  colony beside a city can never become one: the engine forbids adjacent cities.
     *  Sized like a good frontier tile, it decides between comparable sites and no
     *  more. */
    upgradeSite: number;
    /** Taken off for each frontier slot a rival could also settle: half the default
     *  frontier weight, so a contested tile still counts for something (measured by an
     *  opening A/B). */
    contested: number;
  };
  weights: ScoreWeights;
  score: {
    /** The smart score counts each point of its heuristic this many times. */
    scale: number;
    /** Weighted materials enter the smart heuristic divided by this. */
    materialDivisor: number;
    /** A held victory title. */
    title: number;
    /** A pop the horizon sees starve costs more than any personality's pop weight. */
    starvedPop: number;
    /** Each food the seat is short of right now, on top of the pop the forecast sees
     *  leave. It was `look.years × scale × starvedPop + 60 + 9 + 5`: the forecast's
     *  pop a year, the lean-year charge moved twice, the dearest Dole, and 5 to spare
     *  (see `foodShortfallValue`). It is stored as a value, so another horizon does not
     *  move it. */
    foodShort: number;
    /** A slave with no slot to work carries this share of the slave weight. It is
     *  still a head for Demos and the tiebreak, and can be moved or promoted, but it
     *  makes nothing and costs the level like any other. At the full weight an idle
     *  slave was worth as much as a working one, so nothing paid for moving it to an
     *  open slot. */
    idleSlaveShare: number;
    /** How far past Beloved's minimum the standing level is still worth something. */
    levelCapMargin: number;
    /** How strongly an unclaimed good pulls the frontier toward its claim tiles: sized
     *  like a good yield tile so it steers direction without minting colonies. */
    luxuryPull: number;
    /** More of each material than any purchase costs, to list what a full store could
     *  buy. */
    fullStore: number;
  };
  unrest: {
    /** A level one step above the riot line is charged this share of a riot at each
     *  projected turn end, and less with each step further off. It stands for the
     *  chance that a token card or a lost good pushes the level over the line: the
     *  projection deals no cards. A fifth is the share the old flat numbers gave it,
     *  10 against 50. */
    bufferRiotShare: number;
  };
  /** Sized to the smart-score scale, where a single income Law shifts a beneficiary's
   *  score by tens (10 × the projected income delta / 8). */
  assembly: {
    /** Repeal only a standing Law that is clearly hostile: one worth more than this. */
    repealAt: number;
    /** Buy votes only when the outcome moves the seat by this much. */
    bribeAt: number;
    /** A repeated legislature needs room for coalitions: support a measure that costs
     *  the seat no more than this, while still blocking material harm and
     *  Voice-clinching swings. Roughly one preliminary Voice tick plus a normal author
     *  prize. */
    tolerance: number;
    /** Draws a sitting. Draw once and commit: fishing just burns influence. */
    draws: number;
    /** The chance of a repeal the bought votes decide. They are bought in the open, in
     *  vote order, so who buys enough cannot be read off the board. */
    contestedRepeal: number;
    /** Propose a held or kept card only when it is worth more than this. */
    proposeAt: number;
    /** Draw only from a deck worth more than this, the draw's price counted. */
    drawAt: number;
    /** How much of the frontier term the score the Assembly is played by counts:
     *  none for master, all of it for the personalities. */
    frontier: number;
  };
  trade: {
    /** What a deal must be worth to a bot over no deal: about a unit of food, so a bot
     *  does not trade for rounding. */
    margin: number;
    /** The turn's best deals, by the plain score, that it weighs with the whole beam. */
    beams: number;
    /** The purchases, best first, whose missing materials a bot asks for. */
    wantsAsked: number;
    /** The ratios a bot offers a stock at, given for got. Gold goes at the first only. */
    dealRatios: number[][];
    /** Units a counter moves one stock line by. */
    counterStep: number;
    /** Offers a turn, and a sitting. */
    offers: number;
    /** The chance a partner ends a standing deal at its next turn. Either seat may, at
     *  no cost, so a seat that pays at once for a promise can lose it all: at 0.75 it
     *  pays at most about a third of what the promise would be worth kept. */
    partnerEnds: number;
  };
  /** What a seat's Ideas are estimated to pay once it acts on them. */
  ideas: {
    /** Doles a year Public Dole's saving is priced at. Two is what the opening's food
     *  deficit gave the old term at the draft, so the Idea drafts as it did. */
    doleUsesAYear: number;
    /** An extra colony piece, over a whole horizon. */
    colonyPiece: number;
    /** Extra pieces count this many times once the seat is within `piecesNearLimit`
     *  colonies of the limit it would have without them. */
    scarcePieceFactor: number;
    piecesNearLimit: number;
    /** A pop an upgrade grants, at its class's default weight. */
    upgradeGrant: number;
    /** A pop a founding grants, at its class's default weight. */
    foundingGrant: number;
    /** The share of the luxury weight a claim is worth where the exemption opens a
     *  full site. */
    exemptClaimShare: number;
    /** The share of the politics weight a higher vote-buying limit is worth each
     *  sitting. */
    voteLimitShare: number;
  };
};

const MASTER: MasterProfile = {
  id: "master",
  look: { years: 6 },
  search: { width: 2, depth: 3, minGain: 1e-8 },
  opening: {
    amongBest: 1,
    topTiles: 3,
    frontierTop: 3,
    luxuryReach: 6,
    upgradeSite: 6,
    contested: 1,
  },
  weights: {
    pops: { citizens: 3, freemen: 2, slaves: 1.2 },
    materials: { food: 0.4, wood: 0.6, stone: 0.85, gold: 1 },
    cities: 6,
    colonies: 3,
    level: 6,
    influence: 2,
    // A claimed good, on top of the +2 it adds through the level weight.
    luxury: 6,
    politics: 8,
    frontier: 2,
  },
  score: {
    scale: 10,
    materialDivisor: 8,
    title: 120,
    starvedPop: 6,
    foodShort: 434,
    idleSlaveShare: 0.5,
    levelCapMargin: 2,
    luxuryPull: 3,
    fullStore: 99,
  },
  unrest: { bufferRiotShare: 0.2 },
  assembly: {
    repealAt: 12,
    bribeAt: 8,
    tolerance: 12,
    draws: 1,
    contestedRepeal: 0.5,
    proposeAt: 0,
    drawAt: 0,
    frontier: 0,
  },
  trade: {
    margin: 1,
    beams: 2,
    wantsAsked: 2,
    dealRatios: [
      [1, 1],
      [2, 1],
      [1, 2],
    ],
    counterStep: 1,
    offers: 1,
    partnerEnds: 0.75,
  },
  ideas: {
    doleUsesAYear: 2,
    colonyPiece: 10,
    scarcePieceFactor: 3,
    piecesNearLimit: 1,
    upgradeGrant: 12,
    foundingGrant: 6,
    exemptClaimShare: 1 / 2,
    voteLimitShare: 1 / 2,
  },
};

/** A personality: master with its own weights, and the frontier counted in the Assembly. */
function personality(id: string, weights: Partial<ScoreWeights>): MasterProfile {
  return {
    ...MASTER,
    id,
    weights: { ...MASTER.weights, ...weights },
    assembly: { ...MASTER.assembly, frontier: 1 },
  };
}

type Tree = { [key: string]: unknown };

function frozen<T>(value: T): T {
  if (typeof value === "object" && value !== null)
    for (const child of Object.values(value)) frozen(child);
  return Object.freeze(value);
}

/** A difficulty level: master valuing a position by fewer incomes ahead. Against three
 *  masters on Archipelago, one year wins about 10% of games and two years about 16%,
 *  where an equal bot wins 25% (docs/reports/simulation/2026-12-12-dial-sweep.md). */
function level(id: string, years: number): MasterProfile {
  return { ...MASTER, id, look: { years } };
}

/** The named bots. `master` is the default profile and the hard level. */
export const PROFILES = frozen({
  master: MASTER,
  easy: level("easy", 1),
  medium: level("medium", 2),
  slaver: personality("slaver", {
    pops: { citizens: 1.5, freemen: 1.5, slaves: 4.5 },
    materials: { food: 0.4, wood: 1, stone: 1, gold: 0.8 },
    cities: 8,
    colonies: 4,
    level: 4,
    politics: 4,
  }),
  civic: personality("civic", {
    pops: { citizens: 4.5, freemen: 2, slaves: 1.2 },
    materials: { food: 0.4, wood: 0.5, stone: 1.2, gold: 1 },
    level: 8,
    influence: 3,
    politics: 16,
  }),
  trader: personality("trader", {
    pops: { citizens: 1.5, freemen: 4, slaves: 1.2 },
    materials: { food: 0.4, wood: 0.5, stone: 0.7, gold: 1.8 },
    level: 6,
    influence: 1.5,
    luxury: 9,
    politics: 4,
  }),
});

/** Every number of a profile by its path, `look.years` or `trade.dealRatios.0.1`. */
function numberPaths(node: unknown, prefix = ""): string[] {
  if (typeof node === "number") return [prefix];
  if (typeof node !== "object" || node === null) return [];
  return Object.entries(node).flatMap(([key, child]) =>
    numberPaths(child, prefix ? `${prefix}.${key}` : key),
  );
}

/** The paths a spec may set: the same in every profile. */
export const PROFILE_PATHS: readonly string[] = numberPaths(MASTER);

/**
 * The profile a spec names: `name`, or `name:path=value:path=value` for a named bot
 * with some of its numbers replaced, as in `master:look.years=2:search.width=2`. Colons
 * part the overrides, since `--seats` splits on commas. Its `id` is the spec with the
 * overrides in path order, so the same overrides in any order give the same id. A plain
 * name gives the named profile itself.
 */
export function resolveProfile(spec: string): MasterProfile {
  const [name, ...overrides] = spec.split(":").map((part) => part.trim());
  const fail = (problem: string): never => {
    throw new Error(
      `${problem} in policy "${spec}" — expected random, or one of ${Object.keys(PROFILES).join(", ")}` +
        ` as name or name:path=value:path=value, each value a number and each path one of: ${PROFILE_PATHS.join(", ")}`,
    );
  };
  if (!Object.hasOwn(PROFILES, name)) fail(`unknown policy "${name}"`);
  const base = PROFILES[name as keyof typeof PROFILES];
  if (overrides.length === 0) return base;

  const values = new Map<string, number>();
  for (const override of overrides) {
    const at = override.indexOf("=");
    const path = at < 0 ? override : override.slice(0, at);
    const text = at < 0 ? "" : override.slice(at + 1).trim();
    if (!PROFILE_PATHS.includes(path)) fail(`unknown path "${path}"`);
    if (text === "" || !Number.isFinite(Number(text)))
      fail(`"${path}" needs a number, not "${text}"`);
    if (values.has(path)) fail(`"${path}" is set twice`);
    values.set(path, Number(text));
  }

  const paths = [...values.keys()].sort();
  const profile = structuredClone(base) as MasterProfile;
  for (const path of paths) {
    const keys = path.split(".");
    let node = profile as unknown as Tree;
    for (const key of keys.slice(0, -1)) node = node[key] as Tree;
    node[keys[keys.length - 1]] = values.get(path);
  }
  profile.id = [name, ...paths.map((path) => `${path}=${values.get(path)}`)].join(":");
  return frozen(profile);
}
