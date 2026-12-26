import { useState, type CSSProperties } from "react";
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
import { Plaque } from "../../chrome/controls";
import { SeatCoin } from "../../chrome/SeatCoin";
import { Ico, Tip, TipBody } from "../../frame/parts";
import { Tooltip } from "../../overlays/Tooltip";
import { ModalShell } from "./ModalShell";

const HEGEMON_VICTORY_ART = new URL(
  "../../../../assets/chrome/hegemon-victory.webp",
  import.meta.url,
).href;

/**
 * The end of the game: someone opened their turn holding enough titles (the race),
 * or the year deck ran out and the tally resolved (the age). Led by the Hegemon
 * coronation artwork and proclamation over a horizontal row of player cards; toggling
 * "More details" smoothly collapses the artwork while extending each player column
 * vertically into a full side-by-side post-game ledger.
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
  const [detailed, setDetailed] = useState(false);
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
      className={`ceremonyTablet ageEnd${detailed ? " is-detailed" : ""}`}
      labelledBy="game-over-title"
    >
      <div className="ageTopBand">
        <span className="ageTopKicker label">
          {raced ? "The race is won" : "The age has ended"} · Year {toRoman(G.year)}
        </span>
      </div>

      <div className="ageBody ch-scroll-fade">
        <div aria-hidden={detailed} className="ageHeroStage">
          <div className="ageHeroClip">
            <figure className="ageHero">
              <img
                alt="Classical Greek illustration of the Hegemon crowned with laurel beneath an Ionic temple overlooking the Aegean islands"
                className="ageHeroArt"
                height={1024}
                src={HEGEMON_VICTORY_ART}
                width={1536}
              />
            </figure>
          </div>
        </div>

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

        <div className="ageStandingsBar">
          <span className="label ageStandingsHeading">Final Standings</span>
          <Plaque
            aria-expanded={detailed}
            className="ageDetailToggle"
            onClick={() => setDetailed((open) => !open)}
          >
            <span>{detailed ? "Less details" : "More details"}</span>
            <span aria-hidden="true" className="ageToggleArrow">
              {detailed ? "▴" : "▾"}
            </span>
          </Plaque>
        </div>

        <ol
          aria-label="Final standings"
          className="ageStandings"
          style={{ "--age-seats": ranked.length } as CSSProperties}
        >
          {ranked.map((id, index) => {
            const held = standings.filter((standing) => standing.holder === id);
            const realm = realmCount(G, id);
            const summary = playerStandings(G, id);
            const citizens = victoryMetricValue(G, id, "citizens");
            const gold = victoryMetricValue(G, id, "gold");
            const happiness = victoryMetricValue(G, id, "happiness");
            const laws = victoryMetricValue(G, id, "voice");
            const luxuries = G.board.luxuries.filter((asset) => asset.owner === id).length;
            const ideas = G.players[id].nationalIdeas.length;
            const isViewer = id === viewerId;

            return (
              <li className={id === winner ? "ageSeat ageSeatCrowned" : "ageSeat"} key={id}>
                <div className="ageSeatSummary">
                  <div className="ageSeatTop">
                    <span className="ageRank num stat">#{index + 1}</span>
                    {isViewer ? <span className="ageYouTag">You</span> : null}
                  </div>
                  <div className="ageSeatIdentity">
                    <SeatCoin seat={id} size={32} />
                    <b className="title ageSeatName">{name(id)}</b>
                  </div>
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
                  <div className="ageTitles caption">
                    {held.length ? (
                      held.map(({ card }) => (
                        <span className="ageTitle" key={card.id}>
                          <Ico path={`victory/${card.id}`} size="ui" />
                          <span>{card.shortName ?? card.name}</span>
                        </span>
                      ))
                    ) : (
                      <span className="ageNoTitles">No titles</span>
                    )}
                  </div>
                </div>

                <div aria-hidden={!detailed} className="ageDetailStage">
                  <div className="ageDetailClip">
                    <dl aria-label={`${name(id)} breakdown`} className="ageDetailList">
                      <div className="ageDetailRow">
                        <dt>
                          <Ico path="settlements/city" size="ui" />
                          <span>Cities</span>
                        </dt>
                        <dd className="num">{summary.cities}</dd>
                      </div>
                      <div className="ageDetailRow">
                        <dt>
                          <Ico path="settlements/colony" size="ui" />
                          <span>Colonies</span>
                        </dt>
                        <dd className="num">{summary.colonies}</dd>
                      </div>
                      <div className="ageDetailRow">
                        <dt>
                          <Ico path="pops/crowd" size="ui" />
                          <span>Pops</span>
                        </dt>
                        <dd className="num">{summary.pops}</dd>
                      </div>
                      <div className="ageDetailRow">
                        <dt>
                          <Ico path="pops/citizens" size="ui" />
                          <span>Citizens</span>
                        </dt>
                        <dd className="num">{citizens}</dd>
                      </div>
                      <div className="ageDetailRow">
                        <dt>
                          <Ico path="resources/gold" size="ui" />
                          <span>Gold</span>
                        </dt>
                        <dd className="num">{gold}</dd>
                      </div>
                      <div className="ageDetailRow">
                        <dt>
                          <Ico path="resources/happiness" size="ui" />
                          <span>Happiness</span>
                        </dt>
                        <dd className="num">{formatSignedNumber(happiness)}</dd>
                      </div>
                      <div className="ageDetailRow">
                        <dt>
                          <Ico path="resources/luxury" size="ui" />
                          <span>Luxuries</span>
                        </dt>
                        <dd className="num">{luxuries}</dd>
                      </div>
                      <div className="ageDetailRow">
                        <dt>
                          <Ico path="assembly/law" size="ui" />
                          <span>Laws</span>
                        </dt>
                        <dd className="num">{laws}</dd>
                      </div>
                      <div className="ageDetailRow">
                        <dt>
                          <Ico path="assembly/national-idea" size="ui" />
                          <span>Ideas</span>
                        </dt>
                        <dd className="num">{ideas}</dd>
                      </div>
                    </dl>
                  </div>
                </div>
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
