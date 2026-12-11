import { createHash } from "node:crypto";

import { PLAYER_IDS } from "../game/data";
import { GAME_MODES } from "../game/ruleset";
import type { CommandRecord, RulesetPatch } from "./io";
import { POLICIES } from "./policies";
import { runGame } from "./runner";

/**
 * Master is the yardstick every new bot is measured against, so it must not drift. These
 * twelve whole games are its record: three seeds on both boards, four masters and the
 * mixed table. A change that claims to alter no move must leave every fingerprint as it
 * is; a change that means to alter master's play records them again, and says so.
 */
export type BaselineGame = {
  seed: number;
  board: "continental" | "archipelago";
  table: "masters" | "mixed";
};

export const BASELINE_GAMES: BaselineGame[] = [1000, 1001, 1002].flatMap((seed) =>
  (["continental", "archipelago"] as const).flatMap((board) =>
    (["masters", "mixed"] as const).map((table) => ({ seed, board, table })),
  ),
);

export function baselineKey({ seed, board, table }: BaselineGame): string {
  return `${seed}-${board}-${table}`;
}

/** One baseline game played whole, as a hash of every command and the final state. */
export function playBaselineGame(game: BaselineGame, patch: RulesetPatch | null): string {
  const years = GAME_MODES.standard.ruleset.victory.years;
  if (years === null) throw new Error("the baseline needs a game of a fixed length");
  const history: CommandRecord[] = [];
  const state = runGame({
    seed: game.seed,
    mode: "standard",
    patch,
    boardLayout: game.board,
    policy: POLICIES.master,
    seatPolicies:
      game.table === "mixed"
        ? { "0": POLICIES.slaver, "1": POLICIES.civic, "2": POLICIES.trader }
        : undefined,
    turns: years * PLAYER_IDS.length,
    hooks: { onMove: (_G, player, command) => history.push({ player, command }) },
  });
  return createHash("sha256").update(JSON.stringify({ history, state })).digest("hex");
}

/** The games whose fingerprint differs from the stored one, or is not stored. */
export function baselineChanges(
  stored: Record<string, string>,
  found: Record<string, string>,
): string[] {
  return Object.keys(found).filter((key) => stored[key] !== found[key]);
}
