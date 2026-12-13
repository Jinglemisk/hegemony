import { describe, expect, it } from "vitest";

import { copyForEval } from "../game/evalCopy";
import { transitionForEval } from "../game/legalMoves";
import type { HegemonyState } from "../game/types";
import { seatList } from "../game/seats";
import { victoryCardsHeld, victoryStandings } from "../game/victory";
import { randomPolicy } from "./policies";
import { runGame } from "./runner";

const FOUR_SEATS = seatList({});

/** What a copy may share with its source: what no rule edits in place (evalCopy.ts). */
const SHARED = [
  /^definition$/,
  /^ruleset$/,
  /^bank$/,
  /^log\.\d+$/,
  /^(yearDrawPile|yearDiscardPile|playerDrawPile|playerDiscardPile)\.\d+$/,
  /^(activeYearCard|lastPlayerEvent)$/,
  /^board\.tiles\.\d+\.resource$/,
  /^board\.luxuries\.\d+\.tileIds$/,
  /^players\.\d+\.nationalIdeas\.\d+$/,
];

/** The paths of the objects `copy` shares with `source`, outside the agreed ones. */
function sharedPaths(source: unknown, copy: unknown, path = ""): string[] {
  if (typeof source !== "object" || source === null) return [];
  if (SHARED.some((pattern) => pattern.test(path))) return [];
  if (source === copy) return [path];
  return Object.keys(source).flatMap((key) =>
    sharedPaths(
      (source as Record<string, unknown>)[key],
      (copy as Record<string, unknown>)[key],
      path ? `${path}.${key}` : key,
    ),
  );
}

describe("the evaluation fast path over a generated game", () => {
  it("follows transition move for move and never touches the state it starts from", () => {
    let real: HegemonyState | null = null;
    // A second game advanced by the fast path alone, each state made from the last.
    let tried: HegemonyState | null = null;
    let moves = 0;

    runGame({
      seed: 29,
      mode: "standard",
      policy: randomPolicy,
      turns: 40,
      hooks: {
        onMove: (next, player, command) => {
          if (real && tried) {
            const from = tried;
            const result = transitionForEval(from, player, command);
            if (!result.ok) throw new Error(`refused ${JSON.stringify(command)}`);
            tried = result.state;
            moves += 1;
            // The state it started from still reads as the published one before it.
            expect(JSON.stringify(from) === JSON.stringify(real), command.type).toBe(true);
            expect(JSON.stringify(tried) === JSON.stringify(next), command.type).toBe(true);
          } else {
            tried = copyForEval(next);
          }
          real = next;

          expect(sharedPaths(next, copyForEval(next))).toEqual([]);
          const standings = victoryStandings(next);
          for (const seat of FOUR_SEATS)
            expect(victoryCardsHeld(next, seat)).toBe(
              standings.filter((standing) => standing.holder === seat).length,
            );
        },
      },
    });

    expect(moves).toBeGreaterThan(200);
  });
});
