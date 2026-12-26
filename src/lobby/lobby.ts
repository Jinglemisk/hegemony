import { ARCHIPELAGO_LIMITS } from "../game/archipelago";
import type { ArchipelagoLimits } from "../game/archipelago";
import { SEAT_IDS } from "../game/data";
import { DEFAULT_RULESET, GAME_MODES, boardRulesetPatch, defaultGoods } from "../game/ruleset";
import { DEFAULT_SEATS, SEAT_COUNTS } from "../game/seats";
import type { GameModeId, RulesetPatch } from "../game/ruleset";
import type { BoardLayout, PlayerId, Resource } from "../game/types";

/**
 * The lobby: who sits at the table, how each seat looks, and the game's settings, up
 * to the moment the host begins. Like the engine it is one pure transition,
 * `reduceLobby(state, actor, command)`, which checks the actor's right to each change
 * and returns a new state or a reason. The browser runs it locally today; the game
 * server will run the same function and broadcast the state, so remote seats (join,
 * ready, leave) are already here, waiting for a transport.
 *
 * Seat order is turn order: seat i plays as player i. The table holds as many seats as
 * the settings' count, two to five.
 */

/** Who plays a seat. `here`: a person at the host's screen (hotseat). `bot`: the
 *  browser's bot. `open`: waiting for someone online. `remote`: an online person
 *  holds it. */
export type SeatControl = "here" | "bot" | "open" | "remote";
export type BotLevel = "easy" | "medium" | "master";
/** Eight coins for five seats; the fifth glaze is a placeholder until the owner picks it. */
export type CoinId = "owl" | "horse" | "turtle" | "lion" | "wolf" | "dolphin" | "crab" | "bee";
export type GlazeId = "kyanos" | "melas" | "porphyra" | "kinnabari" | "prasinos";

/** A new seat takes the first coin no seat holds, so the fifth seat's is the wolf. */
export const COIN_IDS: readonly CoinId[] = [
  "owl",
  "horse",
  "turtle",
  "lion",
  "wolf",
  "dolphin",
  "crab",
  "bee",
];
/** The name a seat plays under when none is typed: its coin's own. */
export const COIN_NAMES: Record<CoinId, string> = {
  owl: "Damon",
  horse: "Nikos",
  turtle: "Theron",
  lion: "Kyros",
  wolf: "Lykos",
  dolphin: "Arion",
  crab: "Karkinos",
  bee: "Melissos",
};
export const GLAZE_IDS: readonly GlazeId[] = [
  "kyanos",
  "melas",
  "porphyra",
  "kinnabari",
  "prasinos",
];
export const BOT_LEVELS: readonly BotLevel[] = ["easy", "medium", "master"];
export const BOARDS: readonly BoardLayout[] = ["archipelago", "continental", "scenario"];
export const NAME_MAX = 14;

/** The member id of the person at the host's screen. A remote member's id is the
 *  server's. */
export const HOST = "host";

export type LobbySeat = {
  control: SeatControl;
  /** As typed; blank plays under the coin's name. */
  name: string;
  coin: CoinId;
  glaze: GlazeId;
  /** Kept while the seat is a person, so switching back restores it. */
  bot: BotLevel;
  /** The remote member holding the seat. */
  member?: string;
  /** A remote member's consent to begin; the host's own seats need none. */
  ready: boolean;
};

export type Span = { min: number; max: number };

export type LobbySettings = {
  board: BoardLayout;
  seed: number;
  /** How many seats play, two to five; the table holds that many. */
  seats: number;
  mode: GameModeId;
  /** The game's length in years; null is Open: the race alone ends it, with the
   *  engine's safety stop at Year 40. */
  years: number | null;
  /** Minutes a person's turn may run before it ends itself; 0 is off. A table setting,
   *  not a rule: the engine never sees it. */
  turnTimer: number;
  cardsToWin: number;
  /** What each settlement makes every income, by resource, on top of its people. */
  baseIncome: Record<Resource, number>;
  /** Luxury goods on the coasts, and whether they are seated at random. */
  goods: number;
  randomGoods: boolean;
  /** The Archipelago's two word presets: how its land is cut, and how far apart it lies. */
  islands: IslandsPreset;
  spread: SpreadPreset;
  /** Continental's: colonies one tile holds, and founding on any coast. */
  coloniesPerTile: number;
  leapfrog: boolean;
};

