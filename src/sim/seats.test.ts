import { describe, expect, it } from "vitest";

import { getAuthoredGameContent } from "../game/content";
import { createGameDefinition } from "../game/definition";
import { devDeckInstances } from "../game/devCards";
import { assertGameInvariants } from "../game/invariants";
import {
  DEFAULT_RULESET,
  boardRulesetPatch,
  deriveRuleset,
  seatsRulesetPatch,
} from "../game/ruleset";
import { seatsOf } from "../game/seats";
import type { PlayerId } from "../game/types";
import { CURRENT_RECIPE_VERSIONS, SCRIPT_FORMAT_VERSION } from "../game/version";
import type { CommandRecord } from "./io";
import { randomPolicy, resolvePolicy } from "./policies";
import { runGame } from "./runner";
import { replayScript } from "./script";

const definitionAt = (seats: number) =>
  createGameDefinition({
    ruleset: deriveRuleset(
      DEFAULT_RULESET,
      boardRulesetPatch("archipelago", seatsRulesetPatch(seats))!,
    ),
    content: getAuthoredGameContent(),
  });

/** A whole game's commands and the seat each turn opened on. */
function play(seats: number, years: number, policy = randomPolicy) {
  const definition = definitionAt(seats);
  const commands: CommandRecord[] = [];
  const turnStarts: Array<{ year: number; seat: PlayerId }> = [];
  const G = runGame({
    seed: 40 + seats,
    mode: "standard",
    definition,
    boardLayout: "archipelago",
    policy,
    turns: years * seats,
    hooks: {
      onMove: (_G, player, command) => commands.push({ player, command }),
      onTurnEnd: (state) => turnStarts.push({ year: state.year, seat: state.currentPlayer }),
    },
  });
  return { definition, commands, turnStarts, G };
}

describe("two to five seats", () => {
  it("keeps the four-seat definition when the count is four", () => {
    expect(seatsRulesetPatch(4)).toBeNull();
    expect(definitionAt(4).identity.id).toBe(
      createGameDefinition({
        ruleset: deriveRuleset(DEFAULT_RULESET, boardRulesetPatch("archipelago")!),
        content: getAuthoredGameContent(),
      }).identity.id,
    );
  });

  it.each([2, 3, 5])(
    "plays %i seats on the same board, snaking setup and rotating the year",
    (n) => {
      const { G, commands, turnStarts, definition } = play(n, 3);
      const seats = seatsOf(G);
      expect(seats).toHaveLength(n);
      expect(Object.keys(G.players)).toEqual(seats);
      expect(G.board.tiles.filter((tile) => tile.terrain !== "oracle")).toHaveLength(36);
      expect(G.board.luxuries).toHaveLength(Math.min(7, 2 * n - 1));
      expect(devDeckInstances(definition.content, n)).toHaveLength({ 2: 26, 3: 33, 5: 49 }[n]!);
      assertGameInvariants(G, { strictCardConservation: true });

      // Setup snakes over n seats, then the Idea draft runs as the snake's next round.
      const setup = commands
        .filter(({ command }) => /^place|^(pick|take)/.test(command.type))
        .map(({ player }) => player);
      const forward = [...seats];
      const back = [...seats].reverse();
      expect(setup).toEqual([...forward, ...back, ...forward]);

      // Each year every seat plays once, starting one seat later than the year before.
      const byYear = new Map<number, PlayerId[]>();
      for (const { year, seat } of turnStarts)
        byYear.set(year, [...(byYear.get(year) ?? []), seat]);
      const whole = [...byYear].filter(([, order]) => order.length >= n);
      expect(whole.length).toBeGreaterThanOrEqual(1);
      for (const [year, order] of whole) {
        const opener = seats[(year - 1) % n];
        const at = seats.indexOf(opener);
        expect(order.slice(0, n)).toEqual([...seats.slice(at), ...seats.slice(0, at)]);
      }
    },
  );

  it.each([2, 3, 5])("replays a %i-seat game byte for byte", (n) => {
    const { G, commands, definition } = play(n, 2, resolvePolicy("easy"));
    const replayed = replayScript({
      version: SCRIPT_FORMAT_VERSION,
      ...CURRENT_RECIPE_VERSIONS,
      seed: 40 + n,
      mode: "standard",
      rulesetPatch: null,
      opening: "policy",
      definition,
      boardLayout: "archipelago",
      botRngState: Object.fromEntries(seatsOf(G).map((seat) => [seat, 1])),
      commands,
    });
    expect(G.year).toBeGreaterThan(1);
    expect(JSON.stringify(replayed)).toBe(JSON.stringify(G));
  });
});
