import { useEffect, useRef, useState, type CSSProperties } from "react";
import { seatsOf } from "../../../game/seats";
import type { PlayerId } from "../../../game/types";
import { toRoman } from "../../../ui/formatters";
import { PLAYER_GLAZES } from "../../../ui/playerGlazes";
import { useGameUi } from "../../board/GameUiContext";
import { Panel } from "../../chrome/Panel";
import { UI_SCALE, useUiScale } from "../../chrome/canvas";
import { useConfirm } from "../../chrome/confirmContext";
import { Plaque } from "../../chrome/controls";
import { SeatCoin } from "../../chrome/SeatCoin";
import { useTextScale } from "../../chrome/textScale";
import type { TextScale } from "../../chrome/textScale";
import { ESCAPE } from "../../overlays/escapeStack";
import { Popover } from "../../overlays/Popover";
import { Tooltip } from "../../overlays/Tooltip";
import { Ico, Tip, TipBody } from "../parts";
import { MENU_WINDOWS, WINDOW_FACE } from "./windowState";
import type { MenuWindows } from "./windowState";

const TEXT_SIZES: Array<{ scale: TextScale; label: string }> = [
  { scale: "standard", label: "Standard" },
  { scale: "large", label: "Large" },
  { scale: "largest", label: "Largest" },
];

/**
 * The UI scale: a slider from 80 to 130 % that sizes the whole HUD and the map's labels
 * with it. It shows the number while it is dragged and takes effect on release, so the
 * slider does not move under the pointer.
 */
function UiScaleSlider() {
  const [percent, setPercent] = useUiScale();
  const [draft, setDraft] = useState(percent);
  const input = useRef<HTMLInputElement>(null);

  // The browser's own "change" fires on release (React's onChange is every step).
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const commit = () => setPercent(Number(el.value));
    el.addEventListener("change", commit);
    return () => el.removeEventListener("change", commit);
  }, [setPercent]);

  return (
    <section aria-label="UI scale" className="menu-sec">
      <h3 className="menu-sec-label menu-scale-head">
        UI scale <b className="menu-scale-n">{draft}%</b>
      </h3>
      <input
        aria-label="UI scale"
        aria-valuetext={`${draft} percent`}
        className="menu-scale"
        data-c="ui-scale"
        max={UI_SCALE.max}
        min={UI_SCALE.min}
        onChange={(event) => setDraft(Number(event.target.value))}
        ref={input}
        step={UI_SCALE.step}
        type="range"
        value={draft}
      />
    </section>
  );
}

/**
 * The menu at the bar's right end: a bronze plaque that drops a card with the
 * windows (Codex, Costs, Plates), the hotseat's View as, the UI scale, the Text size
 * and the match session controls (Restart Match, Return to Lobby).
 */
export function Menu({
  windows,
  onViewAs,
  matchSeed,
  onRestartMatch,
  onReturnToLobby,
}: {
  windows: MenuWindows;
  /** Take another seat's view: the hotseat's switch. */
  onViewAs: (seat: PlayerId) => void;
  /** The host's match seed (redacted to 0 on projected G). */
  matchSeed?: number;
  /** Restart this match from the beginning on the current seed. */
  onRestartMatch?: () => void;
  /** Leave this match and return cleanly to the lobby in-app. */
  onReturnToLobby?: () => void;
}) {
  const { G } = useGameUi();
  const ask = useConfirm();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  const handleRestartMatch = onRestartMatch
    ? () => {
        setOpen(false);
        const ended = G.phase === "gameOver";
        const seedPhrase = matchSeed !== undefined ? `seed ${matchSeed}` : "the same seed";
        ask({
          icon: "events/end-turn",
          question: "Restart this match from the beginning?",
          detail: ended
            ? `Starts a fresh match on ${seedPhrase} with the same table.`
            : `Progress in Year ${toRoman(G.year)} will be lost. The match will restart on ${seedPhrase} with the same table.`,
          verb: "Restart Match",
          onYes: onRestartMatch,
        });
      }
    : undefined;

  const handleReturnToLobby = onReturnToLobby
    ? () => {
        setOpen(false);
        if (G.phase === "gameOver") {
          onReturnToLobby();
          return;
        }
        ask({
          icon: "settlements/seal",
          question: "Return to the lobby?",
          detail: `Progress in Year ${toRoman(G.year)} will be lost. Your current table and rules will be kept in the lobby.`,
          verb: "Return to Lobby",
          onYes: onReturnToLobby,
        });
      }
    : undefined;

  return (
    <>
      <Tooltip
        content={
          <Tip title="Menu">
            <TipBody>
              Codex, Costs and Plates as windows you can move, View as, UI scale, Text size and
              match controls.
            </TipBody>
          </Tip>
        }
        triggerClassName="menu-tip"
      >
        <button
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label="Menu"
          className="menu-btn"
          data-c="menu-btn"
          onClick={() => setOpen((value) => !value)}
          ref={button}
          type="button"
        >
          <i aria-hidden="true" className="menu-bars" />
          <span className="menu-word">Menu</span>
        </button>
      </Tooltip>
      {open ? (
        <Popover
          anchor={button}
          ariaLabel="Menu"
          className="top-pop menu-pop"
          dismissOnOutside
          escapeRank={ESCAPE.menu}
          focusFirst
          onDismiss={() => setOpen(false)}
          slot
        >
          <MenuCard
            onRestartMatch={handleRestartMatch}
            onReturnToLobby={handleReturnToLobby}
            onViewAs={(seat) => {
              onViewAs(seat);
              setOpen(false);
            }}
            onWindow={(id) => {
              windows.show(id);
              setOpen(false);
            }}
            openWindows={windows.open}
          />
        </Popover>
      ) : null}
    </>
  );
}

