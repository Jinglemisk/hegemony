import { seatsOf } from "../../../game/seats";
import { ageEndRanking, victoryCardsHeld, victoryStandings } from "../../../game/victory";
import type { HegemonyState, PlayerId } from "../../../game/types";
import { numberWord } from "../../../ui/formatters";
import { TIEBREAK_RASTERS } from "../../../ui/iconRegistry";
import { Prose } from "../../AnnotatedText";
import { Ico, Tip, TipBody } from "../../frame/parts";
import { Tooltip } from "../../overlays/Tooltip";
import { ModalShell } from "./ModalShell";
import { SeatCoin } from "../../chrome/SeatCoin";

/**
 * The end of the game: someone opened their turn holding enough titles (the race),
 * or the year deck ran out and the tally resolved (the age). A tablet in the `rite`
 * weather, worded for the winner when the viewer won and by name otherwise. Every
 * seat shows its titles; after the age, one line names the tiebreak that decided
 * it. Blocking with no Escape: the player leaves through "Inspect the board" (with a
 * persistent action bar to return), starts a rematch or replay, or returns to the lobby.
 */
export function GameOverModal({
  G,
  viewerId,
  matchSeed,
  onInspectBoard,
  onRematch,
  onReplaySeed,
  onReturnToLobby,
}: {
  G: HegemonyState;
  viewerId: PlayerId;
  matchSeed?: number;
  onInspectBoard: () => void;
  onRematch?: () => void;
  onReplaySeed?: () => void;
  onReturnToLobby?: () => void;
}) {
  const winner = G.winner;

  if (!winner) {
    return null;
  }

  const standings = victoryStandings(G);
  const raced = G.gameOverReason === "victoryRace";
  const tally = raced ? null : ageEndRanking(G);
  // The race's winner leads even on a count others share; the age follows its tally.
  const ranked = tally
    ? tally.rows.map((row) => row.seat)
    : [...seatsOf(G)].sort(
        (a, b) =>
          Number(b === winner) - Number(a === winner) ||
          victoryCardsHeld(G, b) - victoryCardsHeld(G, a),
      );
  const you = winner === viewerId;
  const name = (seat: PlayerId) => G.players[seat].name;
  const toWin = numberWord(G.ruleset.victory.cardsToWin);

  return (
    <ModalShell
      backdropClassName="tabletScrim"
      ceremony="rite"
      className="ceremonyTablet ageEnd"
      labelledBy="game-over-title"
    >
      <header className="tabletHead">
        <span className="tabletKicker label">
          {raced ? "The race is won" : "The age has ended"}
        </span>
        <h2 className="display display-xl" id="game-over-title">
          {you ? "You rule" : `${name(winner)} rules`} the Hegemony
        </h2>
        <p className="tabletVoice body-em">
          <Prose links={false}>
            {raced
              ? `${you ? "You opened your" : `${name(winner)} opened their`} turn holding ${toWin} titles.`
              : "The last year has passed. Most titles wins."}
          </Prose>
        </p>
      </header>

      <ol className="ageStandings">
        {ranked.map((id, index) => {
          const held = standings.filter((standing) => standing.holder === id);
          return (
            <li className={id === winner ? "ageSeat ageSeatCrowned" : "ageSeat"} key={id}>
              <span className="ageRank num stat">{index + 1}</span>
              <SeatCoin seat={id} size={32} />
              <span className="ageWho">
                <b className="title">
                  {name(id)}
                  {id === viewerId ? <span className="visuallyHidden">, you</span> : null}
                </b>
                <span className="ageTitles caption">
                  {held.length ? (
                    held.map(({ card }) => (
                      <span className="ageTitle" key={card.id}>
                        <Ico path={`victory/${card.id}`} size="ui" />
                        {card.shortName ?? card.name}
                      </span>
                    ))
                  ) : (
                    <Prose links={false}>no titles held</Prose>
                  )}
                </span>
              </span>
              <span className="ageCards num stat-lg">{held.length}</span>
            </li>
          );
        })}
      </ol>

      {tally && tally.decidedBy !== "titles" ? (
        <p className="ageTiebreak body">
          <Ico path={TIEBREAK_RASTERS[tally.decidedBy]} size="ui" />
          {tiebreakLine(tally, viewerId, name)}
        </p>
      ) : null}

      <footer className="tabletFoot ageActs">
        {onRematch ? (
          <Tooltip
            content={
              <Tip title="Rematch">
                <TipBody>Start a fresh match with the same table and rules on a new seed.</TipBody>
              </Tip>
            }
          >
            <button
              className="ceremonyCommit verb verb-lg agePrimary"
              onClick={onRematch}
              type="button"
            >
              Rematch (Same Table, New Seed)
            </button>
          </Tooltip>
        ) : null}
        <div className="ageSecondary">
          <Tooltip
            content={
              <Tip title="Inspect the board">
                <TipBody>
                  Lay this tablet aside and explore the finished map. You can reopen it at any time.
                </TipBody>
              </Tip>
            }
          >
            <button className="ghostVerb verb" onClick={onInspectBoard} type="button">
              Inspect the board
            </button>
          </Tooltip>
          {onReplaySeed ? (
            <Tooltip
              content={
                <Tip title="Replay Seed">
                  <TipBody>
                    Restart from the beginning on{" "}
                    {matchSeed !== undefined ? `seed ${matchSeed}` : "the same seed"} with the same
                    table and rules.
                  </TipBody>
                </Tip>
              }
            >
              <button className="ghostVerb verb" onClick={onReplaySeed} type="button">
                Replay Seed
              </button>
            </Tooltip>
          ) : null}
          {onReturnToLobby ? (
            <Tooltip
              content={
                <Tip title="Return to Lobby">
                  <TipBody>Return to the lobby with your current table and rules kept.</TipBody>
                </Tip>
              }
            >
              <button className="ghostVerb verb" onClick={onReturnToLobby} type="button">
                Return to Lobby
              </button>
            </Tooltip>
          ) : null}
        </div>
      </footer>
    </ModalShell>
  );
}

/** "Tied on two titles. You win on the realm count: 14 to Damon's 11." */
function tiebreakLine(
  tally: ReturnType<typeof ageEndRanking>,
  viewerId: PlayerId,
  name: (seat: PlayerId) => string,
): string {
  const [first, second] = tally.rows;
  const winner = first.seat === viewerId ? "You win" : `${name(first.seat)} wins`;
  const rival = second.seat === viewerId ? "your" : `${name(second.seat)}’s`;
  const tied = first.titles
    ? `Tied on ${numberWord(first.titles)} ${first.titles === 1 ? "title" : "titles"}`
    : "Tied with no titles";
  switch (tally.decidedBy) {
    case "realm":
      return `${tied}. ${winner} on the realm count: ${first.realm} to ${rival} ${second.realm}.`;
    case "pops":
      return `${tied}, and on the realm count. ${winner} on pops: ${first.pops} to ${rival} ${second.pops}.`;
    default:
      return `${tied}, and on the realm count and pops. ${winner} on seat order.`;
  }
}
