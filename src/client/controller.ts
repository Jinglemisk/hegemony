import { useEffect, useMemo, useRef, useState } from "react";
import { DEV_ROTATION_SEEDS, GAME_CONFIG } from "../game/config";
import { enumerateLegalCommands, transition } from "../game/legalMoves";
import { projectForPlayer } from "../game/projection";
import type { BoardLayout, HegemonyState, Phase, PlayerId } from "../game/types";
import { createGameFromDefinition } from "../game/turn";
import {
  GAME_MODES,
  boardRulesetPatch,
  mergeRulesetPatches,
  seatsRulesetPatch,
  type GameModeId,
} from "../game/ruleset";
import { SEAT_COUNTS, seatsOf } from "../game/seats";
import {
  BOT_LEVELS,
  CHOICES,
  COIN_IDS,
  DEFAULT_RULES,
  GLAZE_IDS,
  INCOME_CHOICES,
  INCOME_RESOURCES,
  defaultRules,
  rulesetPatch,
  type BotLevel,
  type GlazeId,
  type MatchRecipe,
  type MatchSeat,
} from "../lobby/lobby";
import { GLAZES, PLAYER_GLAZES } from "../ui/playerGlazes";
import {
  SEATS_EVENT,
  loadSeats,
  loadStartAtAssembly,
  loadTuningPresetId,
  resolveTunedDefinition,
} from "../dev/tuning";
import { DEV_SCENES, fastForwardToAssembly, playOutAssembly, withCards } from "../dev/scenes";
import type { DevShell } from "../dev/scenes";
import { createBrowserSeed } from "./seed";
import { choosePlacement, resolvePolicy } from "../sim/policies";
import type { Policy } from "../sim/policies";
import { forceEndTurn, nextActor, stepBot, waitsOnHumans } from "../sim/runner";
import type { BotTurnProgress } from "../sim/runner";
import { createSeatRngs, deriveBotSeed } from "../sim/rng";
import { buildNewGame } from "../sim/setup";
import { beatDelayMs, classifyBotBeat, useSpaceBoost } from "./botPace";
import type { BotBeatKind } from "./botPace";
import { describeBotDeed } from "../ui/botDeeds";
import type { BotDeed } from "../ui/botDeeds";
import { createCommandEvents, createCommandMoves, reduceGameCommand } from "./commandAdapter";

export type { GameEvents, GameMoves } from "./commandAdapter";

export type { Phase } from "../game/types";

/** The URL params that start a game at once, past the lobby: every dev and test link
 *  carries one. */
const QUICK_START_PARAMS = ["seed", "dev", "board", "mode", "setup", "opening", "seats"];

export function isQuickStart(): boolean {
  if (typeof window === "undefined") return true;
  const params = new URLSearchParams(window.location.search);
  return QUICK_START_PARAMS.some((name) => params.has(name));
}

/** A game as the lobby set it: its start, board, seed and rules, and the names the
 *  table chose. Every person places their own opening; the bots place theirs. */
function createGameFromRecipe(recipe: MatchRecipe): { G: HegemonyState; shell: DevShell } {
  const definition = resolveTunedDefinition(GAME_MODES[recipe.mode].ruleset, rulesetPatch(recipe));
  const names = Object.fromEntries(
    Object.entries(recipe.table).map(([id, seat]) => [id, seat.name]),
  ) as Record<PlayerId, string>;
  return {
    G: createGameFromDefinition(definition, recipe.seed, recipe.board, false, names),
    shell: {},
  };
}

/**
 * URL-driven game options, so a browser session can pick the board and seed without the
 * lobby: `?board=scenario&seed=42` for a quick game on the fixed authored layout,
 * `?board=archipelago` for the islands (with its island hopping of 3 hexes, which the TUNE
 * panel can override), `?mode=fastStart` for the richer treasury, `?seats=5` for two to five seats,
 * `?setup=manual` to place
 * the opening towns by hand, `?setup=ideas` to auto-place but keep the Idea picker,
 * `?dev=preload` to replay the fixed scripted placements,
 * `?opening=random` for the old uniform draw instead of policy placement, and
 * `?dev=bots` to let the sim's bots play every seat (`&policy=` picks which, `master`
 * by default) — a whole game played through the shell, one turn per tick. On the dev
 * server the TUNE panel makes any seat a bot instead (see {@link readTable}).
 * On the dev server only, `?dev=assembly` (`assembly2` to `assembly7` for later sittings)
 * fast-forwards to an Assembly, and the scenes in src/dev/scenes.ts open their moment.
 *
 * Default dev behavior: the opening is auto-played by the sim's placement policy (the
 * same brain the bots use, seeded from the game seed), and the seed rotates through
 * {@link DEV_ROTATION_SEEDS} on every reload — testing never starts at "place your
 * capital" unless asked to. Quick starts also score every seat's setup Idea.
 */
