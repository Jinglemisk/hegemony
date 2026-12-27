import { produce } from "immer";
import { enumerateLegalCommands, transition } from "../game/legalMoves";
import type { GameCommand } from "../game/legalMoves";
import type { TransitionResult } from "../game/legalMoves";
import { GAME_MODES, deriveRuleset } from "../game/ruleset";
import type { GameModeId } from "../game/ruleset";
import type { GameDefinition } from "../game/definition";
import { projectForPlayer } from "../game/projection";
import type { BoardLayout, HegemonyState, PlayerId } from "../game/types";
import type { DecisionSink } from "./decision";
import type { OpeningKind, RulesetPatch } from "./io";
import type { Policy } from "./policies";
import { createSeatRngs, deriveBotSeed } from "./rng";
import type { SeatRngs } from "./rng";
import { buildNewGame } from "./setup";
import { seatList, seatsOf } from "../game/seats";

/**
 * The bot turn loop. One `playTurn` call advances the game by exactly one turn
 * (a gameplay player-turn, or one setup placement — both bump `G.turn`), so
 * `runTurns(G, ..., n)` is always "n turns forward" regardless of phase.
 *
 * Games end for real now (victory race / deck exhaustion → phase "gameOver");
 * the turn cap remains as a ceiling for truncated experiments.
 */

/** Actions a seat may take before it ends its turn. What follows an accepted endTurn
 *  (the hunger pick, riot insurance and the roll) is not counted. */
export const MAX_ACTIONS_PER_TURN = 30;

/**
 * An Assembly runs entirely inside the year opener's turn (turn.ts): `endTurn` opens it
 * and returns *before* `G.turn` advances, and `closeAssembly` does the increment — so all
 * four seats fish, propose and vote at one constant `G.turn`, inside a single {@link playTurn}.
 * A fully-engaged agora (draws, bribes, a vote on every ballot item × four seats) far
 * exceeds a lone gameplay turn's budget, and force-ending mid-assembly is illegal anyway
 * (`endTurn` is rejected while `G.assembly` stands). This is the loop guard used while the
 * agora is open — high enough for any real assembly, low enough to still catch a stuck bot.
 */
export const MAX_ACTIONS_PER_ASSEMBLY = 500;

/** Enumeration returned nothing — a rules invariant broke; the state is in the message. */
export class SimDeadlockError extends Error {}

/** An enumerated/chosen command failed to transition — enumeration and execution disagree. */
export class SimEnumerationError extends Error {}

export type SimHooks = {
  /** Fires right after the game is built, before the first turn — the telemetry baseline point. */
  onGameStart?: (G: HegemonyState) => void;
  /** Fires after each successful command with the newly published state. */
  onMove?: (G: HegemonyState, player: PlayerId, command: GameCommand) => void;
  /** Receives a record of each choice a bot makes, the opening's included, before the
   *  command is applied. Bots keep records only while this is set. A move the action
   *  cap forces is no bot's choice and has none. */
  onDecision?: DecisionSink;
  /** Fires after each completed turn — the telemetry snapshot point. */
  onTurnEnd?: (G: HegemonyState) => void;
  /** Fires once when a turn hits the action cap and is force-ended; forcedResolutions
   *  = pending events/riots that had to be force-resolved first. */
  onForceEndTurn?: (G: HegemonyState, forcedResolutions: number) => void;
};

export type PlayTurnOptions = {
  /** Safety cap before the turn is force-ended (tests shrink this). */
  maxActions?: number;
  /** Select the acting seat on every action, including inside an Assembly. */
  seatPolicies?: Partial<Record<PlayerId, Policy>>;
  /** Seats people play: the turn stops, unchanged from there, when one must act. */
  humans?: ReadonlySet<PlayerId>;
};

/**
 * The seat the table waits on: a seat an open offer names and that has not answered it
 * answers first, in seat order, a bot before any person, as a bot answers at once;
 * otherwise the workflow's seat. A server routes the same way, by who may act, not by
 * whose turn it is.
 */
export function nextActor(G: HegemonyState, humans: ReadonlySet<PlayerId> = new Set()): PlayerId {
  const answering = seatsOf(G).filter((seat) =>
    G.offers.some((offer) => offer.to.includes(seat) && !offer.answers[seat]),
  );
  return answering.find((seat) => !humans.has(seat)) ?? answering[0] ?? G.currentPlayer;
}

/** Whether people at the table must act before the bots can go on: a human seat is
 *  next, or the sitting's recap waits for someone to read it. */
export function waitsOnHumans(G: HegemonyState, humans: ReadonlySet<PlayerId>): boolean {
  return humans.has(nextActor(G, humans)) || (humans.size > 0 && G.assembly?.phase === "closing");
}

