import type { Ruleset } from "./ruleset";
import type { GameDefinition } from "./definition";
import type { ActiveLaw, AssemblySession, PoliticianId, TallyMonument } from "./assembly/types";

/** A seat. A match plays the first `ruleset.seats` ids (four when absent), and every
 *  record keyed by seat holds that match's seats only (`seatsOf`). */
export type PlayerId = "0" | "1" | "2" | "3" | "4";

/** `oracle` is a cosmetic hole in the map (Delphi): no resource, 0 slots, and it can
 *  never host a settlement, so it can never be a contiguity link — a permanent split
 *  that expansion must route around (Phase 2, terrain-economy.md). */
export type Terrain = "mountain" | "hill" | "forest" | "plains" | "oracle";

/** What a player stockpiles. Happiness is not here: it is a level read off the board
 *  each turn and never held (see game/happiness.ts). */
export type Resource = "wood" | "stone" | "gold" | "food" | "influence";

/** A resource or happiness: what a Law, a card or an icon can name. */
export type Stat = Resource | "happiness";

export type MaterialResource = Exclude<Resource, "influence">;

/** What the bank exchanges against gold (roadmap-appendix D6/Q14): the tile-yield
 *  materials. Gold is the unit of account and influence is civic: neither is traded. */
export type TradableMaterial = Exclude<MaterialResource, "gold">;

export type PopType = "citizens" | "freemen" | "slaves";

export type SettlementKind = "capital" | "city" | "colony";

export type Phase =
  "setupIdeas" | "setupCapital" | "setupCity" | "setupColony" | "gameplay" | "gameOver";

/** How the terrain deck is laid onto the board: a seeded shuffle over one disc
 *  (`continental`), seeded islands in groups (`archipelago`, game/archipelago.ts), or the
 *  fixed authored layout the tests and the scripted opening use (`scenario`). */
export type BoardLayout = "continental" | "archipelago" | "scenario";

/** The scoreboard metrics victory cards race on (see game/victory.ts). `voice` is the
 *  count of standing Laws a player authored. */
export type VictoryMetric = "cities" | "pops" | "citizens" | "gold" | "happiness" | "voice";

/** Why the game ended: a player held enough victory cards, or the last year passed
 *  (`deckExhausted`, named when the deck's end was the game's end). */
export type GameOverReason = "victoryRace" | "deckExhausted";

export type BuildingId = "marketplace" | "estate" | "forum" | "temple" | "granary" | "port";

/** The seven coastal luxury goods (rules.md, Luxury goods): 2n − 1 for four seats. */
export type LuxuryGoodId =
  "tyrian-dye" | "pearls" | "coral" | "glassware" | "incense" | "fine-linen" | "silphium";

export interface LuxuryGoodDefinition {
  id: LuxuryGoodId;
  name: string;
  /** One line of flavour for the Codex and the map marker's tooltip. */
  flavour: string;
}

/**
 * One luxury good standing on the board — a physical, unique object with at most
 * one owner, seated at a shared two-tile coastal vertex (Q31/Q45).
 *
 * Whether it is ACTIVE is never stored: activity is derived in one place
 * (`game/luxury.ts`) from ownership and suppression, so no state can say "active
 * but suppressed" (Q48's denial seam, unused today).
 */
export interface LuxuryAsset {
  /** Stable match-local identity (`luxury-N`) — the handle trade and denial use. */
  id: string;
  goodId: LuxuryGoodId;
  /** The canonical shared vertex it sits at (game/mapTopology.ts). */
  vertexId: string;
  /** The two adjacent coastal tiles a Port can claim it from. */
  tileIds: [string, string];
  owner: PlayerId | null;
  /** The settlement whose Port first claimed it. Stays put when trade later moves
   *  `owner` — a tile id alone cannot name one settlement on a shared tile — and clears
   *  with the owner when the good goes back to the board. */
  claimedAtSettlementId: string | null;
  /** Turns of denial remaining (future Directives mutate this; 0 = untouched). */
  suppressedTurns: number;
  /** The year this good last counted toward a free card. A good counts toward one a
   *  year, whoever holds it, so lending it round the table draws no second card. */
  cardYear: number | null;
}

