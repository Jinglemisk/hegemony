import { Activity, memo, startTransition, useCallback, useEffect, useState } from "react";
import { MusicProvider } from "./audio/MusicProvider";
import { HegemonyBoard } from "./components/HegemonyBoard";
import { LobbyScreen } from "./components/lobby/LobbyScreen";
import { isQuickStart, useHegemonyGame } from "./client/controller";
import { createBrowserSeed } from "./client/seed";
import { TunePanel } from "./dev/TunePanel";
import type { OpeningCues } from "./components/frame/map3d/opening";
import { lobbyFromRecipe, nextRematchSeed, type LobbyState, type MatchRecipe } from "./lobby/lobby";
import { seatTheTable } from "./ui/playerGlazes";

/**
 * Where the opening shot is (map3d/opening.ts). `leaving`: the lobby's panels go and the
 * clouds close in. `covered`: nothing of the board shows, and the game is laid behind it.
 * `sighted`: the islands are back and the game's panels arrive. `landed`: the game.
 */
type Stage = "lobby" | "leaving" | "covered" | "sighted" | "landed";

/** Strip quick-start query params cleanly without reloading when leaving a URL-started
 *  match in-app (so a later refresh does not snap back to a dev scene or stale seed). */
function clearQuickStartUrl(): void {
  if (typeof window === "undefined" || !window.location.search || !isQuickStart()) return;
  try {
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
  } catch {
    // History updates may be restricted in sandboxed contexts; stay in-app regardless.
  }
}

/** The lobby first, then the game it sets. A dev or test link (`?seed=`, `?dev=`, …)
 *  skips the lobby and starts the game the URL asks for. */
export function App() {
  const [stage, setStage] = useState<Stage>(() => (isQuickStart() ? "landed" : "lobby"));
  const [recipe, setRecipe] = useState<MatchRecipe>();
  const [returnLobby, setReturnLobby] = useState<LobbyState>();
  const [matchKey, setMatchKey] = useState(0);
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
    setReturnLobby(undefined);
    seatTheTable(next.table);
    setMatchKey((key) => key + 1);
    // Drawn in slices while the clouds close, out of the page until they have.
    startTransition(() => setRecipe(next));
  }, []);
  const startImmediate = useCallback((next: MatchRecipe) => {
    clearQuickStartUrl();
    seatTheTable(next.table);
    setReturnLobby(undefined);
    setResting(false);
    setStage("landed");
    setRecipe(next);
    setMatchKey((key) => key + 1);
  }, []);
  const rematch = useCallback(
    (current: MatchRecipe) =>
      startImmediate({ ...current, seed: nextRematchSeed(current.seed, createBrowserSeed) }),
    [startImmediate],
  );
  const replaySeed = useCallback(
    (current: MatchRecipe) => startImmediate({ ...current }),
    [startImmediate],
  );
  const returnToLobby = useCallback((current: MatchRecipe) => {
    clearQuickStartUrl();
    setReturnLobby(lobbyFromRecipe(current));
    setRecipe(undefined);
    setResting(false);
    setStage("lobby");
  }, []);

  return (
    <MusicProvider>
      {!landed ? (
        <LobbyScreen
          cues={cues}
          initialLobby={returnLobby}
          leaving={stage !== "lobby"}
          onBegin={begin}
        />
      ) : null}
      {recipe || landed ? (
        <Activity mode={stage === "leaving" ? "hidden" : "visible"}>
          <div
            className="game"
            data-dealt={recipe ? "" : undefined}
            data-stage={stage}
            inert={!landed}
          >
            <Game
              key={matchKey}
              onRematch={rematch}
              onReplaySeed={replaySeed}
              onReturnToLobby={returnToLobby}
              opening={!landed}
              recipe={recipe}
            />
          </div>
        </Activity>
      ) : null}
      {resting ? <div className="resting" /> : null}
    </MusicProvider>
  );
}

const Game = memo(function Game({
  recipe,
  opening,
  onRematch,
  onReplaySeed,
  onReturnToLobby,
}: {
  recipe?: MatchRecipe;
  opening: boolean;
  onRematch: (current: MatchRecipe) => void;
  onReplaySeed: (current: MatchRecipe) => void;
  onReturnToLobby: (current: MatchRecipe) => void;
}) {
  const [botsPaused, setBotsPaused] = useState(false);
  const {
    game,
    playerID,
    setPlayerID,
    moves,
    events,
    resetGame,
    sessionRecipe,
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
  const handleRematch = useCallback(() => onRematch(sessionRecipe), [onRematch, sessionRecipe]);
  const handleReplaySeed = useCallback(
    () => onReplaySeed(sessionRecipe),
    [onReplaySeed, sessionRecipe],
  );
  const handleReturnToLobby = useCallback(
    () => onReturnToLobby(sessionRecipe),
    [onReturnToLobby, sessionRecipe],
  );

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
        matchSeed={sessionRecipe.seed}
        moves={moves}
        onBotsPaused={setBotsPaused}
        onPlayerIDChange={setPlayerID}
        onRematch={handleRematch}
        onReplaySeed={handleReplaySeed}
        onReturnToLobby={handleReturnToLobby}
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