/** Running counts for a bot turn stepped one command at a time via {@link stepBot}. */
export type BotTurnProgress = {
  turn: number;
  actions: number;
  answers: number;
  ended: boolean;
};

/** One command executed by {@link stepBot}, with the resulting state and progress. */
export type BotStep = {
  state: HegemonyState;
  actor: PlayerId;
  command: GameCommand;
  progress: BotTurnProgress;
  /** True when the turn hit its action cap and was force-ended instead of a policy pick. */
  forced: boolean;
};

/** Simulator seam for the canonical command transition; exported for parity proof. */
export function applySimCommand(
  state: HegemonyState,
  actor: PlayerId,
  command: GameCommand,
): TransitionResult {
  return transition(state.definition, state, actor, command);
}

/**
 * Execute one bot command and return the intermediate state, or `null` when the game
 * is over or waits on a human seat. Stepping repeatedly consumes the exact same RNG
 * draws and hits the exact same action cap as {@link playTurn}, so paced browser play
 * and the headless simulator stay byte-for-byte identical.
 */
export function stepBot(
  G: HegemonyState,
  policy: Policy,
  rngs: SeatRngs,
  progress: BotTurnProgress | null = null,
  hooks: SimHooks = {},
  options: PlayTurnOptions = {},
): BotStep | null {
  if (G.phase === "gameOver") {
    return null;
  }
  if (options.humans && waitsOnHumans(G, options.humans)) {
    return null;
  }

  const maxActions = options.maxActions ?? MAX_ACTIONS_PER_TURN;
  const current: BotTurnProgress =
    progress && progress.turn === G.turn
      ? progress
      : { turn: G.turn, actions: 0, answers: 0, ended: false };
  const cap = current.ended || G.assembly ? MAX_ACTIONS_PER_ASSEMBLY : maxActions;

  if (current.actions >= cap || current.answers >= MAX_ACTIONS_PER_ASSEMBLY) {
    const state = forceEndTurn(G, hooks);
    return {
      state,
      actor: G.currentPlayer,
      command: { type: "endTurn" },
      progress: { turn: state.turn, actions: 0, answers: 0, ended: false },
      forced: true,
    };
  }

  const player = nextActor(G, options.humans);
  const actions = player === G.currentPlayer ? current.actions + 1 : current.actions;
  const answers = player === G.currentPlayer ? current.answers : current.answers + 1;
  const commands = enumerateLegalCommands(G, player);

  if (commands.length === 0) {
    throw new SimDeadlockError(deadlockMessage(G, player));
  }

  const active = options.seatPolicies?.[player] ?? policy;
  // The acting seat's stream, which is not always the turn's seat (an answer, a vote).
  const command = active.choose(
    projectForPlayer(G.definition, G, player),
    commands,
    rngs[player],
    hooks.onDecision,
  );
  const result = applySimCommand(G, player, command);

  if (!result.ok) {
    throw new SimEnumerationError(
      `policy chose a command that failed to apply: ${JSON.stringify(command)} — ${result.reasons.join("; ") || "(no reason)"}`,
    );
  }

  const state = result.state;
  const ended = current.ended || command.type === "endTurn";
  hooks.onMove?.(state, player, command);

  if (state.phase === "gameOver" || state.turn !== G.turn) {
    hooks.onTurnEnd?.(state);
  }

  return {
    state,
    actor: player,
    command,
    progress:
      state.turn === G.turn
        ? { turn: G.turn, actions, answers, ended }
        : { turn: state.turn, actions: 0, answers: 0, ended: false },
    forced: false,
  };
}

export function playTurn(
  initial: HegemonyState,
  policy: Policy,
  rngs: SeatRngs,
  hooks: SimHooks = {},
  options: PlayTurnOptions = {},
): HegemonyState {
  let G = initial;
  const startTurn = G.turn;
  let progress: BotTurnProgress | null = null;

  // While the agora is open the turn is really a bounded multi-seat sub-process, not one
  // seat's gameplay turn — give it room rather than force-ending (which is illegal mid-assembly).
  // The same room covers what follows an accepted endTurn: the hunger pick and the riot
  // choices are the engine's and bounded, and the seat keeps them. A forced end is a
  // turn that would not end by itself. An answer to an offer is the answering seat's,
  // not the turn's: it counts against no cap but the agora's.
  while (G.phase !== "gameOver" && G.turn === startTurn) {
    const step = stepBot(G, policy, rngs, progress, hooks, options);
    if (!step) return G;
    G = step.state;
    progress = step.progress;
    if (step.forced) return G;
  }

  return G;
}