/** The rules a lobby can change, as the game is designed: the defaults. Every value is the
 *  engine's own default. */
export type LobbyRules = Omit<LobbySettings, "board" | "seed" | "seats">;
export const INCOME_RESOURCES: readonly Resource[] = ["wood", "stone", "gold", "food", "influence"];
export const DEFAULT_RULES: LobbyRules = {
  mode: "standard",
  years: DEFAULT_RULESET.victory.years,
  turnTimer: 0,
  cardsToWin: DEFAULT_RULESET.victory.cardsToWin,
  baseIncome: Object.fromEntries(
    INCOME_RESOURCES.map((resource) => [
      resource,
      DEFAULT_RULESET.economy.baseIncome[resource] ?? 0,
    ]),
  ) as Record<Resource, number>,
  goods: DEFAULT_RULESET.economy.luxury.coastalGoods,
  randomGoods: DEFAULT_RULESET.economy.luxury.randomPlacement,
  islands: "mixed",
  spread: "moderate",
  coloniesPerTile: boardRulesetPatch("continental")?.placement?.maxColoniesPerTile ?? 2,
  leapfrog: DEFAULT_RULESET.placement.coastalLeapfrog,
};

/** The default rules at a table of `seats`: its goods follow the count. */
export function defaultRules(seats: number): LobbyRules {
  return { ...DEFAULT_RULES, goods: defaultGoods(seats) };
}

/** The values each one-number rule offers; a length of null is Open. */
export const CHOICES = {
  years: [6, 12, 14, 18, null],
  turnTimer: [0, 1, 2, 5],
  cardsToWin: [2, 3, 4],
  goods: [3, 4, 5, 6, 7],
  coloniesPerTile: [1, 2],
} as const satisfies Partial<Record<keyof LobbyRules, readonly (number | null)[]>>;

/** What base income each resource may take. */
export const INCOME_CHOICES = [0, 1, 2] as const;

/**
 * The Archipelago's presets, in words, each binding the numbers behind it. Measured on
 * 400 generated boards a setting (owner, 2026-12-15): every pair below lays its own board,
 * not the standby one, at least 99 times in 100, and the best start a seat is left with
 * stays within about a quarter of the first pick's at four seats, under a third at five.
 * The land is the terrain deck whatever the preset, so more islands are smaller islands.
 *
 * Two numbers are no longer offered. A channel of one sea cell is a gap inside a group, so
 * groups can never form and every game got the standby board; a channel of three failed
 * on up to a third of seeds. A sea reach of two cannot cross the two-cell channel: every
 * group is cut off, and the start gap doubles.
 */
export type IslandsPreset = "few" | "mixed" | "many";
export type SpreadPreset = "close" | "moderate" | "wide";
export const ISLAND_PRESETS: Record<
  IslandsPreset,
  Pick<ArchipelagoLimits, "islands" | "islandSize" | "islandsPerGroup">
> = {
  few: {
    islands: { min: 4, max: 6 },
    islandSize: { min: 5, max: 9 },
    islandsPerGroup: { min: 1, max: 2 },
  },
  mixed: {
    islands: ARCHIPELAGO_LIMITS.islands,
    islandSize: ARCHIPELAGO_LIMITS.islandSize,
    islandsPerGroup: ARCHIPELAGO_LIMITS.islandsPerGroup,
  },
  many: {
    islands: { min: 9, max: 12 },
    islandSize: { min: 2, max: 5 },
    islandsPerGroup: { min: 3, max: 4 },
  },
};
/** Close: fewer groups and a four-hex sail, so a coast reaches half again as many shores.
 *  Wide: more groups round the board, a little less reach from each coast. */
