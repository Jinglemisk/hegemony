import { fork } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { createCliSeed } from "./seed";
import {
  previewBuildBuilding,
  previewFoundColony,
  previewMovePops,
  previewPlaceSettlement,
  previewUpgradeColonyToCity,
} from "../game/economy/preview";
import type { EconomyPreview } from "../game/economy/preview";
import {
  describeCommand,
  enumerateLegalCommands,
  enumerateLegalOptions,
  transition,
} from "../game/legalMoves";
import type { GameCommand } from "../game/legalMoves";
import { getAuthoredGameContent } from "../game/content";
import { createGameDefinition } from "../game/definition";
import { SEAT_COUNTS, seatList, seatsOf } from "../game/seats";
import {
  GAME_MODES,
  boardRulesetPatch,
  mergeRulesetPatches,
  seatsRulesetPatch,
} from "../game/ruleset";
import { lastYear } from "../game/year";
import type { GameModeId } from "../game/ruleset";
import { resolveTuning } from "../dev/tuning";
import type { OverrideMap } from "../dev/tuning";
import { isTuningPresetId, TUNING_PRESETS } from "../dev/tuningPresets";
import type { TuningPresetId } from "../dev/tuningPresets";
import type {
  BoardLayout,
  BuildingId,
  HegemonyState,
  PlayerId,
  PopType,
  Pops,
} from "../game/types";
import { playCompareGame, seedCount, startCompare } from "./compare";
import type { CompareBoard, CompareConfig, CompareGame, GameOutcome } from "./compare";
import {
  renderBatchReport,
  renderCompareReport,
  renderHeader,
  renderLegal,
  renderLog,
  renderPreview,
  renderProjection,
  renderShow,
} from "./format";
import type { DecisionSink } from "./decision";
import { BASELINE_GAMES, baselineChanges, baselineKey, playBaselineGame } from "./baseline";
import type { BaselineGame } from "./baseline";
import { DEFAULT_SAVE_PATH, loadGame, normalizeCommandRecord, saveGame } from "./io";
import type { CommandRecord, OpeningKind, RulesetPatch, SaveFile } from "./io";
import { POLICIES, resolvePolicy } from "./policies";
import type { Policy } from "./policies";
import {
  createSeatRngs,
  deriveBotSeed,
  readSeatRngStates,
  resumeSeatRngs,
  seatRngStates,
} from "./rng";
import { runGame, runTurns } from "./runner";
import { RESTORES, restoreContent } from "./restore";
import { replayScript, scriptFromSave } from "./script";
import type { ScriptFile } from "./script";
import { buildNewGame } from "./setup";
import { Aggregator, snapshotsToCsv } from "./telemetry";
import type { BatchData } from "./telemetry";
import { CURRENT_RECIPE_VERSIONS, SAVE_FORMAT_VERSION } from "../game/version";

/**
 * Headless driver for the Hegemony engine. Commands operate on a JSON save file
 * (default .sim/game.json) so a game can be played move-by-move from the shell.
 * See docs/reference/simulation.md for the full reference.
 */

// Piping into head/grep closes stdout early; exit quietly instead of crashing.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") {
    process.exit(0);
  }
  throw error;
});

const BOOLEAN_FLAGS = new Set([
  "json",
  "quiet",
  "manual-setup",
  "help",
  "rotate",
  "worker",
  "write",
]);

type Flags = Record<string, string | boolean>;

function parseArgs(tokens: string[]): { positionals: string[]; flags: Flags } {
  const positionals: string[] = [];
  const flags: Flags = {};

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];

    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }

    const name = token.slice(2);
    const next = tokens[index + 1];

    if (BOOLEAN_FLAGS.has(name) || next === undefined || next.startsWith("--")) {
      flags[name] = true;
    } else {
      flags[name] = next;
      index += 1;
    }
  }

  return { positionals, flags };
}

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

function requireInt(value: string | boolean | undefined, name: string): number {
  const parsed = typeof value === "string" ? Number(value) : NaN;

  if (!Number.isInteger(parsed)) {
    fail(`${name} must be an integer (got ${String(value)})`);
  }

  return parsed;
}

function requirePositiveInt(value: string | boolean | undefined, name: string): number {
  const parsed = requireInt(value, name);

  if (parsed < 1) {
    fail(`${name} must be at least 1 (got ${parsed})`);
  }

  return parsed;
}

const POP_ALIASES: Record<string, PopType> = {
  c: "citizens",
  citizen: "citizens",
  citizens: "citizens",
  f: "freemen",
  freeman: "freemen",
  freemen: "freemen",
  s: "slaves",
  slave: "slaves",
  slaves: "slaves",
};

function parsePopType(value: string | undefined): PopType {
  const pop = value ? POP_ALIASES[value.toLowerCase()] : undefined;

  if (!pop) {
    fail(`expected a pop type (citizens|freemen|slaves), got ${String(value)}`);
  }

  return pop;
}

/** "citizens=1,slaves=2" (or "c=1,s=2") → Pops. */
function parsePops(spec: string | undefined): Pops {
  const pops: Pops = { citizens: 0, freemen: 0, slaves: 0 };

  if (!spec) {
    fail("expected a pop spec like citizens=2,slaves=1 (or c=2,s=1)");
  }

  for (const part of spec.split(",")) {
    const [key, rawAmount] = part.split("=");
    const pop = POP_ALIASES[key?.toLowerCase() ?? ""];
    const amount = Number(rawAmount);

    if (!pop || !Number.isInteger(amount) || amount < 0) {
      fail(`bad pop spec entry "${part}" — use e.g. citizens=2,slaves=1`);
    }

    pops[pop] += amount;
  }

  return pops;
}

const TILE_ID = /^-?\d+,-?\d+$/;