export type Resources = Record<Resource, number>;

export type Pops = Record<PopType, number>;
/** The pops Grow can add. Citizens come only by promotion. */
export type GrowablePop = Exclude<PopType, "citizens">;

export type UnrestTokenChange = "placeOne" | "clearOne" | "clearAll";

export type EventEffect =
  | { type: "resourceDelta"; resource: Resource; amount: number }
  | { type: "addPops"; pop: GrowablePop; amount: number; target: "ownedSettlementWithCapacity" }
  | { type: "unrestTokens"; change: UnrestTokenChange };

export interface EventCard {
  id: string;
  name: string;
  count: number;
  text: string;
  /**
   * The card's own voice — presentation only, never a rule.
   *
   * `text` is the mechanical sentence and stays the single source of what the
   * card DOES; this is the one or two lines that say what it feels like. No
   * reducer, query, cost, probability or simulation policy may read it, and a
   * card that has none simply omits it — the flavour slot is skipped, not
   * blanked. Authored in `data.ts`; see `PendingPlayerEventModal` for the slot.
   */
  flavor?: string;
  effects: EventEffect[];
}

export type EventDeck = EventCard[];

/** The one term of income or happiness a year card zeroes for the whole table. */
export type YearTerm =
  | "plainsFood"
  | "forestWood"
  | "mountainStone"
  | "freemenGold"
  | "citizenInfluence"
  | "luxuryHappiness";

/** What a year card does: zero one term for the year, or move every realm's Unrest
 *  tokens once when it is revealed. */
export type YearCardEffect =
  | { type: "zeroTerm"; term: YearTerm }
  | { type: "unrestTokens"; change: Exclude<UnrestTokenChange, "clearOne"> };

/** A card of the year deck, the game's clock. One is revealed as each year opens and
 *  stands until the year turns. */
export interface YearCard {
  id: string;
  name: string;
  count: number;
  /** The rule sentence: what the card does this year. */
  text: string;
  /** Presentation only, as on an {@link EventCard}. */
  flavor?: string;
  effect: YearCardEffect;
}

// ── The development deck (docs/plans/development-deck.md) ────────────────────────────

export type DevCardId =
  | "foraging"
  | "woodcutters"
  | "quarry-gang"
  | "bountiful-harvest"
  | "civic-feast"
  | "tunny-run"
  | "timber-raft"
  | "marble-block"
  | "caravan"
  | "settlers"
  | "captives"
  | "master-builder"
  | "festival-day"
  | "raiders"
  | "agitators"
  | "informer";

/** A yield resolves on the draw. A held card goes to the hand, and a rival card is a
 *  held card played on a rival its holder picks. */
export type DevCardKind = "yield" | "held" | "rival";

/** What a development card does, to its holder or, on a rival card, to the rival. */
export type DevCardEffect =
  /** `amount` of a resource, once or for each of the seat's settlements or pops. More
   *  than one resource is a choice, made when the card is played. */
  | { type: "gain"; resources: Resource[]; amount: number; per?: "settlement" | "pop" }
  /** A pop in one of the seat's settlements with room. */
  | { type: "addPop"; pop: GrowablePop }
  /** The seat's next building or colony upgrade this turn costs `amount` less of one of
   *  `resources`, chosen when the card is played. */
  | { type: "buildDiscount"; resources: Resource[]; amount: number }
  | { type: "unrestTokens"; change: "placeOne" | "clearOne" }
  /** Up to `amount` of one of `resources` the rival holds. */
  | { type: "raid"; resources: Resource[]; amount: number }
  /** The rival discards a held card drawn at random. */
  | { type: "discardHeld" };