export const SPREAD_PRESETS: Record<SpreadPreset, { groups: Span; seaReach: number }> = {
  close: { groups: { min: 2, max: 3 }, seaReach: 4 },
  moderate: {
    groups: ARCHIPELAGO_LIMITS.groups,
    seaReach: boardRulesetPatch("archipelago")?.placement?.seaReach ?? 3,
  },
  wide: { groups: { min: 4, max: 5 }, seaReach: 3 },
};

/** Whether settings are ones the lobby can set: a known board and start, offered values,
 *  spans in order and within their limits. */
export function validSettings(settings: LobbySettings): boolean {
  const offered = (Object.keys(CHOICES) as Array<keyof typeof CHOICES>).every((key) =>
    (CHOICES[key] as readonly (number | null)[]).includes(settings[key]),
  );
  const income =
    Boolean(settings.baseIncome) &&
    INCOME_RESOURCES.every((resource) =>
      (INCOME_CHOICES as readonly number[]).includes(settings.baseIncome[resource]),
    );
  return (
    offered &&
    income &&
    Object.hasOwn(ISLAND_PRESETS, settings.islands) &&
    Object.hasOwn(SPREAD_PRESETS, settings.spread) &&
    BOARDS.includes(settings.board) &&
    (SEAT_COUNTS as readonly number[]).includes(settings.seats) &&
    Object.hasOwn(GAME_MODES, settings.mode) &&
    Number.isInteger(settings.seed) &&
    settings.seed >= 0 &&
    settings.seed <= 0xffffffff &&
    typeof settings.randomGoods === "boolean" &&
    typeof settings.leapfrog === "boolean"
  );
}

/** Two values of a rule: numbers and words compare as they are, a span or the base
 *  income key by key. */
function sameRule(a: unknown, b: unknown): boolean {
  if (typeof a !== "object" || a === null || typeof b !== "object" || b === null) return a === b;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return Object.keys({ ...left, ...right }).every((key) => left[key] === right[key]);
}

/** Whether the rules are the defaults, at the table's seat count. */
export function isDefaultRules(settings: LobbySettings): boolean {
  const defaults = defaultRules(settings.seats);
  return (Object.keys(defaults) as Array<keyof LobbyRules>).every((key) =>
    sameRule(settings[key], defaults[key]),
  );
}

/**
 * The ruleset patch the settings make, over the start's own ruleset: the one place the
 * lobby's choices become rules, read by the preview and by match creation alike. A
 * board's rules go in only for that board, and the island limits only when they differ
 * from the generator's, and the seat count only when it is not four, so a game on the default rules
 * keeps the built-in definition.
 */
export function rulesetPatch(settings: LobbySettings): RulesetPatch {
  const patch: RulesetPatch = {
    ...(settings.seats === DEFAULT_SEATS ? {} : { seats: settings.seats }),
    victory: { years: settings.years, cardsToWin: settings.cardsToWin },
    economy: {
      baseIncome: settings.baseIncome,
      luxury: { coastalGoods: settings.goods, randomPlacement: settings.randomGoods },
    },
  };
  if (settings.board === "archipelago") {
    const spread = SPREAD_PRESETS[settings.spread];
    patch.placement = { seaReach: spread.seaReach };
    if (settings.islands !== DEFAULT_RULES.islands || settings.spread !== DEFAULT_RULES.spread) {
      patch.archipelago = { ...ISLAND_PRESETS[settings.islands], groups: spread.groups };
    }
  }
  if (settings.board === "continental") {
    patch.placement = {
      maxColoniesPerTile: settings.coloniesPerTile,
      coastalLeapfrog: settings.leapfrog,
    };
  }
  return boardRulesetPatch(settings.board, patch) ?? patch;
}

export type LobbyState = { seats: LobbySeat[]; settings: LobbySettings };