function requireTileId(value: string | undefined, name: string): string {
  if (!value || !TILE_ID.test(value)) {
    fail(`${name} must be a tile id like 0,0 or -2,1 (got ${String(value)})`);
  }

  return value;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function parseMode(flags: Flags): GameModeId {
  const mode = (typeof flags.mode === "string" ? flags.mode : "standard") as GameModeId;

  if (!GAME_MODES[mode]) {
    fail(`unknown mode "${mode}" — expected one of: ${Object.keys(GAME_MODES).join(", ")}`);
  }

  return mode;
}

/** Continental by default, as in the live game. The fixed opening's tiles exist only on
 *  the scenario board, so it falls back to scenario. */
function parseBoard(flags: Flags, fallback: BoardLayout = "continental"): BoardLayout {
  const board = typeof flags.board === "string" ? flags.board : fallback;

  if (board !== "continental" && board !== "archipelago" && board !== "scenario") {
    fail(`unknown board "${board}" — expected continental, archipelago or scenario`);
  }

  return board;
}

/** `--seats N` (two to five) or `--seats p0,p1,…`, a policy per seat, whose length is the
 *  count. Four without the flag. */
function parseSeatCount(flags: Flags): number {
  if (flags.seats === undefined) return 4;
  const value = String(flags.seats);
  const count = /^\d+$/.test(value) ? Number(value) : value.split(",").length;
  if (!(SEAT_COUNTS as readonly number[]).includes(count)) {
    fail(`--seats: a game seats ${SEAT_COUNTS.join(", ")}, not ${count} ("${value}")`);
  }
  return count;
}

/** `--seats slaver,civic,trader,master` → a policy per seat, plus the display names. A
 *  bare count names no policies. */
function parseSeats(
  flags: Flags,
): { policies: Record<PlayerId, Policy>; names: Record<PlayerId, string> } | null {
  if (typeof flags.seats !== "string" || /^\d+$/.test(flags.seats)) {
    return null;
  }

  const parts = flags.seats.split(",").map((entry) => entry.trim());
  const policies = {} as Record<PlayerId, Policy>;
  const names = {} as Record<PlayerId, string>;
  seatList({ seats: parseSeatCount(flags) }).forEach((id, index) => {
    policies[id] = resolvePolicy(parts[index]);
    names[id] = policies[id].name;
  });

  return { policies, names };
}

/** Rotate a per-seat map by `r` seats — seat i takes what sat `r` seats later, so
 *  running r=0..n−1 sends each policy through every seat exactly once. */
function rotateSeats<T>(base: Record<PlayerId, T>, r: number): Record<PlayerId, T> {
  const seats = Object.keys(base) as PlayerId[];
  const out = {} as Record<PlayerId, T>;
  seats.forEach((id, index) => {
    out[id] = base[seats[(index + r) % seats.length]];
  });
  return out;
}

/** The shifts of a seating that differ from one another. Four different seats give
 *  four; four identical seats give one, since every rotation is the same game. */
function distinctRotations(names: Record<PlayerId, string>): number[] {
  const seen = new Set<string>();
  return Object.keys(names)
    .map((_, r) => r)
    .filter((r) => {
      const seating = Object.values(rotateSeats(names, r)).join(",");
      if (seen.has(seating)) return false;
      seen.add(seating);
      return true;
    });
}

/** `--ruleset-patch p.json` over the board's own settings (Archipelago hops 3 hexes unless
 *  the file sets `placement.seaReach`) and the seat count's (`--seats`: the count and its
 *  goods), with `--years N|open` folded in as the game's length. Reports and saves record
 *  the result. */
function parsePatch(flags: Flags, board: BoardLayout): RulesetPatch | null {
  const file =
    typeof flags["ruleset-patch"] === "string"
      ? (JSON.parse(readFileSync(flags["ruleset-patch"], "utf8")) as RulesetPatch)
      : null;
  const patch = boardRulesetPatch(
    board,
    mergeRulesetPatches(seatsRulesetPatch(parseSeatCount(flags)), file),
  );
  if (flags.years === undefined) return patch;
  const years = flags.years === "open" ? null : requirePositiveInt(flags.years, "--years");
  return mergeRulesetPatches(patch, { victory: { years } });
}

/** `--tune-patch p.json` reads the dev tune-panel override map (dot-path → value),
 *  so a batch can A/B building content (costs and effect sizes)
 *  and ruleset scalars in the same shape the panel's "Copy patch" produces. */
function parseTune(flags: Flags): OverrideMap | null {
  if (typeof flags["tune-patch"] !== "string") {
    return null;
  }

  return JSON.parse(readFileSync(flags["tune-patch"], "utf8")) as OverrideMap;
}

function parseTuningPreset(flags: Flags): TuningPresetId | null {
  const value = flags["tune-preset"];
  if (value === undefined) return null;
  if (!isTuningPresetId(value)) {
    fail(
      `unknown tuning preset "${String(value)}" — expected one of: ${Object.keys(TUNING_PRESETS).join(", ")}`,
    );
  }
  return value;
}

/** `--without-ideas all|id,id` names the National Ideas a batch plays without. The draft
 *  needs an Idea a seat, so what is left is either none or at least one each. */
function parseWithoutIdeas(flags: Flags, ideas: { id: string }[]): string[] | null {
  const value = flags["without-ideas"];
  if (value === undefined) return null;
  const known = ideas.map((idea) => idea.id);
  const left = value === "all" ? known : String(value).split(",");
  const unknown = left.filter((id) => !known.includes(id));
  if (unknown.length > 0) {
    fail(
      `--without-ideas: unknown Idea ${unknown.join(", ")} (expected all, or: ${known.join(", ")})`,
    );
  }
  const kept = known.length - new Set(left).size;
  const seats = parseSeatCount(flags);
  if (kept > 0 && kept < seats) {
    fail(`--without-ideas leaves ${kept} Ideas: the draft needs ${seats}, or none`);
  }
  return known.filter((id) => left.includes(id));
}

/** `--restore id,id` names the agency package's changes a batch plays without: each
 *  plays the content it replaced. */
function parseRestore(flags: Flags): string[] | null {
  const value = flags.restore;
  if (value === undefined) return null;
  const known = Object.keys(RESTORES);
  const asked = String(value).split(",");
  const unknown = asked.filter((id) => !known.includes(id));
  if (unknown.length > 0) {
    fail(`--restore: unknown change ${unknown.join(", ")} (expected: ${known.join(", ")})`);
  }
  return known.filter((id) => asked.includes(id));
}

function parseOpening(flags: Flags, allowed: OpeningKind[]): OpeningKind {
  const opening = (typeof flags.opening === "string" ? flags.opening : "policy") as OpeningKind;

  if (!allowed.includes(opening)) {
    fail(`unknown opening "${opening}" — expected ${allowed.join(", ")}`);
  }

  return opening;
}

/**
 * `--decisions path.jsonl` → a sink that appends each bot decision as one JSON line.
 * `new` starts the file, since it starts the game; `auto` adds to it. Without the flag
 * there is no sink, and the bots keep no records.
 */
function decisionWriter(flags: Flags, fresh: boolean): DecisionSink | undefined {
  if (flags.decisions === undefined) return undefined;
  if (typeof flags.decisions !== "string") fail("--decisions needs a path");
  const path = flags.decisions;
  mkdirSync(dirname(path), { recursive: true });
  if (fresh) writeFileSync(path, "");
  return (decision) => appendFileSync(path, `${JSON.stringify(decision)}\n`);
}

function cmdNew(flags: Flags, file: string) {
  const seed = flags.seed !== undefined ? requireInt(flags.seed, "--seed") : createCliSeed();
  const mode = parseMode(flags);
  const opening: OpeningKind = flags["manual-setup"]
    ? "manual"
    : parseOpening(flags, ["policy", "random", "fixed"]);
  const boardLayout = parseBoard(flags, opening === "fixed" ? "scenario" : "continental");
  const patch = parsePatch(flags, boardLayout);

  const botSeed =
    flags["bot-seed"] !== undefined
      ? requireInt(flags["bot-seed"], "--bot-seed")
      : deriveBotSeed(seed);
  const seatRngs = createSeatRngs(botSeed, seatList({ seats: parseSeatCount(flags) }));
  const history: CommandRecord[] = [];

  const state = buildNewGame({
    seed,
    mode,
    patch,
    opening,
    boardLayout,
    seatRngs,
    policy: typeof flags.policy === "string" ? resolvePolicy(flags.policy) : undefined,
    seatPolicies: parseSeats(flags)?.policies,
    onMove: (_G, player, command) => history.push({ player, command }),
    onDecision: decisionWriter(flags, true),
  });

  const save: SaveFile = {
    version: SAVE_FORMAT_VERSION,
    ...CURRENT_RECIPE_VERSIONS,
    seed,
    mode,
    rulesetPatch: patch,
    definition: state.definition,
    opening,
    boardLayout: state.boardLayout,
    botRngState: seatRngStates(seatRngs),
    history,
    state,
  };

  saveGame(file, save);

  console.log(`New ${mode} game — seed ${seed}, opening ${opening}, saved to ${file}`);
  console.log(renderShow(state));
}

function cmdShow(flags: Flags, file: string) {
  const save = loadGame(file);

  if (flags.json) {
    console.log(JSON.stringify(save.state, null, 2));
    return;
  }

  const onlyPlayer =
    typeof flags.player === "string"
      ? (flags.player as SaveFile["state"]["currentPlayer"])
      : undefined;
  console.log(renderShow(save.state, onlyPlayer));
}

function cmdLog(flags: Flags, file: string) {
  const save = loadGame(file);
  const tail = flags.tail !== undefined ? requireInt(flags.tail, "--tail") : 20;
  console.log(renderLog(save.state, tail));
}

function cmdLegal(flags: Flags, file: string) {
  const save = loadGame(file);

  if (flags.json) {
    console.log(
      JSON.stringify(enumerateLegalOptions(save.state, save.state.currentPlayer), null, 2),
    );
    return;
  }

  console.log(renderLegal(save.state));
}

function applyAndSave(save: SaveFile, file: string, command: GameCommand, quiet = false) {
  const G = save.state;
  const player = G.currentPlayer;
  const result = transition(G.definition, G, player, command);

  if (!result.ok) {
    const reasons =
      result.reasons.length > 0 ? result.reasons.join(" ") : "(the engine gave no reason)";
    fail(`Command rejected: ${describeCommand(command, G.definition.content)} — ${reasons}`);
  }

  save.state = result.state;
  save.history.push({ player, command });
  saveGame(file, save);

  if (!quiet) {
    console.log(`player ${player}: ${describeCommand(command, G.definition.content)}`);
    for (const event of result.events) {
      console.log(`  ${event.entry.message}`);
    }
  }
}

/** Pick the current player's enumerated move matching `predicate` — lets named commands
 *  for payload-heavy actions (bank/civic/card/riot) reuse the validated move instead
 *  of hand-building its cost/option fields. */
function findLegal(
  G: HegemonyState,
  predicate: (command: GameCommand) => boolean,
  description: string,
): GameCommand {
  const match = enumerateLegalCommands(G, G.currentPlayer).find(predicate);

  if (!match) {
    fail(`no legal ${description} right now (see: legal)`);
  }

  return match;
}

function cmdMove(positionals: string[], file: string) {
  const save = loadGame(file);
  const [sub, ...args] = positionals;

  const command = ((): GameCommand => {
    switch (sub) {
      case "build":
        return {
          type: "buildBuilding",
          tileId: requireTileId(args[0], "tile"),
          buildingId: args[1] as BuildingId,
        };
      case "found":
        return {
          type: "foundColony",
          tileId: requireTileId(args[0], "target tile"),
          sourceTileId: requireTileId(args[1], "source tile"),
          pop: parsePopType(args[2]),
        };
      case "upgrade":
        return { type: "upgradeColonyToCity", tileId: requireTileId(args[0], "tile") };
      case "grow":
        return {
          type: "growPop",
          tileId: requireTileId(args[0], "tile"),
          pop: parsePopType(args[1]),
        };
      case "pops":
        return {
          type: "movePops",
          sourceTileId: requireTileId(args[0], "source tile"),
          targetTileId: requireTileId(args[1], "target tile"),
          pops: parsePops(args[2]),
        };
      case "place-capital":
        return {
          type: "placeCapital",
          tileId: requireTileId(args[0], "tile"),
          pops: parsePops(args[1]),
        };
      case "place-colony":
        return {
          type: "placeColony",
          tileId: requireTileId(args[0], "tile"),
          pops: parsePops(args[1]),
        };
      case "resolve":
        return {
          type: "resolveEvent",
          ...(args[0] !== undefined ? { targetTileId: requireTileId(args[0], "target tile") } : {}),
        };
      case "bank-sell":
        return findLegal(
          save.state,
          (move) => move.type === "bankSell" && move.material === args[0],
          `bank-sell ${args[0] ?? "<material>"}`,
        );
      case "bank-buy":
        return findLegal(
          save.state,
          (move) => move.type === "bankBuy" && move.material === args[0],
          `bank-buy ${args[0] ?? "<material>"}`,
        );
      case "promote": {
        const tileId = requireTileId(args[0], "tile");
        const from = parsePopType(args[1]);
        return findLegal(
          save.state,
          (move) => move.type === "promotePop" && move.tileId === tileId && move.from === from,
          "promote",
        );
      }
      case "demote": {
        const tileId = requireTileId(args[0], "tile");
        const from = parsePopType(args[1]);
        return findLegal(
          save.state,
          (move) => move.type === "demotePop" && move.tileId === tileId && move.from === from,
          "demote",
        );
      }
      case "dole":
        return findLegal(save.state, (move) => move.type === "dole", "the Dole");
      case "calm":
        return findLegal(save.state, (move) => move.type === "civicCalm", "civic calm");
      case "buy-card":
        return findLegal(save.state, (move) => move.type === "buyDevCard", "card to buy");
      case "insure":
        return findLegal(
          save.state,
          (move) =>
            move.type === "buyRiotInsurance" &&
            (args[0] === undefined || move.optionId === args[0]),
          "riot insurance",
        );
      case "resolve-riot":
        return findLegal(save.state, (move) => move.type === "resolveRiot", "resolve riot");
      case "riot-pop":
        return findLegal(
          save.state,
          (move) => move.type === "resolveRiotPop" && move.pay === args[0],
          `riot-pop ${args[0] ?? "<pop|card>"}`,
        );
      case "index": {
        const commands = enumerateLegalCommands(save.state, save.state.currentPlayer);
        const index = requireInt(args[0], "move index");

        if (index < 0 || index >= commands.length) {
          fail(
            `command index ${index} out of range — legal commands: 0..${commands.length - 1} (see: legal)`,
          );
        }

        return commands[index];
      }
      default:
        fail(`unknown move "${String(sub)}" — see: npm run sim -- help`);
    }
  })();

  applyAndSave(save, file, command);
}

function cmdEndTurn(file: string) {
  const save = loadGame(file);
  applyAndSave(save, file, { type: "endTurn" });
}

function cmdPreview(positionals: string[], flags: Flags, file: string) {
  const save = loadGame(file);
  const G = save.state;
  const playerID = G.currentPlayer;
  const [sub, ...args] = positionals;

  if (!sub && flags.index === undefined) {
    console.log(renderProjection(G, playerID));
    return;
  }

  // `--index N` previews the Nth legal move. Many move types have no economy preview;
  // that is reported cleanly (exit 0), not treated as an error.
  if (flags.index !== undefined) {
    const commands = enumerateLegalCommands(G, playerID);
    const index = requireInt(flags.index, "--index");

    if (index < 0 || index >= commands.length) {
      fail(`command index ${index} out of range — legal commands: 0..${commands.length - 1}`);
    }

    const command = commands[index];
    const preview = previewLegalCommand(save, command);

    if (!preview) {
      console.log(
        `No economy preview for "${command.type}" commands — this action has no resource projection.`,
      );
      return;
    }

    console.log(renderPreview(preview));
    return;
  }

  const preview = ((): EconomyPreview | null => {
    switch (sub) {
      case "build":
        return previewBuildBuilding(
          G,
          playerID,
          requireTileId(args[0], "tile"),
          args[1] as BuildingId,
        );
      case "found":
        return previewFoundColony(
          G,
          playerID,
          requireTileId(args[0], "target tile"),
          requireTileId(args[1], "source tile"),
          parsePopType(args[2]),
        );
      case "upgrade":
        return previewUpgradeColonyToCity(G, playerID, requireTileId(args[0], "tile"));
      case "pops":
        return previewMovePops(
          G,
          playerID,
          requireTileId(args[0], "source tile"),
          requireTileId(args[1], "target tile"),
          parsePops(args[2]),
        );
      default:
        fail(
          `unknown preview "${String(sub)}" — expected build, found, upgrade, pops, or --index N`,
        );
    }
  })();

  if (!preview) {
    fail("That action is not currently legal, so there is nothing to preview.");
  }

  console.log(renderPreview(preview));
}

function previewLegalCommand(save: SaveFile, move: GameCommand): EconomyPreview | null {
  const G = save.state;
  const playerID = G.currentPlayer;

  switch (move.type) {
    case "buildBuilding":
      return previewBuildBuilding(G, playerID, move.tileId, move.buildingId);
    case "foundColony":
      return previewFoundColony(G, playerID, move.tileId, move.sourceTileId, move.pop);
    case "upgradeColonyToCity":
      return previewUpgradeColonyToCity(G, playerID, move.tileId);
    case "movePops":
      return previewMovePops(G, playerID, move.sourceTileId, move.targetTileId, move.pops);
    case "placeCapital":
      return previewPlaceSettlement(G, playerID, "capital", move.tileId, move.pops);
    case "placeColony":
      return previewPlaceSettlement(G, playerID, "colony", move.tileId, move.pops);
    default:
      // Many moves (grow, bank, civic, cards, endTurn…) have no economy projection —
      // that is not an error; the caller reports it and exits cleanly.
      return null;
  }
}

function cmdAuto(flags: Flags, file: string) {
  const save = loadGame(file);
  if (flags.seats !== undefined && parseSeatCount(flags) !== seatsOf(save.state).length) {
    fail(`--seats: the save seats ${seatsOf(save.state).length}`);
  }
  const turns = flags.turns !== undefined ? requirePositiveInt(flags.turns, "--turns") : 40;
  const policy = resolvePolicy(typeof flags.policy === "string" ? flags.policy : "random");
  // Continue the save's bot streams by default so command sequences stay reproducible.
  const rngs =
    flags["bot-seed"] !== undefined
      ? createSeatRngs(requireInt(flags["bot-seed"], "--bot-seed"), seatsOf(save.state))
      : resumeSeatRngs(save.botRngState);
  const quiet = Boolean(flags.quiet);

  save.state = runTurns(
    save.state,
    policy,
    rngs,
    turns,
    {
      onMove: (_G, player, command) => {
        save.history.push({ player, command });
        if (!quiet) {
          console.log(`player ${player}: ${describeCommand(command, _G.definition.content)}`);
        }
      },
      onDecision: decisionWriter(flags, false),
    },
    { seatPolicies: parseSeats(flags)?.policies },
  );

  save.botRngState = seatRngStates(rngs);
  saveGame(file, save);

  if (typeof flags.record === "string") {
    writeJson(flags.record, scriptFromSave(save));
    console.log(`Recorded ${save.history.length} moves to ${flags.record}.`);
  }

  console.log(`\nPlayed ${turns} turns with the ${policy.name} policy — saved to ${file}.`);
  console.log(renderHeader(save.state));
}

function cmdReplay(flags: Flags, file: string) {
  if (typeof flags.script !== "string") {
    fail("replay needs --script <path> (record one with: auto --record s.json)");
  }

  const script = JSON.parse(readFileSync(flags.script, "utf8")) as ScriptFile;
  const state = replayScript(script);
  const history = script.commands ?? script.moves?.map(normalizeCommandRecord) ?? [];

  console.log(
    `Replayed ${history.length} commands cleanly (seed ${script.seed}, mode ${script.mode}).`,
  );
  console.log(renderHeader(state));

  const out = typeof flags.out === "string" ? flags.out : flags.out === true ? file : undefined;

  if (out) {
    const save: SaveFile = {
      version: SAVE_FORMAT_VERSION,
      ...CURRENT_RECIPE_VERSIONS,
      seed: script.seed,
      mode: script.mode,
      rulesetPatch: script.rulesetPatch,
      definition: state.definition,
      opening: script.opening,
      boardLayout: state.boardLayout,
      // Resume the original bot streams where they were parked. A v1 script has one
      // number or none, and starts every seat from it or from the derived seed.
      botRngState: readSeatRngStates(
        script.botRngState,
        script.seed,
        (script as { version: number }).version === 1,
        seatsOf(state),
      ),
      history,
      state,
    };
    saveGame(out, save);
    console.log(`Saved the replayed game to ${out}.`);
  }
}

function writeJson(path: string, value: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2));
}