export interface DevCard {
  id: DevCardId;
  name: string;
  count: number;
  kind: DevCardKind;
  /** The rule sentence: what the card does. */
  text: string;
  /** Presentation only, as on an {@link EventCard}. */
  flavor?: string;
  effect: DevCardEffect;
}

/** A card in a seat's hand: its instance id (`caravan#2`) and the turn it came into the
 *  hand. A card is never played on the turn it was drawn or received. */
export interface HeldDevCard {
  id: string;
  turn: number;
}

export interface PendingHunger {
  playerID: PlayerId;
  unfed: number;
}

export interface PendingPlayerEvent {
  card: EventCard;
  playerID: PlayerId;
}

/** What a tile's working slaves make. The tile prints no amount: a slave on an open
 *  slot makes 1 of it (v2 work slots). */
export interface TileResource {
  type: MaterialResource;
}

// ── Event tables ─────────────
//
// Dice-and-table as one reusable, data-driven component: a table is content data and
// `rollOnTable` (game/tables.ts) is the only engine seam. The riot is the one table.

export type EventTableId = "riot";

/** The closed effect vocabulary a table row may apply. Each effect with an impossible
 *  happy path carries its explicit fallback (no building → pops). */
export type TableEffect =
  | { type: "losePops"; count: number }
  | { type: "loseResource"; resource: Resource; amount: number; popLossIfShort?: number }
  | { type: "destroyBuilding"; popLossFallback: number }
  | { type: "none" };

export interface EventTableRow {
  /** The die face this row answers to (1–6; modified rolls clamp into this range). */
  roll: number;
  label: string;
  effects: TableEffect[];
}

export type RiotInsuranceId = "breadDole" | "concession" | "patronage";

/** A pre-roll insurance slot: pay the cost before the die, add +1 to the roll.
 *  The concession is special — its price is a forced demotion, not resources. */
export interface TableInsuranceOption {
  id: RiotInsuranceId;
  label: string;
  cost: Partial<Resources>;
  /** The concession: buying it demotes one pop (free — the mob forces it). */
  demotesPop?: boolean;
  modifier: number;
}

export interface EventTableDefinition {
  id: EventTableId;
  name: string;
  flavor: string;
  /** Die size — table data, defaulting to 6. Modified rolls clamp into 1..die. */
  die?: number;
  rows: EventTableRow[];
  insurance?: TableInsuranceOption[];
}

/** A riot at a committed turn end: blocks handoff until insurance and the roll
 *  resolve. Ordinary actions and another endTurn are illegal. */
export interface PendingRiot {
  playerID: PlayerId;
  boughtInsurance: RiotInsuranceId[];
  /** The Unrest tokens the riot cleared when it started, for the riot sheet. */
  tokensCleared: number;
  /** Where the concession demoted its citizen, once declared. */
  concessionTileId: string | null;
  /** Set once the die is cast and the row takes pops the seat may pay for in held cards:
   *  the riot waits while the seat answers them, one pop at a time. */
  losses: RiotLosses | null;
}

/** How a seat answers one pop a riot would take: lose it, or discard a held card drawn
 *  at random. */
export type RiotPay = "pop" | "card";

/** A riot's pops after its roll, while the seat answers them. */
export interface RiotLosses {
  /** Pops still to answer. */
  owed: number;
  /** The pops taken so far, and the held cards discarded in place of the others. */
  left: PopLeave[];
  cards: DevCardId[];
  /** The roll's Chronicle line, which takes the riot's moment once every pop is answered. */
  line: number;
  /** Everything the riot has taken so far, each with its count before and after. */
  taken: TableLoss[];
}

/** The last table roll, kept on state so the UI can show the outcome after the move
 *  resolves (moves are synchronous — the modal reads this, never re-rolls). */