function createGameFromUrl(): { G: HegemonyState; shell: DevShell } {
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const boardParam = params?.get("board");
  const boardLayout: BoardLayout =
    boardParam === "continental" || boardParam === "archipelago" || boardParam === "scenario"
      ? boardParam
      : GAME_CONFIG.boardLayout;
  const seedParam = Number(params?.get("seed"));
  const pinnedSeed =
    Number.isFinite(seedParam) && params?.get("seed") ? seedParam >>> 0 : undefined;
  const matchSeed = pinnedSeed ?? createBrowserSeed();
  const manualSetup = params?.get("setup") === "manual";
  const keepIdeaPicker = params?.get("setup") === "ideas";
  const modeParam = params?.get("mode");
  const mode: GameModeId =
    modeParam === "standard" || modeParam === "fastStart" || modeParam === "deathmatch"
      ? modeParam
      : GAME_CONFIG.mode;
  const dev = params?.get("dev") ?? "";
  const preload = params?.get("dev") === "preload" || GAME_CONFIG.preloadOpeningSetupForTesting;
  const startAtAssembly = import.meta.env.DEV && loadStartAtAssembly();
  const devAutoOpening = import.meta.env.DEV && GAME_CONFIG.autoOpeningForDev;
  const autoOpening =
    !manualSetup &&
    (keepIdeaPicker ||
      pinnedSeed !== undefined ||
      mode === "fastStart" ||
      preload ||
      dev === "bots" ||
      (import.meta.env.DEV && (Object.hasOwn(DEV_SCENES, dev) || /^assembly([2-7])?$/.test(dev))) ||
      startAtAssembly ||
      (import.meta.env.DEV && loadTuningPresetId() !== null) ||
      devAutoOpening);

  // Resolve one immutable definition before state creation, with the settings of the
  // board it plays. Existing matches keep their pinned package even if the tuning controls
  // are changed for the next reset.
  const base = GAME_MODES[mode].ruleset;
  const seatsParam = Number(params?.get("seats"));
  const seats = (SEAT_COUNTS as readonly number[]).includes(seatsParam)
    ? seatsRulesetPatch(seatsParam)
    : null;

  if (preload && autoOpening && !keepIdeaPicker) {
    // Fix placement only; Ideas use the same scorer as other quick starts.
    const definition = resolveTunedDefinition(base, boardRulesetPatch("scenario", seats));
    const G = buildNewGame({
      definition,
      seed: matchSeed,
      mode,
      boardLayout: "scenario",
      opening: "fixed",
      seatRngs: createSeatRngs(deriveBotSeed(matchSeed), seatsOf(definition)),
    });
    return { G, shell: {} };
  }

  const seed = pinnedSeed ?? (autoOpening && devAutoOpening ? nextRotationSeed() : matchSeed);
  const definition = resolveTunedDefinition(
    base,
    mergeRulesetPatches(boardRulesetPatch(boardLayout), seats),
  );
  let G = createGameFromDefinition(definition, seed, boardLayout, false);

  if (autoOpening) {
    G = autoPlayOpening(G, params?.get("opening") === "random", !keepIdeaPicker && dev !== "draft");
  }

  let shell: DevShell = {};
  if (import.meta.env.DEV && !manualSetup && Object.hasOwn(DEV_SCENES, dev)) {
    ({ G, shell = {} } = DEV_SCENES[dev](G));
    const cards = params?.get("card");
    if (cards) G = withCards(G, cards.split(","));
  }

  // `?dev=assembly` fast-forwards to the first Assembly. The agora sits at the start
  // of Year 2 — four turns in — and neither a playtest nor a browser check should
  // have to click through a whole year to reach the feature under test. The TUNE panel's
  // "Start at Assembly" toggle sets the same fast-forward as a sticky dev flag, so a plain
  // map regen (reload or Apply) lands there too — no URL param, no sixteen End Turn clicks.
  if (
    import.meta.env.DEV &&
    !manualSetup &&
    !keepIdeaPicker &&
    (dev === "assembly" || startAtAssembly)
  ) {
    G = fastForwardToAssembly(G);
  }

  // Later sittings expose standing Laws; Year 8 includes eligible Year 4 repeals.
  const laterSitting =
    import.meta.env.DEV && !manualSetup && !keepIdeaPicker
      ? Number(dev.match(/^assembly([2-7])$/)?.[1] ?? 0)
      : 0;
  if (laterSitting) {
    G = fastForwardToAssembly(G);
    for (let sitting = 1; sitting < laterSitting; sitting++) {
      G = playOutAssembly(G);
      G = fastForwardToAssembly(G);
    }
  }

  return { G, shell };
}

