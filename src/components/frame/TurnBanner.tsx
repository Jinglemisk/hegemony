import type { CSSProperties } from "react";
import type { BotTurnState } from "../../client/controller";
import type { HegemonyState, PlayerId } from "../../game/types";
import { latestSetupPlacement, setupPromptSentence, setupWaitingSentence } from "../../ui/botDeeds";
import { PLAYER_GLAZES } from "../../ui/playerGlazes";
import { Prose } from "../AnnotatedText";
import { SeatCoin } from "../chrome/SeatCoin";
import { Ico } from "./parts";

/**
 * Overhauled settlement placement banner during setup (`setupCapital`, `setupCity`,
 * `setupColony`). Adapts dynamically across human prompts, invalid-tile refusals, and
 * rival/player placements with painted icons ("John placed a [icon] Metropolis on the
 * tile 5 [icon] Wood").
 */
export function SetupBanner({
  G,
  phase,
  currentPlayerId,
  humans,
  setupWhy,
}: {
  G: HegemonyState;
  phase: "setupCapital" | "setupCity" | "setupColony";
  currentPlayerId: PlayerId;
  humans: readonly PlayerId[];
  setupWhy: string | null;
}) {
  const latest = latestSetupPlacement(G);
  const currentName = G.players[currentPlayerId].name;
  const isHumanTurn = humans.includes(currentPlayerId);
  const multiHuman = humans.length > 1;

  // While a bot is placing (or right after a seat placed and a bot is next), feature
  // the seat who just placed so the player clearly sees who took which tile.
  const featuredSeat: PlayerId = !isHumanTurn && latest ? latest.seat : currentPlayerId;
  const glaze = PLAYER_GLAZES[featuredSeat];

  const kicker = setupWhy
    ? "Not there"
    : !isHumanTurn
      ? latest
        ? `Opening setup · ${currentName} next`
        : `Opening setup · ${currentName}`
      : latest
        ? null
        : multiHuman
          ? `Opening setup · ${currentName}`
          : "Opening setup";

  const mainText = setupWhy
    ? setupWhy
    : !isHumanTurn
      ? latest
        ? latest.sentence
        : setupWaitingSentence(phase, currentName)
      : setupPromptSentence(phase, currentName, multiHuman);

  return (
    <div
      aria-live="polite"
      className={`map-caption turn-banner is-setup${setupWhy ? " is-warn" : ""}${!isHumanTurn ? " is-bot" : ""}`}
      data-c="setup-banner"
      role="status"
      style={{ "--owner": glaze.color } as CSSProperties}
    >
      <SeatCoin aria-hidden="true" className="turn-banner-coin" seat={featuredSeat} />
      <div className="turn-banner-words">
        {setupWhy || !isHumanTurn || !latest ? (
          <span className="turn-banner-kicker">{kicker}</span>
        ) : (
          <span className="turn-banner-last">
            <Prose links={false}>{latest.sentence}</Prose>
          </span>
        )}
        <span className="turn-banner-body">
          <Prose links={false}>{mainText}</Prose>
        </span>
      </div>
    </div>
  );
}

/**
 * Non-intrusive live AI-turn banner during gameplay: names the currently acting rival
 * and narrates their latest deed in real time with painted icons.
 */
export function BotTurnBanner({
  G,
  botTurn,
  waitingOfferFrom,
}: {
  G: HegemonyState;
  botTurn: BotTurnState;
  /** When a bot's turn pauses on a trade offer awaiting the human's answer, name the bot. */
  waitingOfferFrom?: PlayerId | null;
}) {
  const pausedForOffer = !botTurn.active && Boolean(waitingOfferFrom);
  const actor = pausedForOffer ? waitingOfferFrom! : botTurn.actor;
  if ((!botTurn.active && !pausedForOffer) || !actor) return null;

  const actorName = G.players[actor].name;
  const glaze = PLAYER_GLAZES[actor];
  const deed = pausedForOffer ? null : botTurn.deed;
  const answeringTrade = G.offers.some(
    (offer) => offer.to.includes(actor) && !offer.answers[actor],
  );
  const kicker = pausedForOffer
    ? `${actorName}’s turn · Waiting on you`
    : deed
      ? deed.kicker
      : answeringTrade
        ? `${actorName} · Answering trade`
        : G.assembly
          ? `${actorName} · Assembly`
          : `${actorName}’s turn`;
  const sentence = pausedForOffer
    ? `${actorName} offered a trade — open the alarm disc to answer`
    : deed
      ? deed.sentence
      : answeringTrade
        ? "Weighing the trade offer…"
        : G.assembly
          ? "Considering the Assembly…"
          : "Weighing next move…";
  const icon = pausedForOffer ? undefined : deed?.icon;

  return (
    <div
      aria-live="polite"
      className={`turn-banner bot-banner${deed?.major ? " is-major" : ""}${botTurn.boosted ? " is-boosted" : ""}`}
      data-c="bot-banner"
      role="status"
      style={{ "--owner": glaze.color } as CSSProperties}
    >
      <SeatCoin aria-hidden="true" className="turn-banner-coin" seat={actor} />
      <div className="turn-banner-words">
        <span className="turn-banner-kicker">
          {!pausedForOffer ? <i aria-hidden="true" className="turn-banner-dot" /> : null}
          <span>{kicker}</span>
        </span>
        <span className="turn-banner-body">
          <Prose links={false}>{sentence}</Prose>
        </span>
      </div>
      {icon ? <Ico className="turn-banner-icon" path={icon} size="ui" /> : null}
    </div>
  );
}