export interface TableRollRecord {
  tableId: EventTableId;
  playerID: PlayerId;
  /** Natural d6. */
  roll: number;
  /** After insurance/tier modifiers, clamped to 1–6 — the row that landed. */
  modified: number;
  modifier: number;
  rowLabel: string;
  /** Human-readable lines for each applied effect. */
  outcomes: string[];
  /** The stocks and buildings the row took, each with its count before and after. */
  taken: TableLoss[];
  year: number;
}

/**
 * One thing a riot or a revolt took, with its count before and after, for the seat's
 * loss card: a stock, a building (the settlement's count of them), a settlement's pops of
 * one class, or the held cards given up in place of pops.
 */
export type TableLoss =
  | { kind: "stock"; resource: Resource; from: number; to: number }
  | { kind: "building"; building: BuildingId; tileId: string; from: number; to: number }
  | { kind: "pops"; tileId: string; pop: PopType; from: number; to: number }
  | { kind: "cards"; from: number; to: number };

/** Per-material bank rates: `sell` materials buy 1 gold; 1 material costs `buy` gold.
 *  Derived once at game creation (roadmap-appendix Q14) and static all game. */
export type BankRates = Record<TradableMaterial, { sell: number; buy: number }>;

export interface Settlement {
  /** Stable match-local identity used by persistence and future ownership transfers. */
  id: string;
  /** Location is explicit because a tile may contain settlements owned by several seats. */
  tileId: string;
  owner: PlayerId;
  kind: SettlementKind;
  buildings: BuildingId[];
  pops: Pops;
}

/** A building either raises one class column's printed value in its settlement or
 *  states one flat fact. The Port's fact is its luxury claim, so it has no effect row. */
export type BuildingEffect =
  | {
      /** Every pop of `pop` here makes `amount` instead of 1. For slaves that is the
       *  working slaves, so it pays nothing on a hill. */
      type: "classOutput";
      pop: PopType;
      amount: number;
    }
  | {
      type: "income";
      resource: Resource;
      amount: number;
    }
  | {
      type: "happiness";
      amount: number;
    };

/** One of each per settlement. */
export interface BuildingDefinition {
  id: BuildingId;
  name: string;
  cost: Partial<Resources>;
  effects: BuildingEffect[];
  /** A coastal colony may raise it. Every other building needs a city. */
  colony?: true;
  /** Its fact is the luxury goods beside it: it needs the coast and a good beside it,
   *  claims one still unclaimed, and the build names which. Its holder's goods count
   *  only while one stands beside them. */
  claimsLuxury?: true;
  /** Needs a tile whose slaves make something, so it cannot stand on a hill. */
  needsYield?: true;
}

export interface HexTile {
  id: string;
  q: number;
  r: number;
  terrain: Terrain;
  /** One pool shared by buildings and working slaves (v2 work slots): each building
   *  takes a slot, each open slot holds one working slave. */
  slots: number;
  /** What a working slave makes here, or `null` on terrain where slaves make nothing
   *  (hills, oracle). */
  resource: TileResource | null;
  settlements: Settlement[];
}

export interface HegemonyBoard {
  tiles: HexTile[];
  /** The board's luxury goods — board-level, never duplicated into player buckets:
   *  a good is one physical object with at most one owner (rules.md, Luxury goods). */
  luxuries: LuxuryAsset[];
}