/**
 * Who plays each seat. People share this screen and take their seats in turn (hotseat);
 * the rest are the sim's bots, which the browser plays. The engine never knows which is
 * which. Every seat is a person in a build, every seat a bot under `?dev=bots`, and on
 * the dev server the TUNE panel's seat setting decides.
 */
type Table = {
  humans: PlayerId[];
  bots: Partial<Record<PlayerId, Policy>>;
  botLevels: Partial<Record<PlayerId, BotLevel>>;
};

function parseBotLevel(raw: string | null | undefined): BotLevel {
  return raw && (BOT_LEVELS as readonly string[]).includes(raw) ? (raw as BotLevel) : "master";
}

function readTable(
  match: readonly PlayerId[],
  recipe?: MatchRecipe,
  scene?: readonly PlayerId[],
): Table {
  if (recipe) {
    const humans = match.filter((id) => recipe.table[id].bot === null);
    const botSeats = match.filter((id) => !humans.includes(id));
    return {
      humans,
      bots: Object.fromEntries(botSeats.map((id) => [id, resolvePolicy(recipe.table[id].bot!)])),
      botLevels: Object.fromEntries(botSeats.map((id) => [id, recipe.table[id].bot!])),
    };
  }
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  if (params?.get("dev") === "bots") {
    const level = parseBotLevel(params.get("policy"));
    const policy = resolvePolicy(params.get("policy") ?? "master");
    return {
      humans: [],
      bots: Object.fromEntries(match.map((id) => [id, policy])),
      botLevels: Object.fromEntries(match.map((id) => [id, level])),
    };
  }
  const seats = import.meta.env.DEV ? loadSeats() : null;
  // A dev scene may seat its own people.
  if (seats && scene) for (const id of match) seats[id] = scene.includes(id) ? "human" : "master";
  const humans = match.filter((id) => !seats || seats[id] === "human");
  const botSeats = match.filter((id) => seats && !humans.includes(id));
  return {
    humans,
    bots: Object.fromEntries(botSeats.map((id) => [id, resolvePolicy(seats![id])])),
    botLevels: Object.fromEntries(botSeats.map((id) => [id, parseBotLevel(seats![id])])),
  };
}

function readUrlMode(): GameModeId {
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const modeParam = params?.get("mode");
  return modeParam === "standard" || modeParam === "fastStart" || modeParam === "deathmatch"
    ? modeParam
    : GAME_CONFIG.mode;
}

/** Derive a clean, lobby-compatible match recipe for a session that started without one
 *  (e.g. a quick-start URL), so Rematch, Replay Seed and Return to Lobby always work in-app. */
