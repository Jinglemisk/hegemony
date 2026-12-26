import { Activity, memo, startTransition, useCallback, useEffect, useState } from "react";
import { MusicProvider } from "./audio/MusicProvider";
import { HegemonyBoard } from "./components/HegemonyBoard";
import { LobbyScreen } from "./components/lobby/LobbyScreen";
import { isQuickStart, useHegemonyGame } from "./client/controller";
import { TunePanel } from "./dev/TunePanel";
import type { OpeningCues } from "./components/frame/map3d/opening";
import type { MatchRecipe } from "./lobby/lobby";
import { seatTheTable } from "./ui/playerGlazes";

/**
 * Where the opening shot is (map3d/opening.ts). `leaving`: the lobby's panels go and the
 * clouds close in. `covered`: nothing of the board shows, and the game is laid behind it.
 * `sighted`: the islands are back and the game's panels arrive. `landed`: the game.
 */
type Stage = "lobby" | "leaving" | "covered" | "sighted" | "landed";

/** The lobby first, then the game it sets. A dev or test link (`?seed=`, `?dev=`, …)
 *  skips the lobby and starts the game the URL asks for. */
export function App() {
  const [stage, setStage] = useState<Stage>(() => (isQuickStart() ? "landed" : "lobby"));
  const [recipe, setRecipe] = useState<MatchRecipe>();
  // Both screens hold still through the shot: only the stage they stand on changes.
  const [cues] = useState<OpeningCues>(() => ({
    onCovered: () => setStage("covered"),
    onSighted: () => setStage("sighted"),
    onLanded: () => setStage("landed"),
  }));
  // The game arrives under a pointer still resting where Begin was: until it moves, it
  // points at nothing, so no tooltip opens by itself over the first moment.
  const [resting, setResting] = useState(false);
  const landed = stage === "landed";
  useEffect(() => {
    if (!resting || !landed) return;
    const wake = () => setResting(false);
    if (!window.matchMedia("(hover: hover)").matches) return wake();
    window.addEventListener("pointermove", wake);
    return () => window.removeEventListener("pointermove", wake);
  }, [resting, landed]);
  const begin = useCallback((next: MatchRecipe) => {
    setStage("leaving");
    setResting(true);
    seatTheTable(next.table);
    // Drawn in slices while the clouds close, out of the page until they have.
    startTransition(() => setRecipe(next));
  }, []);

  return (
    <MusicProvider>
      {!landed ? <LobbyScreen cues={cues} leaving={stage !== "lobby"} onBegin={begin} /> : null}
      {recipe || landed ? (
        <Activity mode={stage === "leaving" ? "hidden" : "visible"}>
          <div
            className="game"
            data-dealt={recipe ? "" : undefined}
            data-stage={stage}
            inert={!landed}
          >
            <Game opening={!landed} recipe={recipe} />
          </div>
        </Activity>
      ) : null}
      {resting ? <div className="resting" /> : null}
    </MusicProvider>
  );
}

const Game = memo(function Game({ recipe, opening }: { recipe?: MatchRecipe; opening: boolean }) {
  const [botsPaused, setBotsPaused] = useState(false);
  const {
    game,
    playerID,
    setPlayerID,
    moves,
    events,
    resetGame,
    devShell,
    isActive,
    hotseat,
    humans,
    botTurn,
    turnTimer,
  } = useHegemonyGame(recipe, opening, botsPaused);

  // A remount key for the board. `resetGame` re-rolls the SAME seed with new params for a
  // clean A/B (controller.ts), but `HegemonyBoard` lazily seeds UI state at mount only
  // (`seen.gameOver`). Without a key change the board does not remount, so that
  // stale state leaks into the next game: the fresh game-over stays dismissed. Bumping the key
  // on every reset forces a remount and a clean re-seed. (post-sprint-debt §4.)
  const [resetKey, setResetKey] = useState(0);
  const handleReset = useCallback(() => {
    setBotsPaused(false);
    resetGame();
    setResetKey((key) => key + 1);
  }, [resetGame]);

  return (
    <>
      <HegemonyBoard
        key={resetKey}
        botTurn={botTurn}
        G={game.G}
        ctx={game.ctx}
        dev={devShell}
        events={events}
        hotseat={hotseat}
        humans={humans}
        isActive={isActive}
        moves={moves}
        onBotsPaused={setBotsPaused}
        onPlayerIDChange={setPlayerID}
        opening={opening}
        playerID={playerID}
        turnTimer={turnTimer}
      />
      {import.meta.env.DEV && !opening && game.G.phase !== "setupIdeas" && (
        <TunePanel game={game.G} resetGame={handleReset} />
      )}
    </>
  );
});