export interface PlayerState {
  nationalIdeas: import("./ideaTypes").NationalIdeaOwnership[];
  id: PlayerId;
  name: string;
  resources: Resources;
  /** Derived location index for board traversal; persistent references use Settlement.id. */
  settlements: string[];
  /** Income collected this year. Cleared when the year turns, so it also says whose
   *  next income still falls under this year's card. */
  collectedThisTurn: boolean;
  grownSettlementsThisTurn: string[];
  /** Unrest tokens on this realm: the one part of happiness that is board state.
   *  Cards, Laws and Directives place them; a riot, a revolt or a kind card clears
   *  them. Each takes 1 from the level and none can be bought off. */
  unrestTokens: number;
  /** Running total of pops lost to riots and revolts — surfaced in the ledger. */
  popsLostToUnrest: number;
  /** Running total of revolts this realm has been through. */
  revolts: number;
  /** Running total of pops that left unfed at turn end. */
  popsLostToHunger: number;
  /** Running total of pops gained inorganically from event cards (the `addPops`
   *  effect) — the ledger's "Gained" stat, paired with deaths. */
  popsGainedFromEvents: number;
  /** Uses this turn of the actions under a per-turn cap (`ruleset.turnCaps`): the Dole,
   *  calm and the ladder. Growing counts per settlement, in `grownSettlementsThisTurn`.
   *  The calm count is also the calm bought this year: each use adds to the level until
   *  the year turns, and it is never banked. Reset with the turn flags. */
  doleUsesThisTurn: number;
  calmUsesThisTurn: number;
  ladderUsesThisTurn: number;
  /** Once-per-turn throttles: one development card bought and one played, one paid pop
   *  move. Reset with the turn flags. */
  devCardBoughtThisTurn: boolean;
  devCardPlayedThisTurn: boolean;
  moveUsedThisTurn: boolean;
  /** What Master builder takes off the seat's next building or colony upgrade this
   *  turn, in the resource picked when it was played; empty when no discount stands.
   *  Reset with the turn flags. */
  buildDiscount: Partial<Resources>;
  /** Turns of income Stratokles's General Strike has taken away. Decremented at the
   *  moment income would have been collected, so the strike costs exactly one turn. */
  incomeSuppressedTurns: number;
}

export interface PopulationTransfer {
  id: string;
  owner: PlayerId;
  /** The seat that traded these pops away: it still owns the settlement they left.
   *  Absent on a move, where the owner holds both ends. */
  giver?: PlayerId;
  /** Set on traded pops whose giver had already collected this year's income: they
   *  have worked this year, so in this year they land after their new owner's income. */
  workedYear?: number;
  fromSettlementId: string;
  toSettlementId: string;
  fromTileId: string;
  toTileId: string;
  pops: Pops;
}

/** What one side of a trade hands over: stocks, luxury goods by asset id, pops, and a
 *  number of held development cards. */
export interface TradeBundle {
  resources: Partial<Resources>;
  goods: string[];
  pops: Pops;
  /** Held development cards, by count only: the giver picks which (TradePlaces.cards). */
  cards: number;
  /** Stocks handed over now and again every later year, at the giver's own income: a
   *  deal (rules.md, Standing deals). */
  yearly?: Partial<Resources>;
  /** Goods lent, by asset id: the taker counts them while the deal stands, the giver
   *  keeps them. */
  lent?: string[];
}

/** How long lent goods stay: through the borrower's next turn, or until the deal ends. */
export type LeaseLength = "turn" | "standing";

/** An offer's terms, read from the offering seat: what it gives and what it gets. */
export interface TradeTerms {
  give: TradeBundle;
  get: TradeBundle;
  /** The lent goods' length, both ways; standing when unnamed. */
  lease?: LeaseLength;
}

/** A good lent in a deal. Its owner lends it; the borrower counts it. */
export interface DealLoan {
  assetId: string;
  borrower: PlayerId;
  length: LeaseLength;
  /** A one-turn loan's turn, once the borrower's turn has begun: it goes back at that
   *  turn's end. Null until then, and for a standing loan. */
  turn: number | null;
}

/** What a seat owed its partner and paid, summed over its short settlements since the
 *  partner last answered. */
export interface DealShortfall {
  owed: Partial<Resources>;
  paid: Partial<Resources>;
}

/** A seat's latest settlement of a deal: the year and what it paid then. */
export interface DealSettlement {
  year: number;
  paid: Partial<Resources>;
}