function deriveSessionRecipe(
  G: HegemonyState,
  botLevels: Partial<Record<PlayerId, BotLevel>>,
): MatchRecipe {
  const seats = seatsOf(G);
  const defaults = defaultRules(seats.length);
  const years = (CHOICES.years as readonly (number | null)[]).includes(G.ruleset.victory.years)
    ? G.ruleset.victory.years
    : defaults.years;
  const cardsToWin = (CHOICES.cardsToWin as readonly number[]).includes(
    G.ruleset.victory.cardsToWin,
  )
    ? G.ruleset.victory.cardsToWin
    : defaults.cardsToWin;
  const goods = (CHOICES.goods as readonly number[]).includes(G.ruleset.economy.luxury.coastalGoods)
    ? G.ruleset.economy.luxury.coastalGoods
    : defaults.goods;
  const coloniesPerTile = (CHOICES.coloniesPerTile as readonly number[]).includes(
    G.ruleset.placement.maxColoniesPerTile,
  )
    ? G.ruleset.placement.maxColoniesPerTile
    : defaults.coloniesPerTile;
  const baseIncome = Object.fromEntries(
    INCOME_RESOURCES.map((resource) => {
      const value = G.ruleset.economy.baseIncome[resource] ?? 0;
      return [
        resource,
        (INCOME_CHOICES as readonly number[]).includes(value)
          ? value
          : DEFAULT_RULES.baseIncome[resource],
      ];
    }),
  ) as MatchRecipe["baseIncome"];
  const table = Object.fromEntries(
    seats.map((id, i) => {
      const glaze = PLAYER_GLAZES[id];
      const glazeId: GlazeId =
        GLAZE_IDS.find((candidate) => GLAZES[candidate].color === glaze.color) ?? GLAZE_IDS[i];
      const seat: MatchSeat = {
        name: G.players[id].name,
        coin: glaze?.coin ?? COIN_IDS[i],
        glaze: glazeId,
        blazon: glaze?.blazon ?? "Α",
        bot: botLevels[id] ?? null,
      };
      return [id, seat];
    }),
  ) as Record<PlayerId, MatchSeat>;

  return {
    board: G.boardLayout,
    seed: G.seed,
    seats: seats.length,
    mode: readUrlMode(),
    years,
    turnTimer: 0,
    cardsToWin,
    baseIncome,
    goods,
    randomGoods: G.ruleset.economy.luxury.randomPlacement,
    islands: DEFAULT_RULES.islands,
    spread: DEFAULT_RULES.spread,
    coloniesPerTile,
    leapfrog: G.ruleset.placement.coastalLeapfrog,
    table,
  };
}

/**
 * The private moment the screen is about to belong to, as a key that changes with each
 * one: a person's turn, or a person's Assembly proposal until it seals. Null in a public
 * phase (setup, the Idea draft, the preparation once every seat has sealed, the vote,
 * the house rising, the game's end), and for a bot's seat, which needs no screen. In
 * hotseat each new key waits behind the turn notice until its seat begins.
 */
export function privateMoment(
  G: HegemonyState,
  humans: readonly PlayerId[] = seatsOf(G),
): string | null {
  if (G.phase !== "gameplay" || !humans.includes(G.currentPlayer)) return null;
  if (!G.assembly) return `turn:${G.turn}`;
  return G.assembly.phase === "proposal" && !G.assembly.proposalDone[G.currentPlayer]
    ? `proposal:${G.assembly.year}:${G.currentPlayer}`
    : null;
}

/** Next seed from the dev rotation — a localStorage cursor advances it once per page
 *  load (memoized so StrictMode's double state-initialization doesn't skip seeds). */
let rotationSeedThisLoad: number | null = null;

function nextRotationSeed(): number {
  if (rotationSeedThisLoad !== null) {
    return rotationSeedThisLoad;
  }

  const key = "hegemony-dev-opening-index";
  let index = 0;

  try {
    index = Number(window.localStorage.getItem(key) ?? 0) || 0;
    window.localStorage.setItem(key, String((index + 1) % DEV_ROTATION_SEEDS.length));
  } catch {
    // Storage unavailable (private mode etc.) — a fixed first seed is fine.
  }

  rotationSeedThisLoad = DEV_ROTATION_SEEDS[index % DEV_ROTATION_SEEDS.length];
  return rotationSeedThisLoad;
}

/** Play the opening the sim way — the shared placement policy, or a uniform draw when
 *  asked — with each seat's bot stream derived from the game seed exactly as `runGame`
 *  does, so the browser and the headless sim place identically for a seed. Only an explicit
 *  picker preview stops before Ideas; quick starts score every seat, including the human. */
function autoPlayOpening(
  initial: HegemonyState,
  uniform: boolean,
  chooseIdeas: boolean,
): HegemonyState {
  let G = initial;
  const rngs = createSeatRngs(deriveBotSeed(G.seed), seatsOf(G));
  let guard = 0;

  while (G.phase !== "gameplay" && (chooseIdeas || G.phase !== "setupIdeas") && guard++ < 64) {
    const commands = enumerateLegalCommands(G, G.currentPlayer);

    if (commands.length === 0) {
      return G; // leave whatever remains to manual play rather than crash
    }

    const rng = rngs[G.currentPlayer];
    const command =
      uniform && G.phase !== "setupIdeas" ? rng.pick(commands) : choosePlacement(G, commands, rng);
    const result = transition(G.definition, G, G.currentPlayer, command);
    if (!result.ok) {
      return G;
    }
    G = result.state;
  }

  return G;
}

