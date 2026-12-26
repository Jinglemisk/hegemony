import { seatsOf } from "../../../game/seats";
import { playerStandings } from "../../../game/score";
import {
  ageEndRanking,
  realmCount,
  victoryCardsHeld,
  victoryMetricValue,
  victoryStandings,
} from "../../../game/victory";
import type { HegemonyState, PlayerId } from "../../../game/types";
import { formatSignedNumber, numberWord, toRoman } from "../../../ui/formatters";
import { TIEBREAK_RASTERS } from "../../../ui/iconRegistry";
import { Prose } from "../../AnnotatedText";
import { Ico, Tip, TipBody } from "../../frame/parts";
import { Tooltip } from "../../overlays/Tooltip";
import { ModalShell } from "./ModalShell";
import { SeatCoin } from "../../chrome/SeatCoin";

const HEGEMON_VICTORY_ART = new URL(
  "../../../../assets/chrome/hegemon-victory.webp",
  import.meta.url,
).href;

/**
 * The end of the game: someone opened their turn holding enough titles (the race),
 * or the year deck ran out and the tally resolved (the age). A classical victory tablet
 * led by the Hegemon coronation artwork, the winner's proclamation underneath, and a
 * vertical stack of every realm's points, held titles, and final standings.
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
          victoryCardsHeld(G, b) - victoryCardsHeld(G, a) ||
          realmCount(G, b) - realmCount(G, a),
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
      <div className="ageTopBand">
        <span className="ageTopKicker label">
          {raced ? "The race is won" : "The age has ended"} · Year {toRoman(G.year)}
        </span>
      </div>

      <div className="ageBody ch-scroll-fade">
        <figure className="ageHero">
          <img
            alt="Classical Greek illustration of the Hegemon crowned with laurel beneath an Ionic temple overlooking the Aegean islands"
            className="ageHeroArt"
            height={1024}
            src={HEGEMON_VICTORY_ART}
            width={1536}
          />
        </figure>

        <header className="ageProclamation">
          <h2 className="display display-xl ageHeadline" id="game-over-title">
            <SeatCoin seat={winner} size={32} />
            <span>{name(winner)} rules the Hegemony</span>
          </h2>
          <p className="tabletVoice body-em">
            <Prose links={false}>
              {raced
                ? `${you ? "You opened your" : `${name(winner)} opened their`} turn holding ${toWin} titles.`
                : "The last year has passed. Most titles wins."}
            </Prose>
          </p>
        </header>

        <ol aria-label="Final standings" className="ageStandings">
          {ranked.map((id, index) => {
            const held = standings.filter((standing) => standing.holder === id);
            const realm = realmCount(G, id);
            const summary = playerStandings(G, id);
            const gold = victoryMetricValue(G, id, "gold");
            const happiness = victoryMetricValue(G, id, "happiness");
            const laws = victoryMetricValue(G, id, "voice");
            const isViewer = id === viewerId;

            return (
              <li className={id === winner ? "ageSeat ageSeatCrowned" : "ageSeat"} key={id}>
                <div className="ageSeatHead">
                  <span className="ageRank num stat">{index + 1}</span>
                  <SeatCoin seat={id} size={32} />
                  <span className="ageSeatName">
                    <b className="title">{name(id)}</b>
                    {isViewer ? <span className="ageYouTag">You</span> : null}
                  </span>
                  <div className="ageScores">
                    <span className="ageTitleTotal">
                      <Ico path="victory/laurel" size="ui" />
                      <b className="ageCards num stat-lg">{held.length}</b>
                      <span className="ageScoreUnit caption">
                        {held.length === 1 ? "title" : "titles"}
                      </span>
                    </span>
                    <Tooltip
                      content={
                        <Tip title="Realm points">
                          <TipBody>
                            Tiebreak total: cities, colonies, buildings and owned luxury goods.
                          </TipBody>
                        </Tip>
                      }
                    >
                      <span className="ageRealmPts num" tabIndex={0}>
                        {realm} pts
                      </span>
                    </Tooltip>
                  </div>
                </div>

                <div className="ageTitles caption">
                  {held.length ? (
                    held.map(({ card }) => (
                      <span className="ageTitle" key={card.id}>
                        <Ico path={`victory/${card.id}`} size="ui" />
                        {card.shortName ?? card.name}
                      </span>
                    ))
                  ) : (
                    <span className="ageNoTitles">
                      <Prose links={false}>No titles held</Prose>
                    </span>
                  )}
                </div>

                <dl aria-label={`${name(id)} totals`} className="ageMetrics">
                  <div className="ageMetric">
                    <dt className="visuallyHidden">Cities</dt>
                    <dd className="num">
                      <Ico path="settlements/city" size="ui" />
                      <span>
                        {summary.cities} {summary.cities === 1 ? "city" : "cities"}
                      </span>
                    </dd>
                  </div>
                  <div className="ageMetric">
                    <dt className="visuallyHidden">Colonies</dt>
                    <dd className="num">
                      <Ico path="settlements/colony" size="ui" />
                      <span>
                        {summary.colonies} {summary.colonies === 1 ? "colony" : "colonies"}
                      </span>
                    </dd>
                  </div>
                  <div className="ageMetric">
                    <dt className="visuallyHidden">Population</dt>
                    <dd className="num">
                      <Ico path="pops/crowd" size="ui" />
                      <span>{summary.pops} pops</span>
                    </dd>
                  </div>
                  <div className="ageMetric">
                    <dt className="visuallyHidden">Gold</dt>
                    <dd className="num">
                      <Ico path="resources/gold" size="ui" />
                      <span>{gold} gold</span>
                    </dd>
                  </div>
                  <div className="ageMetric">
                    <dt className="visuallyHidden">Happiness</dt>
                    <dd className="num">
                      <Ico path="resources/happiness" size="ui" />
                      <span>{formatSignedNumber(happiness)}</span>
                    </dd>
                  </div>
                  {laws > 0 ? (
                    <div className="ageMetric">
                      <dt className="visuallyHidden">Standing Laws</dt>
                      <dd className="num">
                        <Ico path="assembly/law" size="ui" />
                        <span>
                          {laws} {laws === 1 ? "law" : "laws"}
                        </span>
                      </dd>
                    </div>
                  ) : null}
                </dl>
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
      </div>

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