/**
 * A standing deal between two seats (rules.md, Standing deals). Its first exchange
 * happened when it was made. From the next year each seat settles once a year at its
 * own income: it pays its yearly line and takes what its partner has paid.
 */
export interface Deal {
  id: string;
  /** The offering seat, then its partner. */
  seats: [PlayerId, PlayerId];
  /** What each seat hands the other every year. */
  yearly: Partial<Record<PlayerId, Partial<Resources>>>;
  loans: DealLoan[];
  /** The year it was made, whose exchange it made then. */
  madeYear: number;
  /** The last year it settles, once a seat ends it; null while it stands. */
  endsYear: number | null;
  /** A seat that paid short, by seat: its partner answers at its next income. */
  short: Partial<Record<PlayerId, DealShortfall>>;
  /** What each seat's partner has paid and the seat has not yet taken, by the seat it
   *  waits for. A payment leaves its payer's stock and waits here, so a seat takes only
   *  what was paid. */
  waiting: Partial<Record<PlayerId, Partial<Resources>>>;
  /** Each seat's latest settlement: a deal that ends at once hands back a payment its
   *  partner has not matched that year. */
  settled: Partial<Record<PlayerId, DealSettlement>>;
}

/** What a seat names for its own side of a trade: where the pops it gives leave, where
 *  the pops it gets arrive, and which held cards it gives. Each is needed only when such
 *  pops or cards trade. */
export interface TradePlaces {
  from?: string;
  to?: string;
  /** The held cards it hands over, by instance id: its own pick, made as it offers,
   *  counters, accepts or takes a counter. Projections hide it from every other seat, so
   *  a seat may promise one card and hand over another. */
  cards?: string[];
}

/** An answer that stays on the offer: an accept settles at once, so it never does. */
export type TradeReply =
  | { kind: "decline" }
  /** Terms of the recipient's own, read from the offering seat like the offer's. */
  | { kind: "counter"; terms: TradeTerms; places: TradePlaces };

export type TradeAnswer = { kind: "accept"; places: TradePlaces } | TradeReply;

/** An open offer. Every seat sees it; only the seats in `to` answer, and the first to
 *  accept trades. */
export interface TradeOffer {
  id: string;
  from: PlayerId;
  /** The seats that may answer, in seat order: the ones named, or every rival. */
  to: PlayerId[];
  /** The offer named no seat and went to the table. */
  toTable: boolean;
  terms: TradeTerms;
  /** The offering seat's settlements for its traded pops, named as it offers. */
  places: TradePlaces;
  answers: Partial<Record<PlayerId, TradeReply>>;
}

/** The classes hunger can send away: free pops that eat. Slaves eat nothing. */
export type HungerPop = "freemen" | "citizens";

/** One pop leaving one settlement. A hunger choice lists one entry per pop. */
export type HungerLeave = { tileId: string; pop: HungerPop };

/** One pop of any class leaving one settlement: a riot's or a revolt's loss. */
export type PopLeave = { tileId: string; pop: PopType };

/**
 * A public moment the shell shows a rival as a toast, beside the Chronicle line.
 * Add a kind where the engine writes the line; the shell's toast lane names it.
 */
