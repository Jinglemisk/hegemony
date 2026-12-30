import type { HegemonyState, PlayerId } from "../../game/types";
import { toRoman } from "../../ui/formatters";
import { endingFor } from "../board/modals/ending";
import { Panel } from "../chrome/Panel";
import { Lacquer, Plaque } from "../chrome/controls";
import { SeatCoin } from "../chrome/SeatCoin";
import { Tooltip } from "../overlays/Tooltip";
import { Tip, TipBody } from "./parts";

/**
 * Persistent post-game action bar shown after dismissing the results tablet with
 * "Inspect the board", so the player is never stranded on a finished board and can
 * always reopen the match summary, start an instant rematch, or return to the lobby.
 */
export function PostGameBar({
  G,
  humans,
  onViewResults,
  onRematch,
  onReturnToLobby,
}: {
  G: HegemonyState;
  humans: readonly PlayerId[];
  onViewResults: () => void;
  onRematch?: () => void;
  onReturnToLobby?: () => void;
}) {
  const winner = G.winner;
  if (!winner) return null;

  const winnerName = G.players[winner].name;
  const you = endingFor(winner, humans).you === winner;

  return (
    <aside
      aria-label="Match ended"
      className="postgame-bar ch-settle"
      data-c="postgame-bar"
      data-exclude
    >
      <Panel className="postgame-panel" corners={["tl", "tr", "bl", "br"]} tone="glaze">
        <div className="postgame-lead">
          <SeatCoin seat={winner} size={32} />
          <div className="postgame-words">
            <span className="postgame-kicker">Match Ended · Year {toRoman(G.year)}</span>
            <b className="postgame-winner">
              {you ? "You rule the Hegemony" : `${winnerName} rules the Hegemony`}
            </b>
          </div>
        </div>
        <div className="postgame-acts">
          <Lacquer onClick={onViewResults}>View Results</Lacquer>
          {onRematch ? (
            <Tooltip
              content={
                <Tip title="Rematch">
                  <TipBody>Start a fresh match with the same table on a new seed.</TipBody>
                </Tip>
              }
            >
              <Plaque onClick={onRematch}>Rematch</Plaque>
            </Tooltip>
          ) : null}
          {onReturnToLobby ? (
            <Tooltip
              content={
                <Tip title="Return to Lobby">
                  <TipBody>Leave this finished board and keep your table in the lobby.</TipBody>
                </Tip>
              }
            >
              <Plaque onClick={onReturnToLobby}>Return to Lobby</Plaque>
            </Tooltip>
          ) : null}
        </div>
      </Panel>
    </aside>
  );
}