/** One game of a batch: its place in the serial order, its seed and its seating. */
type BatchGame = { index: number; seed: number; rotation: number };

/** One core is left for the parent process and the rest of the machine. */
const MAX_JOBS = Math.max(1, availableParallelism() - 1);

function cmdBatch(flags: Flags) {
  if (flags.games === undefined) {
    fail("batch needs --games <N>");
  }

  const games = requirePositiveInt(flags.games, "--games");
  const policy = resolvePolicy(typeof flags.policy === "string" ? flags.policy : "random");
  const seats = parseSeats(flags);
  const rotate = Boolean(flags.rotate);

  if (rotate && !seats) {
    fail(
      "--rotate needs --seats <p0,p1,p2,p3> (there is nothing to rotate without per-seat policies)",
    );
  }

  const mode = parseMode(flags);
  const boardLayout = parseBoard(flags);
  const patch = parsePatch(flags, boardLayout);
  const opening = parseOpening(flags, ["policy", "random"]);
  const tune = parseTune(flags);
  const presetId = parseTuningPreset(flags);
  const resolved = resolveTuning(GAME_MODES[mode].ruleset, presetId, tune ?? {}, patch);
  const effectivePatch = resolved.rulesetPatch;
  const restored = parseRestore(flags);
  const content = restoreContent(resolved.content, restored ?? []);
  const withoutIdeas = parseWithoutIdeas(flags, content.nationalIdeas);
  const definition =
    restored || withoutIdeas
      ? createGameDefinition({
          ruleset: resolved.ruleset,
          content: {
            ...content,
            nationalIdeas: content.nationalIdeas.filter((idea) => !withoutIdeas?.includes(idea.id)),
          },
        })
      : resolved.definition;
  // The default cap plays the whole game: one turn a seat a year.
  const turns =
    flags.turns !== undefined
      ? requirePositiveInt(flags.turns, "--turns")
      : lastYear(definition) * seatsOf(definition).length;
  const asked = flags.jobs !== undefined ? requirePositiveInt(flags.jobs, "--jobs") : 1;

  /** Plays one game into an Aggregator of its own. A game depends on nothing but its
   *  seed and seating, so its data is the same whichever process plays it. */
  const play = ({ index, seed, rotation }: BatchGame): BatchData => {
    const aggregator = new Aggregator();
    const seatPolicies = seats ? rotateSeats(seats.policies, rotation) : undefined;
    const seatNames = seats ? rotateSeats(seats.names, rotation) : undefined;

    const G = runGame({
      seed,
      mode,
      patch: effectivePatch,
      definition,
      opening,
      boardLayout,
      policy,
      seatPolicies,
      turns,
      trimLogTo: 200,
      hooks: {
        onGameStart: (state) =>
          aggregator.beginGame(
            index,
            seed,
            state,
            seatNames ??
              (Object.fromEntries(seatsOf(state).map((id) => [id, policy.name])) as Record<
                PlayerId,
                string
              >),
          ),
        onMove: (state, player, move) => aggregator.onMove(state, player, move),
        onTurnEnd: (state) => aggregator.onTurnEnd(state),
        onForceEndTurn: (state, resolutions) => aggregator.onForceEndTurn(state, resolutions),
      },
    });

    aggregator.endGame(G);
    return aggregator.data;
  };

  if (flags.worker) {
    serveGames(play);
    return;
  }

  const baseSeed = flags.seed !== undefined ? requireInt(flags.seed, "--seed") : createCliSeed();
  const reportPath = typeof flags.report === "string" ? flags.report : ".sim/report.json";
  const csvPath = typeof flags.csv === "string" ? flags.csv : undefined;
  const logEvery = games <= 20 ? 1 : 10;
  // Rotation reseats each policy through every seat on the SAME seed to cancel
  // first-player advantage; without it, one game per base seed. A rotation that
  // repeats a seating is the same game again, so only the distinct ones run.
  const rotations = seats && rotate ? distinctRotations(seats.names) : [0];
  if (rotate && rotations.length < seatsOf(definition).length) {
    console.log(
      `--rotate: ${rotations.length} of ${seatsOf(definition).length} seatings differ; each seed plays ${rotations.length === 1 ? "once" : `${rotations.length} games`}.`,
    );
  }

  const queue: BatchGame[] = [];
  for (let base = 0; base < games; base += 1) {
    for (const rotation of rotations) {
      queue.push({ index: queue.length, seed: (baseSeed + base) >>> 0, rotation });
    }
  }

  /** Each finished game's data, in the order the games finished. */
  const played: BatchData[] = [];
  const gamesLeft = Array.from({ length: games }, () => rotations.length);
  let seedsDone = 0;

  const writeReport = () => {
    // `absorb` adds the games in game order, so the report is the same however they
    // were shared out and whichever finished first.
    const aggregator = new Aggregator();
    aggregator.absorb(played);

    const report = aggregator.buildReport({
      games: queue.length,
      turns,
      policy: seats ? "mixed" : policy.name,
      mode,
      boardLayout,
      seats: seatsOf(definition).length,
      opening,
      seatPolicies: seats ? seats.names : null,
      rotations: rotations.length,
      baseSeed,
      botSeedRule: "seed ^ 0x9e3779b9, one stream a seat",
      rulesetPatch: effectivePatch,
      definition: definition.identity,
      withoutIdeas,
      restored,
      tunePatch: tune ?? null,
      tunePatchHash: resolved.manualPatchHash,
      tuningPresetId: resolved.presetId,
      resolvedContentHash: resolved.resolvedContentHash,
      generatedAt: new Date().toISOString(),
    });

    writeJson(reportPath, report);
    console.log(`\nReport written to ${reportPath}.`);

    if (csvPath) {
      mkdirSync(dirname(csvPath), { recursive: true });
      writeFileSync(
        csvPath,
        snapshotsToCsv(aggregator.allSnapshots(), report.perGame, aggregator.finalSnapshots()),
      );
      console.log(`Turn snapshots written to ${csvPath}.`);
    }

    console.log("\n" + renderBatchReport(report, lastYear(definition)));
  };

  /** Files a finished game. Workers finish seeds out of order, so the progress line
   *  counts the seeds done and names the one that finished last. */
  const finished = (game: BatchGame, data: BatchData) => {
    played.push(data);

    const base = Math.floor(game.index / rotations.length);
    gamesLeft[base] -= 1;
    if (gamesLeft[base] > 0) return;

    seedsDone += 1;
    if (seedsDone % logEvery === 0) {
      console.log(
        `seed ${seedsDone}/${games} done (${rotations.length > 1 ? `${rotations.length} rotations, ` : ""}seed ${game.seed})`,
      );
    }
    if (seedsDone === games) writeReport();
  };

  const jobs = Math.min(asked, MAX_JOBS, queue.length);
  if (asked > MAX_JOBS) {
    console.log(`--jobs ${asked}: capped at ${MAX_JOBS}, this machine's cores less one.`);
  }

  if (jobs === 1) {
    for (const game of queue) finished(game, play(game));
    return;
  }

  console.log(`Playing ${queue.length} games on ${jobs} worker processes.`);
  playOnWorkers(jobs, queue, finished, "batch");
}