export type LogMoment =
  | { kind: "hunger"; leave: HungerLeave[] }
  | { kind: "ideaBought"; ideaId: import("./ideaTypes").NationalIdeaId }
  | {
      kind: "riot";
      roll: number;
      modifier: number;
      modified: number;
      rowLabel: string;
      outcomes: string[];
      left: PopLeave[];
      /** Held cards discarded in place of pops, by card. */
      cards: DevCardId[];
      insurance: RiotInsuranceId[];
      concessionTileId: string | null;
      tokensCleared: number;
      /** The seat's happiness level once the riot resolved. */
      level: number;
      /** What it took, before and after. Absent from a save made before it was kept. */
      taken?: TableLoss[];
    }
  | {
      kind: "revolt";
      slaves: number;
      left: PopLeave[];
      tokensCleared: number;
      level: number;
      /** The pops that left, before and after. Absent from a save made before it was kept. */
      taken?: TableLoss[];
    }
  /** A settled trade, its terms read from the offering seat. */
  | { kind: "trade"; from: PlayerId; partner: PlayerId; terms: TradeTerms }
  /** A development card the table sees resolve: a yield on its draw, or a held card
   *  played. `outcome` says what it did. A held card drawn is no moment: it is secret. */
  | {
      kind: "devCard";
      cardId: DevCardId;
      played: boolean;
      target?: PlayerId;
      outcome: string;
      /** The turn it resolved on, and what it did to the rival it was played on ("-3 wood").
       *  Absent from a save made before they were kept. */
      turn?: number;
      change?: string;
    }
  /** The free card at the end of a seat's turn, at a standing level of `level`. A yield
   *  names itself and what it gave; a held card stays secret. */
  | { kind: "freeCard"; level: number; card?: DevCardId; outcome?: string }
  /** A Fate card resolved, on the turn it was: the map shows it until that turn ends. It
   *  raises no toast, and a card declined or discarded leaves none. `change` is what it did
   *  to its seat ("-2 food") and `tileId` where its pop went. */
  | { kind: "playerEvent"; cardId: string; turn: number; change: string; tileId?: string }
  /** The year's card, turned: it tags the Chronicle line and raises no toast. */
  | { kind: "yearCard"; cardId: string };

export interface LogEntry {
  id: string;
  /** The year the line was written in. */
  year: number;
  message: string;
  /**
   * Which seat this line concerns.
   *
   * Deliberately "about", not "actor": the chronicle's filter asks *show me the
   * lines that matter to this player*, and half of those are things done TO them
   * — a directive landing, a mob taking a pop. A line's subject is the useful
   * answer; the deed's author is already named in the sentence.
   *
   * Before this field the frontend worked it out by checking whether the message
   * STARTED WITH a player's name — a heuristic that silently mis-filed every line
   * phrased the other way round, and that would have broken outright the first
   * time a seat was renamed. Optional so old saves still load; the frontend keeps
   * the prefix check as a fallback for entries that predate it.
   *
   * Nothing in the rules reads it.
   */
  about?: PlayerId;
  /** Set when the line is a moment the shell toasts to the other seats. */
  moment?: LogMoment;
}

/**
 * The game's random streams, each a serialized mulberry32 state. Chance is split so
 * one source never moves another: an extra die roll cannot change which cards a later
 * reshuffle deals, and one deck's reshuffle cannot change another's.
 */
export interface RandomStreams {
  /** Die rolls and chance picks: a building destroyed, a held card discarded. */
  dice: number;
  /** One per deck that shuffles its discards back in, advanced only by that deck. */
  years: number;
  playerEvents: number;
  devCards: number;
  politicians: Record<PoliticianId, number>;
}