function MenuCard({
  openWindows,
  onWindow,
  onViewAs,
  onRestartMatch,
  onReturnToLobby,
}: {
  openWindows: MenuWindows["open"];
  onWindow: MenuWindows["show"];
  onViewAs: (seat: PlayerId) => void;
  onRestartMatch?: () => void;
  onReturnToLobby?: () => void;
}) {
  const { G, viewerId, currentPlayerId } = useGameUi();
  const [scale, setScale] = useTextScale();
  const hasMatchControls = Boolean(onRestartMatch || onReturnToLobby);

  return (
    <Panel
      className={`menu-card${hasMatchControls ? " has-match" : ""}`}
      corners={["bl"]}
      style={{ "--menu-seat-rows": Math.ceil(seatsOf(G).length / 2) } as CSSProperties}
    >
      <div className="menu-body ch-scroll-fade">
        <ul className="menu-rows">
          {MENU_WINDOWS.map((id) => {
            const face = WINDOW_FACE[id];
            const isOpen = openWindows.includes(id);
            return (
              <li key={id}>
                <button
                  aria-label={`${face.title}: ${face.sub}${isOpen ? ", open" : ""}`}
                  className="menu-row"
                  data-c="menu-row"
                  data-window={id}
                  onClick={() => onWindow(id)}
                  type="button"
                >
                  <Ico path={face.icon} size="tile" symbol />
                  <span className="menu-row-words">
                    <b className="menu-row-name">{face.title}</b>
                    <span className="menu-row-sub">{face.sub}</span>
                  </span>
                  {isOpen ? <em className="menu-row-open">Open</em> : null}
                </button>
              </li>
            );
          })}
        </ul>
        <section aria-label="View as" className="menu-sec">
          <h3 className="menu-sec-label">View as</h3>
          {/* Two seats a row; at Large and Largest one, so every name shows whole. */}
          <div className={`menu-seats${scale === "standard" ? "" : " is-rows"}`}>
            {seatsOf(G).map((seat) => {
              const glaze = PLAYER_GLAZES[seat];
              const acting = seat === currentPlayerId;
              const viewing = seat === viewerId;
              const cards = G.devHands[seat].length;
              return (
                <button
                  aria-label={`${glaze.name}${acting ? ", acting" : ""}${cards ? `, ${cards} ${cards === 1 ? "card" : "cards"}` : ""}${viewing ? ", your seat" : ", view as this seat"}`}
                  aria-pressed={viewing}
                  className="menu-seat"
                  data-c="view-as"
                  key={seat}
                  onClick={() => onViewAs(seat)}
                  type="button"
                >
                  <SeatCoin seat={seat} size={28} />
                  <span className="menu-seat-name">{glaze.name}</span>
                  {acting ? (
                    <span aria-hidden="true" className="menu-seat-tag">
                      <Ico path="events/end-turn" size="chip" />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
        <UiScaleSlider />
        <section aria-label="Text size" className="menu-sec">
          <h3 className="menu-sec-label">Text size</h3>
          <div className="menu-sizes" role="group" aria-label="Text size">
            {TEXT_SIZES.map(({ scale: option, label }) => (
              <Plaque aria-pressed={scale === option} key={option} onClick={() => setScale(option)}>
                {label}
              </Plaque>
            ))}
          </div>
        </section>
        {hasMatchControls ? (
          <section aria-label="Match" className="menu-sec">
            <h3 className="menu-sec-label">Match</h3>
            <div className="menu-match">
              {onRestartMatch ? (
                <Plaque className="menu-match-btn" onClick={onRestartMatch}>
                  Restart Match
                </Plaque>
              ) : null}
              {onReturnToLobby ? (
                <Plaque className="menu-match-btn" onClick={onReturnToLobby}>
                  Return to Lobby
                </Plaque>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>
    </Panel>
  );
}