/** Live status of paced bot turns, surfaced to the AI-turn banner. */
export type BotTurnState = {
  /** A bot seat is currently acting (or waiting its next beat). */
  active: boolean;
  /** The bot seat currently acting, or null when people hold the turn. */
  actor: PlayerId | null;
  /** The latest deed narrated for the active bot sequence. */
  deed: BotDeed | null;
  /** True while the player is holding Space to accelerate bot beats. */
  boosted: boolean;
  /** True when at least one seat at the table is a bot. */
  hasBots: boolean;
};

/** The bot seats play through the same `stepBot` engine boundary as the headless batch,
 *  one command per paced beat so every 3D card scene (Fate cards, Raiders, Agitators),
 *  map reaction, setup placement, and title grab stays visible long enough to read.
 *  Stepping pauses where a person must act, and accelerates immediately while Space is held. */
function useBotTable(
  G: HegemonyState,
  setG: (next: HegemonyState) => void,
  table: Table,
  held: boolean,
): BotTurnState {
  // One bot stream per seat for a game seed, as `runGame` derives them.
  const seats = seatsOf(G);
  const rngs = useMemo(() => createSeatRngs(deriveBotSeed(G.seed), seats), [G.seed, seats]);
  const humansSet = useMemo(() => new Set(table.humans), [table.humans]);
  const hasBots = useMemo(() => seats.some((id) => Boolean(table.bots[id])), [seats, table.bots]);
  const [lastDeed, setLastDeed] = useState<BotDeed | null>(null);

  const bot = seats.map((id) => table.bots[id]).find(Boolean);
  const waitingOnHuman = waitsOnHumans(G, humansSet);
  const botActive = Boolean(bot) && !held && G.phase !== "gameOver" && !waitingOnHuman;
  const boosted = useSpaceBoost(botActive);

  const progressRef = useRef<BotTurnProgress | null>(null);
  const beatRef = useRef<{ kind: BotBeatKind; startedAt: number } | null>(null);
  const seedRef = useRef(G.seed);

  if (seedRef.current !== G.seed) {
    seedRef.current = G.seed;
    progressRef.current = null;
    beatRef.current = null;
  }

  // Clear beat timing and stale deed once people hold the turn or the match ends.
  useEffect(() => {
    if (!botActive) {
      beatRef.current = null;
      if (waitingOnHuman || G.phase === "gameOver") {
        setLastDeed(null);
      }
    }
  }, [botActive, waitingOnHuman, G.phase]);

  useEffect(() => {
    if (!bot || !botActive) {
      return;
    }

    const pendingActor = nextActor(G, humansSet);
    if (!beatRef.current) {
      const initialKind: BotBeatKind = pendingActor !== G.currentPlayer ? "tradeAnswer" : "opening";
      beatRef.current = { kind: initialKind, startedAt: performance.now() };
    }

    const targetMs = beatDelayMs(beatRef.current.kind, boosted, false);
    const elapsed = performance.now() - beatRef.current.startedAt;
    const waitMs = Math.max(0, targetMs - elapsed);

    // The step is played here, not in a state updater: StrictMode runs updaters
    // twice, which would spend the bot streams twice per beat.
    const tick = window.setTimeout(() => {
      try {
        const step = stepBot(
          G,
          bot,
          rngs,
          progressRef.current,
          {},
          { seatPolicies: table.bots, humans: humansSet },
        );
        if (!step) return;
        progressRef.current = step.progress;
        const nextWaits = waitsOnHumans(step.state, humansSet);
        const kind = classifyBotBeat(G, step.state, step.actor, step.command);
        beatRef.current = nextWaits ? null : { kind, startedAt: performance.now() };
        setLastDeed(nextWaits ? null : describeBotDeed(G, step.state, step.actor, step.command));
        setG(step.state);
      } catch (error) {
        console.error("dev bots stopped:", error);
      }
    }, waitMs);

    return () => window.clearTimeout(tick);
  }, [G, bot, botActive, table.bots, humansSet, rngs, setG, boosted]);

  const pendingActor = botActive ? nextActor(G, humansSet) : null;
  const visibleDeed =
    botActive && lastDeed && (lastDeed.actor === pendingActor || lastDeed.major) ? lastDeed : null;

  return {
    active: botActive,
    actor: visibleDeed?.actor ?? pendingActor,
    deed: visibleDeed,
    boosted,
    hasBots,
  };
}

/** Read-only projection of the turn fields now living on {@link HegemonyState}, kept for the UI's convenience. */
export type LocalContext = {
  currentPlayer: PlayerId;
  phase: Phase;
  turn: number;
};

function deriveContext(G: HegemonyState): LocalContext {
  return { currentPlayer: G.currentPlayer, phase: G.phase, turn: G.turn };
}