export interface HegemonyState {
  /** Persisted compatibility contract. These values are immutable for the match. */
  engineVersion: string;
  stateSchemaVersion: number;
  commandSchemaVersion: number;
  /** Monotonic source for stable match-local entity identities. */
  nextEntityId: number;
  phase: Phase;
  currentPlayer: PlayerId;
  turn: number;
  /** The seed this game was created from — shown in the UI, embedded in bug reports. */
  seed: number;
  /** The player who opens the current year; the seat moves on one each year. */
  yearOpener: PlayerId;
  /** Set when the game ends — the victor of the race, or the exhaustion tally. */
  winner: PlayerId | null;
  gameOverReason: GameOverReason | null;
  /** How the board was generated, so the UI can say so. */
  boardLayout: BoardLayout;
  /** Tunable balance values for this game (difficulty / handicaps / modules). */
  ruleset: Ruleset;
  /** Frozen rules and content package selected when this match was created. */
  definition: GameDefinition;
  /** Stable identity duplicated at the state boundary for cheap mismatch checks. */
  definitionId: string;
  board: HegemonyBoard;
  players: Record<PlayerId, PlayerState>;
  transfers: PopulationTransfer[];
  /** Open trade offers, oldest first. On a turn they are the turn's seat's; in the
   *  Assembly's preparation any seat's. */
  offers: TradeOffer[];
  /** Offers each seat has made in this trading window, the turn or the preparation.
   *  No rule limits offers; the bots read this to limit their own. */
  offersMade: Partial<Record<PlayerId, number>>;
  /** Standing deals, oldest first: yearly lines and lent goods. Public. */
  deals: Deal[];
  /** The year deck: fourteen cards in a hidden order, one turned each year. A game
   *  longer than the deck shuffles the discards back in when the pile runs out. */
  yearDrawPile: YearCard[];
  yearDiscardPile: YearCard[];
  playerDrawPile: EventDeck;
  playerDiscardPile: EventDeck;
  /** The development deck by card instance id: the draw pile in its hidden order, the
   *  discards, and each seat's hand. Together they always hold the whole deck. */
  devDrawPile: string[];
  devDiscardPile: string[];
  devHands: Record<PlayerId, HeldDevCard[]>;
  /** This year's card, retained for the final tally. Null before gameplay starts. */
  activeYearCard: YearCard | null;
  lastPlayerEvent: EventCard | null;
  pendingPlayerEvent: PendingPlayerEvent | null;
  /** A riot blocking the committed turn's handoff until it resolves. */
  pendingRiot: PendingRiot | null;
  /** Hunger waiting on its seat: it ended its turn `unfed` food short, and chooses
   *  which freemen or citizens leave before the riot check and the hand-off. */
  pendingHunger: PendingHunger | null;
  /** The most recent event-table roll, for the UI's outcome display. */
  lastTableRoll: TableRollRecord | null;
  /** This game's bank rates — derived from the board at creation, static after. */
  bank: BankRates;
  /** The year being played, from 1. A year is one turn for every seat. */
  year: number;
  /** Where each random stream stands, so every draw is reproducible from the seed. */
  rng: RandomStreams;
  log: LogEntry[];

  // ── The Assembly ────────────────
  //
  // Politician power, descriptive patrons and Voice are all board-derived.

  /** The Assembly in session. Non-null SUSPENDS the turn machine, so no click can
   *  open or dismiss it. */
  assembly: AssemblySession | null;
  /** Standing Laws — the stelae in the agora. Consulted by the income, cost, bank and
   *  happiness pipelines through `assembly/laws.ts`. */
  activeLaws: ActiveLaw[];
  /** Stratokles's permanent monuments: momentum, never rules. They take no Law-cap
   *  slot and can never be repealed, so his track only ever rises. */
  tallyMonuments: TallyMonument[];
  /** Each politician's undrawn cards and their discards, by card id. */
  politicianDecks: Record<PoliticianId, string[]>;
  politicianDiscards: Record<PoliticianId, string[]>;
  /** Monotonic enactment counter, so "the most recently enacted Law" is exact even
   *  when two pass in the same assembly. */
  lawOrder: number;
  /** Authored resolutions passed, Directives included. For telemetry and the
   *  Assembly's record; Voice reads the standing Laws instead. */
  assemblyPassedByPlayer: Record<PlayerId, number>;
  /** Rival targeted by a passed Isonomia; consumed when the next Assembly convenes. */
  pendingIsonomiaTarget: PlayerId | null;
  /** Each seat's kept Law, by card id: a Law still blocked at its turn on the ballot, which
   *  the seat may propose at the next sitting with no draw. Public: it was read out. */
  keptLaws: Record<PlayerId, string | null>;
  /** How many assemblies have convened — the panel's "Nth of the game" subtitle. */
  assembliesHeld: number;
}