/** A worker process's side of {@link playOnWorkers}. It says it is ready, then plays
 *  each game it is sent and hands the result back. It prints nothing. */
function serveGames<Game, Result>(play: (game: Game) => Result) {
  process.on("message", (game) => process.send!(play(game as Game)));
  process.send!(null);
}

/** Plays a queue of games on worker processes, each started with the parent's own flags
 *  and `--worker`, so it builds the same `play`. `finished` gets each result as it
 *  comes, and returns true once it needs no more: the workers stop and the rest of the
 *  queue is left unplayed. */
function playOnWorkers<Game, Result>(
  jobs: number,
  queue: Game[],
  finished: (game: Game, result: Result) => boolean | void,
  command: string,
) {
  let next = 0;
  let stopped = false;
  const workers = Array.from({ length: jobs }, () =>
    fork(fileURLToPath(import.meta.url), [...process.argv.slice(2), "--worker"], {
      serialization: "advanced",
    }),
  );
  // However the parent ends, no worker is left playing a game nobody will read.
  process.on("exit", () => workers.forEach((worker) => worker.kill()));

  for (const worker of workers) {
    let game: Game | undefined;

    // The first message says the worker is ready; each later one is the result of the
    // game it was sent. A free worker takes the next game, so a slow core plays fewer.
    worker.on("message", (result) => {
      if (stopped) return;
      if (game && finished(game, result as Result)) {
        stopped = true;
        workers.forEach((other) => other.kill());
        return;
      }
      game = queue[next];
      next += 1;
      if (game) worker.send(game);
      else worker.disconnect();
    });

    worker.on("exit", (code, signal) => {
      if (code !== 0 && !stopped) {
        fail(
          `A ${command} worker stopped early (${signal ?? `exit code ${code}`}); no report written.`,
        );
      }
    });
  }
}

