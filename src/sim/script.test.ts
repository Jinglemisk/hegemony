import { describe, expect, it } from "vitest";

import { resolveTuning } from "../dev/tuning";
import { getAuthoredGameContent } from "../game/content";
import { createGameDefinition } from "../game/definition";
import { GAME_MODES } from "../game/ruleset";
import { createInitialStateFromDefinition } from "../game/state";
import type { CommandRecord, SaveFile } from "./io";
import { randomPolicy } from "./policies";
import { createSeatRngs, deriveBotSeed, resumeSeatRngs, seatRngStates } from "./rng";
import { runGame, runTurns } from "./runner";
import { ReplayDivergenceError, replayScript, scriptFromSave } from "./script";
import { buildNewGame } from "./setup";
import {
  CURRENT_RECIPE_VERSIONS,
  SAVE_FORMAT_VERSION,
  SCRIPT_FORMAT_VERSION,
  UnsupportedVersionError,
} from "../game/version";

/** A parked bot stream per seat, for scripts that are only replayed. */
const PARKED = { "0": 1, "1": 1, "2": 1, "3": 1 };

describe("record/replay", () => {
  it("replays legacy move records while stripping their derived costs", () => {
    const commands: CommandRecord[] = [];
    const G = runGame({
      seed: 19,
      mode: "standard",
      policy: randomPolicy,
      turns: 4,
      hooks: { onMove: (_G, player, command) => commands.push({ player, command }) },
    });
    const moves = commands.map(({ player, command }) => ({
      player,
      move: { ...command, cost: { gold: 0 } },
    }));

    const replayed = replayScript({
      version: 1,
      seed: 19,
      mode: "standard",
      rulesetPatch: null,
      opening: "random",
      moves,
    });

    expect(JSON.stringify(replayed)).toBe(JSON.stringify(G));
  });

  it("pins and replays the exact low-number definition after a JSON round trip", () => {
    const commands: CommandRecord[] = [];
    const definition = resolveTuning(GAME_MODES.standard.ruleset, "low-number-core-v1").definition;
    const G = runGame({
      seed: 31,
      mode: "standard",
      definition,
      policy: randomPolicy,
      turns: 12,
      hooks: { onMove: (_G, player, command) => commands.push({ player, command }) },
    });
    const serializedScript = JSON.parse(
      JSON.stringify({
        version: SCRIPT_FORMAT_VERSION,
        ...CURRENT_RECIPE_VERSIONS,
        seed: 31,
        mode: "standard",
        rulesetPatch: null,
        definition,
        opening: "random",
        boardLayout: G.boardLayout,
        botRngState: PARKED,
        commands,
      }),
    );

    const replayed = replayScript(serializedScript);

    expect(replayed.definitionId).toBe(definition.identity.id);
    expect(JSON.stringify(replayed)).toBe(JSON.stringify(G));
  });

  it("replaying a recorded game reproduces the state byte-for-byte", () => {
    const commands: CommandRecord[] = [];
    const G = runGame({
      seed: 21,
      mode: "standard",
      policy: randomPolicy,
      turns: 20,
      hooks: { onMove: (_G, player, command) => commands.push({ player, command }) },
    });

    const replayed = replayScript({
      version: SCRIPT_FORMAT_VERSION,
      ...CURRENT_RECIPE_VERSIONS,
      seed: 21,
      mode: "standard",
      rulesetPatch: null,
      opening: "random",
      definition: G.definition,
      boardLayout: G.boardLayout,
      botRngState: PARKED,
      commands,
    });

    expect(JSON.stringify(replayed)).toBe(JSON.stringify(G));
  });

  it("replays byte for byte through die rolls and a reshuffle on their own streams", () => {
    // One copy of each player event: twelve cards, so a short game shuffles them back in.
    const content = getAuthoredGameContent();
    const definition = createGameDefinition({
      ruleset: GAME_MODES.standard.ruleset,
      content: {
        ...content,
        playerEvents: content.playerEvents.map((card) => ({ ...card, count: 1 })),
      },
    });
    const commands: CommandRecord[] = [];
    const G = runGame({
      seed: 22,
      mode: "standard",
      definition,
      policy: randomPolicy,
      turns: 24,
      hooks: { onMove: (_G, player, command) => commands.push({ player, command }) },
    });
    const start = createInitialStateFromDefinition(definition, 22, G.boardLayout);
    expect(G.rng.playerEvents).not.toBe(start.rng.playerEvents);
    expect(G.rng.dice).not.toBe(start.rng.dice);

    const script = JSON.parse(
      JSON.stringify({
        version: SCRIPT_FORMAT_VERSION,
        ...CURRENT_RECIPE_VERSIONS,
        seed: 22,
        mode: "standard",
        rulesetPatch: null,
        definition,
        opening: "random",
        boardLayout: G.boardLayout,
        botRngState: PARKED,
        commands,
      }),
    );

    expect(JSON.stringify(replayScript(script))).toBe(JSON.stringify(G));
  });

  it("throws when the script diverges from the rules", () => {
    const commands: CommandRecord[] = [];
    runGame({
      seed: 21,
      mode: "standard",
      policy: randomPolicy,
      turns: 4,
      hooks: { onMove: (_G, player, command) => commands.push({ player, command }) },
    });

    // Wrong seed → different decks/board draws → the recorded moves stop fitting.
    expect(() =>
      replayScript({
        version: 1,
        seed: 22,
        mode: "standard",
        rulesetPatch: null,
        opening: "random",
        commands,
      }),
    ).toThrow(ReplayDivergenceError);
  });

  it("distinguishes unsupported history from deterministic divergence", () => {
    expect(() => replayScript({ version: 99 } as never)).toThrow(UnsupportedVersionError);
    expect(() =>
      replayScript({
        version: SCRIPT_FORMAT_VERSION,
        ...CURRENT_RECIPE_VERSIONS,
        stateSchemaVersion: 99,
        seed: 1,
        mode: "standard",
        rulesetPatch: null,
        definition: runGame({
          seed: 1,
          mode: "standard",
          policy: randomPolicy,
          turns: 0,
        }).definition,
        opening: "random",
        boardLayout: "scenario",
        botRngState: PARKED,
        commands: [],
      }),
    ).toThrow(UnsupportedVersionError);
  });

  it("carries the bot RNG streams so a continued replay matches a continued original", () => {
    const seed = 77;
    const history: CommandRecord[] = [];
    const rng = createSeatRngs(deriveBotSeed(seed));
    const G = buildNewGame({
      seed,
      mode: "standard",
      opening: "random",
      seatRngs: rng,
      onMove: (_G, player, command) => history.push({ player, command }),
    });
    const state = runTurns(G, randomPolicy, rng, 12, {
      onMove: (_G, player, command) => history.push({ player, command }),
    });

    const save: SaveFile = {
      version: SAVE_FORMAT_VERSION,
      ...CURRENT_RECIPE_VERSIONS,
      seed,
      mode: "standard",
      rulesetPatch: null,
      definition: state.definition,
      opening: "random",
      boardLayout: state.boardLayout,
      botRngState: seatRngStates(rng), // the ADVANCED stream positions
      history,
      state,
    };

    const script = scriptFromSave(save);
    expect(script.botRngState).toEqual(save.botRngState);

    // Rebuild the replayed save exactly as `replay --out` does.
    const replayedState = replayScript(script);
    const replayedBotRngState = script.botRngState;

    // Continue both from their parked streams → identical futures.
    const continuedOriginal = runTurns(
      structuredClone(save.state),
      randomPolicy,
      resumeSeatRngs(save.botRngState),
      8,
    );
    const continuedReplay = runTurns(
      structuredClone(replayedState),
      randomPolicy,
      resumeSeatRngs(replayedBotRngState),
      8,
    );
    expect(JSON.stringify(continuedReplay)).toBe(JSON.stringify(continuedOriginal));

    // Control: the old reset-to-start behavior diverges — which is the bug this fixes.
    const continuedReset = runTurns(
      structuredClone(replayedState),
      randomPolicy,
      createSeatRngs(deriveBotSeed(seed)),
      8,
    );
    expect(JSON.stringify(continuedReset)).not.toBe(JSON.stringify(continuedOriginal));
  });
});