export type LobbyCommand =
  | { type: "control"; seat: number; control: "here" | "bot" | "open" }
  | { type: "bot"; seat: number; level: BotLevel }
  | { type: "name"; seat: number; name: string }
  | { type: "coin"; seat: number; coin: CoinId }
  | { type: "glaze"; seat: number; glaze: GlazeId }
  /** A new seat order: `order[i]` is the seat that moves to place i. */
  | { type: "order"; order: number[] }
  | { type: "settings"; settings: Partial<LobbySettings> }
  | { type: "join"; seat: number; name: string }
  | { type: "ready"; ready: boolean }
  | { type: "leave" }
  /** The host frees a remote member's seat. */
  | { type: "free"; seat: number };

export type LobbyResult = { ok: true; state: LobbyState } | { ok: false; reason: string };

export function defaultLobby(seed: number): LobbyState {
  return {
    seats: SEAT_IDS.slice(0, DEFAULT_SEATS).map((_, i) => ({
      control: i === 0 ? "here" : "bot",
      name: "",
      coin: COIN_IDS[i],
      glaze: GLAZE_IDS[i],
      bot: "medium",
      ready: false,
    })),
    settings: { board: "archipelago", seed, seats: DEFAULT_SEATS, ...DEFAULT_RULES },
  };
}

/** The table at `count` seats: the last seats leave, or bots join in the first coins and
 *  glazes no seat holds. */
function resize(seats: LobbySeat[], count: number): LobbySeat[] {
  const out = seats.slice(0, count);
  while (out.length < count) {
    const coin = COIN_IDS.find((id) => !out.some((seat) => seat.coin === id))!;
    const glaze = GLAZE_IDS.find((id) => !out.some((seat) => seat.glaze === id))!;
    out.push({ control: "bot", name: "", coin, glaze, bot: "medium", ready: false });
  }
  return out;
}

/** The name a seat plays under: what was typed, or its coin's name. */
export function seatName(state: LobbyState, seat: number): string {
  return state.seats[seat].name.trim() || COIN_NAMES[state.seats[seat].coin];
}

const fail = (reason: string): LobbyResult => ({ ok: false, reason });