/** `--board continental|archipelago|both`: the boards `compare` plays every seed on. */
function parseCompareBoards(flags: Flags): CompareBoard[] {
  const board = typeof flags.board === "string" ? flags.board : "continental";

  if (board === "both") return ["continental", "archipelago"];
  if (board !== "continental" && board !== "archipelago") {
    fail(`unknown board "${board}" — expected continental, archipelago or both`);
  }

  return [board];
}

/** A game's result and how long it took to play. */
type TimedOutcome = { outcome: GameOutcome; seconds: number };

function cmdCompare(flags: Flags) {
  if (typeof flags.a !== "string" || typeof flags.b !== "string") {
    fail("compare needs --a <policy> and --b <policy>");
  }

  // The comparison's tests are one A against three B: four seats only.
  if (parseSeatCount(flags) !== 4) fail("compare plays four seats; --seats does not apply");
  // The one place a bot is read off the command line.
  const [a, b] = [flags.a, flags.b].map((spec) => resolvePolicy(spec));
  const mode = parseMode(flags);
  const tables = parseCompareBoards(flags).map((board) => {
    const { definition, rulesetPatch } = resolveTuning(
      GAME_MODES[mode].ruleset,
      null,
      {},
      parsePatch(flags, board),
    );
    // A whole game, as `batch` plays it: one turn a seat a year.
    const turns = lastYear(definition) * 4;
    return { board, a, b, mode, patch: rulesetPatch, definition, turns };
  });

  const play = (game: CompareGame): TimedOutcome => {
    const started = Date.now();
    const outcome = playCompareGame(
      tables.find((table) => table.board === game.board)!,
      game,
    );
    return { outcome, seconds: (Date.now() - started) / 1000 };
  };

  if (flags.worker) {
    serveGames(play);
    return;
  }

  const config: CompareConfig = {
    a: flags.a,
    b: flags.b,
    sameBot: a === b,
    baseSeed: flags.seed !== undefined ? requireInt(flags.seed, "--seed") : 1000,
    margin: flags.margin !== undefined ? Number(flags.margin) : 0.08,
    cap: flags.games !== undefined ? requirePositiveInt(flags.games, "--games") : 200,
    mode,
    boards: tables.map(({ board, turns, patch, definition }) => ({
      board,
      turns,
      rulesetPatch: patch,
      definition: definition.identity,
    })),
  };
  const compare = (() => {
    try {
      return startCompare(config);
    } catch (error) {
      fail((error as Error).message);
    }
  })();

  const seeds = seedCount(config);
  const perSeed = tables.length * 4;
  console.log(
    `Comparing ${config.a} (A) against ${config.b} (B): up to ${seeds * perSeed} games, ` +
      `${seeds} seeds from ${config.baseSeed} with A in each seat on ${tables.map((table) => table.board).join(" and ")}.`,
  );
  if (seeds * perSeed !== config.cap) {
    console.log(
      `--games ${config.cap}: rounded down to ${seeds * perSeed}, whole seeds of ${perSeed} games.`,
    );
  }
  if (config.sameBot) {
    console.log("The same bot on both sides: each game is counted for all four seats.");
  }

  const started = Date.now();
  const timed: { game: CompareGame; seconds: number }[] = [];
  let seedsCounted = 0;

  /** Files a finished game, and writes the report once the tests stop or the cap is
   *  reached. Seeds are counted in seed order, so the progress line waits for the
   *  slowest game of the next seed. */
  const finished = (game: CompareGame, { outcome, seconds }: TimedOutcome) => {
    timed.push({ game, seconds });
    const progress = compare.record(game, outcome);

    if (progress.seeds > seedsCounted) {
      seedsCounted = progress.seeds;
      console.log(
        `seed ${progress.seeds}/${seeds} counted: A won ${progress.wins} of ${progress.games} ` +
          `(stronger ${progress.stronger.toFixed(2)}, weaker ${progress.weaker.toFixed(2)})`,
      );
    }
    if (!progress.done) return false;

    const report = compare.report(new Date().toISOString());
    // Seconds change with the machine and with --jobs, as does what was in flight at
    // the stop. They sit under a key of their own, so the rest is the same file.
    const timing = {
      wallSeconds: (Date.now() - started) / 1000,
      gamesPlayed: timed.length,
      gamesDropped: timed.filter((entry) => entry.game.block >= progress.seeds).length,
      games: timed
        .sort((x, y) => x.game.block - y.game.block || x.game.slot - y.game.slot)
        .map(({ game: { seed, board, aSeat }, seconds }) => ({ seed, board, aSeat, seconds })),
    };

    if (typeof flags.report === "string") {
      writeJson(flags.report, { ...report, timing });
      console.log(`\nReport written to ${flags.report}.`);
    }
    console.log("\n" + renderCompareReport(report, timing));
    return true;
  };

  const asked = flags.jobs !== undefined ? requirePositiveInt(flags.jobs, "--jobs") : 1;
  const jobs = Math.min(asked, MAX_JOBS, compare.games.length);
  if (asked > MAX_JOBS) {
    console.log(`--jobs ${asked}: capped at ${MAX_JOBS}, this machine's cores less one.`);
  }

  if (jobs === 1) {
    for (const game of compare.games) {
      if (finished(game, play(game))) break;
    }
    return;
  }

  console.log(`Playing on ${jobs} worker processes.`);
  playOnWorkers(jobs, compare.games, finished, "compare");
}

