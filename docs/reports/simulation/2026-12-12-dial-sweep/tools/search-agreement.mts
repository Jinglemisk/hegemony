// Replays saved all-master games. At every position where master's turn search decided, asks
// other search sizes what they would play from the same position, then plays each one's turn
// out and scores where it ends with master's own score.
//   node --import tsx <this file> <save.json> ...
import { readFileSync } from "node:fs";

const ROOT = new URL("../../../../../src", import.meta.url).pathname;
const { transition, enumerateLegalCommands } = await import(`${ROOT}/game/legalMoves`);
const { hydrateGameDefinition } = await import(`${ROOT}/game/definition`);
const { createInitialStateFromDefinition } = await import(`${ROOT}/game/state`);
const { projectForPlayer } = await import(`${ROOT}/game/projection`);
const { resolvePolicy } = await import(`${ROOT}/sim/policies`);
const { createSimRng } = await import(`${ROOT}/sim/rng`);

const VARIANTS: Record<string, string> = {
  greedy: "master:search.width=1:search.depth=1",
  quarter: "master:search.width=1:search.depth=3",
  half: "master:search.width=2:search.depth=3",
  double: "master:search.width=6:search.depth=6",
};
const master = resolvePolicy("master");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Plays `policy`'s searched moves from `G` until it ends the turn or something else decides,
 *  and returns master's score of where that leaves it. */
function turnScore(policy: any, start: any, player: string): number | null {
  let G = start;
  for (let step = 0; step < 40; step += 1) {
    const commands = enumerateLegalCommands(G, player);
    const view = projectForPlayer(G.definition, G, player);
    let record: any = null;
    const move = policy.choose(view, commands, createSimRng(7), (d: any) => (record = d));
    if (record?.by !== "search") {
      let own: any = null;
      master.choose(view, commands, createSimRng(7), (d: any) => (own = d));
      return own?.standing?.score ?? null;
    }
    const result = transition(G.definition, G, player, move);
    if (!result.ok) return null;
    G = result.state;
    if (G.currentPlayer !== player || G.phase === "gameOver") return null;
  }
  return null;
}

for (const file of process.argv.slice(2)) {
  const save = JSON.parse(readFileSync(file, "utf8"));
  let G = createInitialStateFromDefinition(
    hydrateGameDefinition(save.definition),
    save.seed,
    save.boardLayout,
  );
  const by: Record<string, number> = {};
  const differs: Record<string, number> = Object.fromEntries(
    Object.keys(VARIANTS).map((name) => [name, 0]),
  );
  let searched = 0;
  let ends = 0;
  let options = 0;
  let lineLength = 0;
  let gain = 0;
  const turnEnds: Record<string, { same: number; worse: number; better: number; unknown: number; lost: number }> =
    Object.fromEntries(
      Object.keys(VARIANTS).map((name) => [name, { same: 0, worse: 0, better: 0, unknown: 0, lost: 0 }]),
    );

  for (const { player, command } of save.history) {
    const commands = enumerateLegalCommands(G, player);
    const view = projectForPlayer(G.definition, G, player);
    let record: any = null;
    const chosen = master.choose(view, commands, createSimRng(7), (d: any) => (record = d));
    by[record?.by ?? "none"] = (by[record?.by ?? "none"] ?? 0) + 1;
    if (record && (record.by === "search" || record.by === "end")) {
      searched += 1;
      if (record.by === "end") ends += 1;
      options += commands.length;
      if (record.by === "search") {
        lineLength += record.candidates?.[0]?.moves?.length ?? 0;
        gain += (record.best?.score ?? 0) - (record.standing?.score ?? 0);
      }
      for (const [name, spec] of Object.entries(VARIANTS)) {
        const other = resolvePolicy(spec).choose(view, commands, createSimRng(7));
        if (same(other, chosen)) continue;
        differs[name] += 1;
        const mine = turnScore(master, G, player);
        const theirs = turnScore(resolvePolicy(spec), G, player);
        const tally = turnEnds[name];
        if (mine === null || theirs === null) tally.unknown += 1;
        else if (Math.abs(mine - theirs) < 1e-6) tally.same += 1;
        else if (theirs < mine) (tally.worse += 1), (tally.lost += mine - theirs);
        else (tally.better += 1), (tally.lost += mine - theirs);
      }
    }
    const result = transition(G.definition, G, player, command);
    if (!result.ok) throw new Error(`replay diverged: ${JSON.stringify(command)}`);
    G = result.state;
  }
  const turns = searched - ends;
  console.log(
    JSON.stringify({
      file: file.split("/").pop(),
      commands: save.history.length,
      by,
      searchedPositions: searched,
      endedThere: ends,
      legalCommandsEach: +(options / searched).toFixed(1),
      bestLineMoves: +(lineLength / Math.max(1, turns)).toFixed(2),
      scoreGainEach: +(gain / Math.max(1, turns)).toFixed(1),
      differs,
      turnEnds,
    }),
  );
}