export function reduceLobby(state: LobbyState, actor: string, command: LobbyCommand): LobbyResult {
  const host = actor === HOST;
  const own = state.seats.findIndex((seat) => seat.member === actor);
  const seatOf = (index: number) => state.seats[index] as LobbySeat | undefined;
  const set = (index: number, patch: Partial<LobbySeat>): LobbyState => ({
    ...state,
    seats: state.seats.map((seat, i) => (i === index ? { ...seat, ...patch } : seat)),
  });
  // A seat's looks and name: the host for its own seats, a member for theirs.
  const mayDress = (index: number) =>
    seatOf(index) !== undefined && (host ? state.seats[index].control !== "remote" : index === own);

  switch (command.type) {
    case "control": {
      const seat = seatOf(command.seat);
      if (!host) return fail("Only the host seats the table.");
      if (!seat) return fail("No such seat.");
      if (seat.control === "remote") return fail("Free the seat first.");
      return { ok: true, state: set(command.seat, { control: command.control, ready: false }) };
    }
    case "bot": {
      if (!host) return fail("Only the host sets a bot.");
      if (seatOf(command.seat)?.control !== "bot") return fail("That seat is not a bot.");
      return { ok: true, state: set(command.seat, { bot: command.level }) };
    }
    case "name": {
      if (!mayDress(command.seat)) return fail("That seat is not yours to name.");
      return {
        ok: true,
        state: set(command.seat, { name: command.name.slice(0, NAME_MAX) }),
      };
    }
    case "coin":
    case "glaze": {
      if (!mayDress(command.seat)) return fail("That seat is not yours to change.");
      const key = command.type;
      const value = command.type === "coin" ? command.coin : command.glaze;
      const holder = state.seats.findIndex((seat, i) => i !== command.seat && seat[key] === value);
      if (holder < 0) return { ok: true, state: set(command.seat, { [key]: value }) };
      // A remote member's pick is theirs; any other seat's is swapped.
      if (state.seats[holder].control === "remote" && state.seats[holder].member !== actor)
        return fail(`${seatName(state, holder)} holds it.`);
      const mine = state.seats[command.seat][key];
      return {
        ok: true,
        state: {
          ...state,
          seats: state.seats.map((seat, i) =>
            i === command.seat
              ? { ...seat, [key]: value }
              : i === holder
                ? { ...seat, [key]: mine }
                : seat,
          ),
        },
      };
    }
    case "order": {
      if (!host) return fail("Only the host orders the seats.");
      const { order } = command;
      const valid =
        order.length === state.seats.length &&
        [...order].sort((a, b) => a - b).every((seat, i) => seat === i);
      if (!valid) return fail("Not an order of the seats.");
      return { ok: true, state: { ...state, seats: order.map((i) => state.seats[i]) } };
    }
    case "settings": {
      if (!host) return fail("Only the host sets the rules.");
      const settings = { ...state.settings, ...command.settings };
      // The goods follow the seat count unless the table chose its own.
      const before = state.settings.seats;
      if (
        settings.seats !== before &&
        command.settings.goods === undefined &&
        state.settings.goods === defaultGoods(before)
      )
        settings.goods = defaultGoods(settings.seats);
      if (!validSettings(settings)) return fail("Not a setting the game has.");
      const leaving = state.seats.findIndex(
        (seat, i) => i >= settings.seats && seat.control === "remote",
      );
      if (leaving >= 0) return fail(`Free ${seatName(state, leaving)}'s seat first.`);
      // A changed rule asks every remote member to agree again.
      return {
        ok: true,
        state: {
          settings,
          seats: resize(state.seats, settings.seats).map((seat) =>
            seat.ready ? { ...seat, ready: false } : seat,
          ),
        },
      };
    }
    case "join": {
      if (host) return fail("The host plays at this screen.");
      if (own >= 0) return fail("You already hold a seat.");
      if (seatOf(command.seat)?.control !== "open") return fail("That seat is not open.");
      return {
        ok: true,
        state: set(command.seat, {
          control: "remote",
          member: actor,
          name: command.name.slice(0, NAME_MAX),
          ready: false,
        }),
      };
    }
    case "ready": {
      if (own < 0) return fail("You hold no seat.");
      return { ok: true, state: set(own, { ready: command.ready }) };
    }
    case "leave": {
      if (own < 0) return fail("You hold no seat.");
      return { ok: true, state: set(own, { control: "open", member: undefined, ready: false }) };
    }
    case "free": {
      if (!host) return fail("Only the host frees a seat.");
      if (seatOf(command.seat)?.control !== "remote") return fail("No one online holds that seat.");
      return {
        ok: true,
        state: set(command.seat, { control: "open", member: undefined, ready: false }),
      };
    }
  }
}

/** Why the host cannot begin yet, or null. */
export function startBlocker(state: LobbyState): string | null {
  const open = state.seats.filter((seat) => seat.control === "open").length;
  if (open) return open === 1 ? "A seat is open." : `${open} seats are open.`;
  const waiting = state.seats.findIndex((seat) => seat.control === "remote" && !seat.ready);
  if (waiting >= 0) return `Waiting for ${seatName(state, waiting)} to be ready.`;
  const names = state.seats.map((_, i) => seatName(state, i).toLowerCase());
  const twin = names.findIndex((name, i) => names.indexOf(name) !== i);
  if (twin >= 0) return `Two seats are called ${seatName(state, twin)}.`;
  return null;
}

/* ---- blazons: the Greek letter on every owner mark ---------------------------- */

