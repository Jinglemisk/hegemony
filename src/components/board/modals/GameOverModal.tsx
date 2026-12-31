import { useState, type CSSProperties } from "react";
import { seatsOf } from "../../../game/seats";
import { playerStandings } from "../../../game/score";
import {
  ageEndRanking,
  realmCount,
  titlesHeld,
  victoryCardsHeld,
  victoryMetricValue,
  victoryStandings,
} from "../../../game/victory";
import type { HeldTitle } from "../../../game/victory";
import type { HegemonyState, PlayerId } from "../../../game/types";
import { formatSignedNumber, numberWord, toRoman } from "../../../ui/formatters";
import { titleValue } from "../../../ui/frameFormat";
import { TIEBREAK_RASTERS } from "../../../ui/iconRegistry";
import { glazeOf } from "../../../ui/playerGlazes";
import { Prose } from "../../AnnotatedText";
import { Plaque } from "../../chrome/controls";
import { SeatCoin } from "../../chrome/SeatCoin";
import { Ico, Tip, TipBody } from "../../frame/parts";
import { Tooltip } from "../../overlays/Tooltip";
import { endingFor } from "./ending";
import { ModalShell } from "./ModalShell";

const ART = {
  triumph: {
    src: new URL("../../../../assets/chrome/hegemon-victory.webp", import.meta.url).href,
    alt: "Classical Greek illustration of the Hegemon crowned with laurel beneath an Ionic temple overlooking the Aegean islands",
  },
  defeat: {
    src: new URL("../../../../assets/chrome/hegemon-defeat.webp", import.meta.url).href,
    alt: "Classical Greek illustration of a statesman seated on a step with his head bowed, a laurel wreath laid beside him",
  },
};

/**
 * The end of the game: someone opened their turn holding enough titles (the race),
 * or the year deck ran out and the tally resolved (the age). Its treatment follows whose
 * ending it is (`endingFor`): a triumph in gold with the winner's coin and glaze, or a
 * defeat in bronze that says who won. The painting and proclamation lead, then what won
 * it, over a horizontal row of player cards; toggling "More details" collapses the
 * painting and the winning feat while extending each player column vertically into a full
 * side-by-side post-game ledger.
 */