const BASELINE_PATH = fileURLToPath(new URL("./masterBaseline.json", import.meta.url));

/** Plays master's twelve baseline games and checks each against its stored fingerprint,
 *  or stores them again with `--write`. */
function cmdBaseline(flags: Flags) {
  const play = (game: BaselineGame) => playBaselineGame(game, parsePatch({}, game.board));

  if (flags.worker) {
    serveGames(play);
    return;
  }

  const stored = JSON.parse(readFileSync(BASELINE_PATH, "utf8")) as Record<string, string>;
  const found: Record<string, string> = {};

  const finished = (game: BaselineGame, fingerprint: string) => {
    found[baselineKey(game)] = fingerprint;
    const same = stored[baselineKey(game)] === fingerprint;
    console.log(`${baselineKey(game)}: ${flags.write ? fingerprint : same ? "same" : "CHANGED"}`);
    if (Object.keys(found).length < BASELINE_GAMES.length) return false;

    const changed = baselineChanges(stored, found);
    if (flags.write) {
      // Stored in the games' own order, whatever order the workers finished in, and
      // ended with a newline so the stored file passes the format check.
      const fingerprints = Object.fromEntries(
        BASELINE_GAMES.map((each) => [baselineKey(each), found[baselineKey(each)]]),
      );
      writeFileSync(BASELINE_PATH, `${JSON.stringify(fingerprints, null, 2)}\n`);
      console.log(`\nStored ${BASELINE_GAMES.length} fingerprints, ${changed.length} of them new.`);
    } else if (changed.length > 0) {
      console.log(
        `\nMaster plays ${changed.length} of ${BASELINE_GAMES.length} baseline games differently. ` +
          "If that is meant, store them again with --write and say so in the PR.",
      );
      process.exitCode = 1;
    } else {
      console.log(`\nMaster plays all ${BASELINE_GAMES.length} baseline games as recorded.`);
    }
    return true;
  };

  const asked = flags.jobs !== undefined ? requirePositiveInt(flags.jobs, "--jobs") : 1;
  const jobs = Math.min(asked, MAX_JOBS, BASELINE_GAMES.length);
  if (jobs === 1) {
    for (const game of BASELINE_GAMES) finished(game, play(game));
    return;
  }
  playOnWorkers(jobs, BASELINE_GAMES, finished, "baseline");
}