// prettier-ignore
const GREEK: ReadonlyArray<[string, string]> = [
  ["th", "Θ"], ["ph", "Φ"], ["ps", "Ψ"], ["ch", "Χ"], ["kh", "Χ"],
  ["a", "Α"], ["b", "Β"], ["c", "Κ"], ["d", "Δ"], ["e", "Ε"], ["f", "Φ"], ["g", "Γ"],
  ["h", "Η"], ["i", "Ι"], ["j", "Ι"], ["k", "Κ"], ["l", "Λ"], ["m", "Μ"], ["n", "Ν"],
  ["o", "Ο"], ["p", "Π"], ["q", "Κ"], ["r", "Ρ"], ["s", "Σ"], ["t", "Τ"], ["u", "Υ"],
  ["v", "Β"], ["w", "Ω"], ["x", "Ξ"], ["y", "Υ"], ["z", "Ζ"],
];
const ALPHABET = "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ";

/** A name's letters in Greek, in order, each once. */
function greekLetters(name: string): string[] {
  const out: string[] = [];
  let rest = name.toLowerCase().replace(/[^a-z]/g, "");
  while (rest) {
    const hit = GREEK.find(([latin]) => rest.startsWith(latin));
    if (!hit) {
      rest = rest.slice(1);
      continue;
    }
    if (!out.includes(hit[1])) out.push(hit[1]);
    rest = rest.slice(hit[0].length);
  }
  return out;
}

/** Each seat's blazon: its name's Greek initial, or the name's next letter when an
 *  earlier seat has it, so they always differ. */
export function blazons(state: LobbyState): string[] {
  const taken: string[] = [];
  for (let i = 0; i < state.seats.length; i++) {
    const letters = [...greekLetters(seatName(state, i)), ...ALPHABET];
    taken.push(letters.find((letter) => !taken.includes(letter))!);
  }
  return taken;
}

/* ---- the match the lobby begins ---------------------------------------------- */

export type MatchSeat = {
  name: string;
  coin: CoinId;
  glaze: GlazeId;
  blazon: string;
  /** A bot's level, or null for a person. */
  bot: BotLevel | null;
  /** The remote member who plays it, for the server; absent for the host's seats. */
  member?: string;
};

/** What creating the game needs: the settings and, by player id, each seat. */
export type MatchRecipe = LobbySettings & { table: Record<PlayerId, MatchSeat> };

export function matchRecipe(state: LobbyState): MatchRecipe {
  const letters = blazons(state);
  const seats = Object.fromEntries(
    state.seats.map((seat, i) => [
      SEAT_IDS[i],
      {
        name: seatName(state, i),
        coin: seat.coin,
        glaze: seat.glaze,
        blazon: letters[i],
        bot: seat.control === "bot" ? seat.bot : null,
        ...(seat.member ? { member: seat.member } : {}),
      },
    ]),
  ) as Record<PlayerId, MatchSeat>;
  return { ...state.settings, table: seats };
}

/** Reconstruct a valid lobby configuration from an active match recipe so returning to
 *  the lobby preserves every seat, coin, glaze, bot level, board and rule in-app. */
export function lobbyFromRecipe(recipe: MatchRecipe): LobbyState {
  const { table, ...settings } = recipe;
  const seats: LobbySeat[] = SEAT_IDS.slice(0, settings.seats).map((id, i) => {
    const seat = table[id];
    const coin = seat?.coin ?? COIN_IDS[i];
    const glaze = seat?.glaze ?? GLAZE_IDS[i];
    const resolvedName = seat?.name ?? COIN_NAMES[coin];
    return {
      control: seat?.bot ? "bot" : "here",
      name: resolvedName === COIN_NAMES[coin] ? "" : resolvedName.slice(0, NAME_MAX),
      coin,
      glaze,
      bot: seat?.bot ?? "medium",
      ...(seat?.member ? { member: seat.member } : {}),
      ready: false,
    };
  });
  return { seats, settings };
}

/** Deal a fresh seed for a rematch that is guaranteed to differ from the current match's seed. */
export function nextRematchSeed(currentSeed: number, rollSeed: () => number): number {
  let candidate = rollSeed() >>> 0;
  for (let tries = 0; candidate === currentSeed && tries < 8; tries++) {
    candidate = rollSeed() >>> 0;
  }
  return candidate === currentSeed ? (currentSeed + 1) >>> 0 : candidate;
}