export function GameOverModal({
  G,
  humans,
  matchSeed,
  onInspectBoard,
  onRematch,
  onReplaySeed,
  onReturnToLobby,
}: {
  G: HegemonyState;
  humans: readonly PlayerId[];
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
  const { mood, you } = endingFor(winner, humans);
  const lost = mood === "defeat";
  const art = ART[mood];
  const name = (seat: PlayerId) => G.players[seat].name;
  const rules = `${winner === you ? "You rule" : `${name(winner)} rules`} the Hegemony`;
  const toWin = numberWord(G.ruleset.victory.cardsToWin);

  return (
    <ModalShell
      backdropClassName="tabletScrim"
      ceremony="rite"
      className={`ceremonyTablet ageEnd is-${mood}${detailed ? " is-detailed" : ""}`}
      labelledBy="game-over-title"
    >
      <div className="ageTopBand" style={{ "--owner": glazeOf(winner) } as CSSProperties}>
        <span className="ageTopKicker label">
          {raced ? `The race is ${lost ? "lost" : "won"}` : "The age has ended"} · Year{" "}
          {toRoman(G.year)}
        </span>
      </div>

      <div className="ageBody ch-scroll-fade">
        <div aria-hidden={detailed} className="ageHeroStage">
          <div className="ageHeroClip">
            <figure className="ageHero">
              <img alt={art.alt} className="ageHeroArt" height={1024} src={art.src} width={1536} />
            </figure>
          </div>
        </div>

        <header className="ageProclamation">
          <h2 className="display display-xl ageHeadline" id="game-over-title">
            {lost ? null : (
              <span className="ageCrest">
                <SeatCoin seat={winner} size={36} />
              </span>
            )}
            <span>{lost ? `You have ${you ? "" : "all "}lost` : rules}</span>
          </h2>
          {lost ? (
            <p className="title ageVictor">
              <SeatCoin seat={winner} size={32} />
              {rules}
            </p>
          ) : null}
          <p className="tabletVoice body-em">
            <Prose links={false}>
              {raced
                ? `${winner === you ? "You opened your" : `${name(winner)} opened their`} turn holding ${toWin} titles.`
                : "The last year has passed. Most titles wins."}
            </Prose>
          </p>
        </header>

        <div aria-hidden={detailed} className="ageHeroStage">
          <div className="ageHeroClip">
            {tally ? (
              <DecidingMargin name={name} tally={tally} you={you} />
            ) : (
              <WinningTitles
                name={(seat) => (seat === you ? "you" : name(seat))}
                titles={titlesHeld(G, winner)}
              />
            )}
          </div>
        </div>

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

            return (
              <li className={id === winner ? "ageSeat ageSeatCrowned" : "ageSeat"} key={id}>
                <div className="ageSeatSummary">
                  <div className="ageSeatTop">
                    <span className="ageRank num stat">#{index + 1}</span>
                    {id === you ? <span className="ageYouTag">You</span> : null}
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

/** What won the race: each title the winner holds, its number and the nearest rival's. */
function WinningTitles({
  titles,
  name,
}: {
  titles: HeldTitle[];
  name: (seat: PlayerId) => string;
}) {
  return (
    <ul aria-label="The winning titles" className="ageFeats">
      {titles.map(({ card, value, runnerUp }) => (
        <li className="ageFeat" key={card.id}>
          <span className="ageFeatDisc">
            <Ico path={`victory/${card.id}`} size="tile" />
          </span>
          <span className="ageFeatWords">
            <b className="title">{card.shortName ?? card.name}</b>
            <span className="ageFeatValue">{titleValue(card.metric, value)}</span>
            {runnerUp ? (
              <span className="caption">
                next best {name(runnerUp.seat)} {runnerUp.value}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}

const DECIDED_ON = {
  titles: "Titles",
  realm: "Realm count",
  pops: "Pops",
  seat: "Seat order",
} as const;

/** What won the age: the number that set the first two seats apart, side against side. */
function DecidingMargin({
  tally,
  you,
  name,
}: {
  tally: ReturnType<typeof ageEndRanking>;
  you: PlayerId | null;
  name: (seat: PlayerId) => string;
}) {
  const { decidedBy } = tally;
  const [first, second] = tally.rows;
  return (
    <div className="ageMargin">
      <div aria-hidden="true" className="ageDuel">
        <SeatCoin seat={first.seat} size={40} />
        {decidedBy === "seat" ? null : <b className="ageDuelNum">{first[decidedBy]}</b>}
        <span className="ageDuelOn label">
          <Ico
            path={decidedBy === "titles" ? "victory/laurel" : TIEBREAK_RASTERS[decidedBy]}
            size="ui"
          />
          {DECIDED_ON[decidedBy]}
        </span>
        {decidedBy === "seat" ? null : <b className="ageDuelNum is-second">{second[decidedBy]}</b>}
        <SeatCoin seat={second.seat} size={40} />
      </div>
      <p className="body">{decidingLine(tally, you, name)}</p>
    </div>
  );
}

/** "Tied on two titles. You win on the realm count: 14 to Damon's 11." */
function decidingLine(
  tally: ReturnType<typeof ageEndRanking>,
  you: PlayerId | null,
  name: (seat: PlayerId) => string,
): string {
  const [first, second] = tally.rows;
  const winner = first.seat === you ? "You win" : `${name(first.seat)} wins`;
  const rival = second.seat === you ? "your" : `${name(second.seat)}’s`;
  const count = (n: number) => `${numberWord(n)} ${n === 1 ? "title" : "titles"}`;
  const tied = first.titles ? `Tied on ${count(first.titles)}` : "Tied with no titles";
  switch (tally.decidedBy) {
    case "titles":
      return `${winner} with ${count(first.titles)} to ${rival} ${second.titles ? numberWord(second.titles) : "none"}.`;
    case "realm":
      return `${tied}. ${winner} on the realm count: ${first.realm} to ${rival} ${second.realm}.`;
    case "pops":
      return `${tied}, and on the realm count. ${winner} on pops: ${first.pops} to ${rival} ${second.pops}.`;
    default:
      return `${tied}, and on the realm count and pops. ${winner} on seat order.`;
  }
}