const BUILDING_IDS = getAuthoredGameContent()
  .buildings.map((building) => building.id)
  .join("|");
const POLICY_IDS = Object.keys(POLICIES).join("|");

const HELP = `Hegemony headless sim — usage: npm run sim -- <command> [args] [--file path]

Save file defaults to ${DEFAULT_SAVE_PATH}.

  new        --seed N [--mode standard|fastStart|deathmatch] [--ruleset-patch p.json] [--years N|open]
             [--manual-setup | --opening policy|random|fixed] [--bot-seed N] [--board continental|archipelago|scenario]
             [--policy ${POLICY_IDS}] [--seats ${POLICY_IDS}×4] [--decisions d.jsonl]
  show       [--json] [--player 0..3]
  log        [--tail N]
  legal      [--json]                      list this player's legal moves, indexed
  preview                                  income projection for the current player
  preview    build <tile> <building> | found <tile> <src> <pop> | upgrade <tile>
             | pops <src> <dst> <popSpec> | --index N   (--index previews any legal move)
  move       build <tile> <building>       building: ${BUILDING_IDS}
             found <tile> <srcTile> <pop>
             upgrade <tile>
             grow <tile> <pop>
             pops <srcTile> <dstTile> <popSpec>     popSpec: citizens=1,slaves=2 (or c=1,s=2)
             promote <tile> <pop> | demote <tile> <pop>
             bank-sell <material> | bank-buy <material>
             calm | dole | buy-card | insure [optionId] | resolve-riot | riot-pop <pop|card>
             place-capital <tile> <popSpec>
             place-colony <tile> <popSpec>
             resolve [targetTile]
             index <N>                     apply the Nth move from \`legal\`
  end-turn
  auto       [--turns N] [--policy ${POLICY_IDS}] [--seats ${POLICY_IDS}×4] [--record s.json] [--quiet]
             [--decisions d.jsonl]         one JSON line for each choice a bot makes
  batch      --games N [--turns N] [--policy ${POLICY_IDS}] [--seed N] [--board continental|archipelago|scenario]
             [--opening policy|random]
             [--ruleset-patch p.json] [--years N|open] [--tune-preset low-number-core-v1] [--tune-patch p.json]
             [--seats ${POLICY_IDS}×4] [--rotate]
             [--without-ideas all|id,id]   play without those National Ideas
             [--restore id,id]             play the content an agency change replaced:
                                           ${Object.keys(RESTORES).join(", ")}
             [--jobs N]                    worker processes to play the games on: 1 by default,
                                           at most the cores less one (${MAX_JOBS} here); same report
             [--report r.json] [--csv t.csv]
  compare    --a ${POLICY_IDS} --b ${POLICY_IDS}
             is bot A stronger than bot B? A takes one seat and B three, every seed with
             A in each seat; it stops once the answer is clear
             [--games 200]                 the most games to play, in whole seeds
             [--board continental|archipelago|both] [--seed 1000]
             [--margin 0.08]               the gap in win rate to look for, around 25%
             [--mode …] [--ruleset-patch p.json] [--years N] [--jobs N] [--report r.json]
  baseline   [--write] [--jobs N]
             plays master's twelve baseline games and checks each against its stored
             fingerprint; --write stores them again after a change meant to alter its play
  replay     --script s.json [--out save.json]

Tile ids are axial "q,r" coords, e.g. 0,0 or -2,1.
A policy is a name, or a bot's name and the numbers to replace: master:look.years=2:search.width=2
(docs/reference/ai.md, Profiles).`;

function main() {
  const [command, ...rest] = process.argv.slice(2);
  const { positionals, flags } = parseArgs(rest);
  const file = typeof flags.file === "string" ? flags.file : DEFAULT_SAVE_PATH;

  switch (command) {
    case "new":
      return cmdNew(flags, file);
    case "show":
      return cmdShow(flags, file);
    case "log":
      return cmdLog(flags, file);
    case "legal":
      return cmdLegal(flags, file);
    case "move":
      return cmdMove(positionals, file);
    case "end-turn":
      return cmdEndTurn(file);
    case "preview":
      return cmdPreview(positionals, flags, file);
    case "auto":
      return cmdAuto(flags, file);
    case "replay":
      return cmdReplay(flags, file);
    case "batch":
      return cmdBatch(flags);
    case "compare":
      return cmdCompare(flags);
    case "baseline":
      return cmdBaseline(flags);
    case "help":
    case undefined:
      console.log(HELP);
      return;
    default:
      fail(`unknown command "${command}"\n\n${HELP}`);
  }
}

main();