/** The game the lobby's recipe sets, or, without one, the game the URL asks for. While
 *  `opening` or `botsPaused` (a human ceremony modal is open), the bots wait. */
export function useHegemonyGame(recipe?: MatchRecipe, opening = false, botsPaused = false) {
  // The dev scene's shell flags follow the game they were built with, reset included.
  const create = () => (recipe ? createGameFromRecipe(recipe) : createGameFromUrl());
  const [start, setStart] = useState(create);
  const [G, setG] = useState<HegemonyState>(start.G);
  const match = seatsOf(start.G);
  const [table, setTable] = useState(() => readTable(match, recipe, start.shell.humans));
  useEffect(() => {
    // The lobby's table is fixed for the match; the TUNE panel reseats a quick start.
    if (recipe) return;
    const follow = () => setTable(readTable(match));
    window.addEventListener(SEATS_EVENT, follow);
    return () => window.removeEventListener(SEATS_EVENT, follow);
  }, [recipe, match]);
  const hotseat = table.humans.length > 0;
  const [playerID, setPlayerID] = useState<PlayerId>(
    () =>
      start.shell.viewer ??
      (table.humans.includes(G.currentPlayer)
        ? G.currentPlayer
        : (table.humans[0] ?? G.currentPlayer)),
  );

  const moment = privateMoment(G, table.humans);
  useEffect(() => {
    // The viewer follows the seat the game waits on. In hotseat a private moment (a
    // turn, an Assembly proposal) changes hands at the turn notice instead, when its
    // seat begins it, and the game's end stays with whoever was looking. The screen
    // stays on the people: a bot's turn is watched from a person's seat.
    if (G.phase === "gameOver" || (hotseat && moment)) return;
    if (hotseat && !table.humans.includes(G.currentPlayer)) {
      setPlayerID((viewer) => (table.humans.includes(viewer) ? viewer : table.humans[0]));
      return;
    }
    setPlayerID(G.currentPlayer);
  }, [G.currentPlayer, G.phase, moment, hotseat, table]);

  const moves = useMemo(
    () =>
      createCommandMoves((command, actor) => {
        setG((previous) => reduceGameCommand(previous, actor ?? previous.currentPlayer, command));
      }),
    [],
  );
  const events = useMemo(
    () =>
      createCommandEvents((command, actor) => {
        setG((previous) => reduceGameCommand(previous, actor ?? previous.currentPlayer, command));
      }),
    [],
  );
  const botTurn = useBotTable(G, setG, table, opening || botsPaused);
  const view = useMemo(() => projectForPlayer(G.definition, G, playerID), [G, playerID]);
  // Rebuild the whole game from URL + current dev tuning overrides. Reuses this page
  // load's rotation seed, so a re-tune re-rolls the SAME board with new params (clean A/B).
  const resetGame = useMemo(
    () => () => {
      const next = recipe ? createGameFromRecipe(recipe) : createGameFromUrl();
      setStart(next);
      setG(next.G);
    },
    [recipe],
  );
  // Stable while G is unchanged, so memoized panels that read the turn context don't re-render on unrelated UI state.
  const ctx = useMemo(() => deriveContext(view.state), [view.state]);

  // The lobby's turn timer: when a person's turn runs out it ends as if End turn were
  // pressed, a pending choice taking its first legal answer (the sim's forced end).
  const turnTimer = useMemo(
    () =>
      recipe?.turnTimer
        ? {
            seconds: recipe.turnTimer * 60,
            onExpire: (turn: number) =>
              setG((previous) => (previous.turn === turn ? forceEndTurn(previous) : previous)),
          }
        : undefined,
    [recipe],
  );

  const sessionRecipe = useMemo(
    () => recipe ?? deriveSessionRecipe(G, table.botLevels),
    [recipe, G, table.botLevels],
  );

  return {
    turnTimer,
    game: { G: view.state, ctx },
    view,
    playerID,
    setPlayerID,
    moves,
    events,
    resetGame,
    sessionRecipe,
    devShell: start.shell,
    hotseat,
    humans: table.humans,
    botTurn,
    // A bot plays its own seat, even while a person looks at it.
    isActive: view.eligibleActors.includes(playerID) && !table.bots[playerID],
  };
}

/**
 * UI convenience methods construct intent-only commands and pass them to the same
 * atomic transition used by simulation and replay. Rejections preserve the previous
 * state reference, so React does not render a partial or invalid command result.
 */