/** Action cap hit, or a person's turn timer ran out: resolve the pending choice with the
 *  first legal option, commit endTurn, then roll any resulting riot without more
 *  insurance. A roll may itself complete the turn. */
export function forceEndTurn(initial: HegemonyState, hooks: SimHooks = {}): HegemonyState {
  let G = initial;
  let forcedResolutions = 0;
  const startTurn = G.turn;

  for (
    let guard = 0;
    guard < 6 && G.turn === startTurn && G.phase !== "gameOver" && !G.assembly;
    guard += 1
  ) {
    const player = G.currentPlayer;
    const resolutions = enumerateLegalCommands(G, player);

    if (resolutions.length === 0) {
      throw new SimDeadlockError(deadlockMessage(G, player));
    }

    const pending = G.pendingHunger || G.pendingPlayerEvent || G.pendingRiot;
    // Resolve a pending choice, otherwise commit; committing may start a riot.
    // A partner's short payment blocks endTurn until it is answered: keep the deal.
    const forced = pending
      ? (resolutions.find((move) => move.type === "resolveRiot") ?? resolutions[0])
      : (resolutions.find((move) => move.type === "dealShortfall" && move.keep) ??
        resolutions.find((move) => move.type === "endTurn"));
    if (!forced) throw new SimEnumerationError(`no forced endTurn on turn ${G.turn}`);

    const result = applySimCommand(G, player, forced);
    if (!result.ok) {
      throw new SimEnumerationError(`forced resolution failed: ${JSON.stringify(forced)}`);
    }

    G = result.state;
    if (pending) forcedResolutions += 1;
    hooks.onMove?.(G, player, forced);
  }

  hooks.onForceEndTurn?.(G, forcedResolutions);
  if (G.turn !== startTurn || G.phase === "gameOver") hooks.onTurnEnd?.(G);
  return G;
}

export type RunTurnsOptions = PlayTurnOptions & {
  /** Keep only the last N log entries after each turn (batch mode); omit to keep everything. */
  trimLogTo?: number;
};

export function runTurns(
  G: HegemonyState,
  policy: Policy,
  rngs: SeatRngs,
  turns: number,
  hooks: SimHooks = {},
  options: RunTurnsOptions = {},
): HegemonyState {
  let current = G;
  const stopAt = current.turn + turns;

  while (current.turn < stopAt && current.phase !== "gameOver") {
    current = playTurn(current, policy, rngs, hooks, options);

    if (options.trimLogTo !== undefined && current.log.length > options.trimLogTo) {
      current = produce(current, (draft) => {
        draft.log.splice(0, draft.log.length - options.trimLogTo!);
      });
    }
  }

  return current;
}

export type RunGameOptions = {
  seed: number;
  mode: GameModeId;
  patch?: RulesetPatch | null;
  definition?: GameDefinition;
  opening?: OpeningKind;
  boardLayout?: BoardLayout;
  policy: Policy;
  /** Per-seat policy override for mixed-policy tables; `policy` is the fallback. */
  seatPolicies?: Partial<Record<PlayerId, Policy>>;
  botSeed?: number;
  /** Player-turns to play after setup (n seats → n turns per round). */
  turns: number;
  hooks?: SimHooks;
  trimLogTo?: number;
};

/** One self-contained bot game: build (setup counts as turns played too), then run to the cap. */
export function runGame({
  seed,
  mode,
  patch,
  definition,
  opening = "policy",
  boardLayout,
  policy,
  seatPolicies,
  botSeed,
  turns,
  hooks = {},
  trimLogTo,
}: RunGameOptions): HegemonyState {
  const ruleset = definition?.ruleset ?? deriveRuleset(GAME_MODES[mode].ruleset, patch ?? {});
  const rngs = createSeatRngs(botSeed ?? deriveBotSeed(seed), seatList(ruleset));
  let G = buildNewGame({
    seed,
    mode,
    patch,
    definition,
    opening,
    boardLayout,
    seatRngs: rngs,
    policy,
    seatPolicies,
    onMove: hooks.onMove,
    onDecision: hooks.onDecision,
  });

  hooks.onGameStart?.(G);
  G = runTurns(G, policy, rngs, turns, hooks, { trimLogTo, seatPolicies });
  return G;
}

function deadlockMessage(G: HegemonyState, player: PlayerId): string {
  return (
    `no legal commands for player ${player} on turn ${G.turn} (phase ${G.phase}, ` +
    `pending ${G.pendingPlayerEvent ? G.pendingPlayerEvent.card.id : "none"})`
  );
}
