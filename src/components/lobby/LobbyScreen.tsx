import {
  Suspense,
  lazy,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { useOptionalMusic } from "../../audio/context";
import { createBrowserSeed } from "../../client/seed";
import { resolveTunedDefinition } from "../../dev/tuning";
import { GAME_MODES, type GameModeId } from "../../game/ruleset";
import { SEAT_IDS } from "../../game/data";
import { projectForPlayer } from "../../game/projection";
import { SEAT_COUNTS } from "../../game/seats";
import { createInitialStateFromDefinition, dealOpening } from "../../game/state";
import type { BoardLayout, HegemonyBoard, Resource } from "../../game/types";
import {
  BOT_LEVELS,
  CHOICES,
  COIN_IDS,
  COIN_NAMES,
  GLAZE_IDS,
  HOST,
  INCOME_CHOICES,
  INCOME_RESOURCES,
  NAME_MAX,
  blazons,
  defaultRules,
  defaultLobby,
  isDefaultRules,
  matchRecipe,
  reduceLobby,
  rulesetPatch,
  seatName,
  startBlocker,
  validSettings,
  type BotLevel,
  type CoinId,
  type GlazeId,
  type LobbyCommand,
  type LobbySeat,
  type LobbySettings,
  type LobbyState,
  type MatchRecipe,
  type IslandsPreset,
  type SpreadPreset,
} from "../../lobby/lobby";
import { COIN_LABELS, GLAZES } from "../../ui/playerGlazes";
import { useHudScale } from "../chrome/canvas";
import { Lacquer } from "../chrome/controls";
import { HudCanvas } from "../chrome/HudCanvas";
import { Panel, PanelHead } from "../chrome/Panel";
import { MusicToggle } from "../frame/music/MusicControl";
import { Ico, Tip, TipBody } from "../frame/parts";
import { Popover } from "../overlays/Popover";
import { Tooltip } from "../overlays/Tooltip";
import type { OpeningCues } from "../frame/map3d/opening";

/** The map loads on its own, so three.js stays out of the main bundle. */
const LobbyMap = lazy(() => import("./LobbyMap"));

const STORE = "hegemony-lobby-v1";
const ROMAN = ["I", "II", "III", "IV", "V"];
const BOT_LABEL: Record<BotLevel, string> = { easy: "Easy", medium: "Medium", master: "Hard" };
const BOARD_WORDS: Record<BoardLayout, { label: string; note: string }> = {
  archipelago: { label: "Archipelago", note: "Islands in groups. Each seed deals a new sea." },
  continental: { label: "Continental", note: "One landmass. Each seed deals a new shore." },
  scenario: { label: "Fixed", note: "The authored board, the same every game." },
};
const MODES = Object.keys(GAME_MODES) as GameModeId[];

type Act = (command: LobbyCommand) => void;
const setRules = (act: Act, settings: Partial<LobbySettings>) =>
  act({ type: "settings", settings });

/* ---- the host's last table, kept per browser ------------------------------- */

function seatsOk(seats: unknown): seats is LobbySeat[] {
  if (!Array.isArray(seats) || !(SEAT_COUNTS as readonly number[]).includes(seats.length))
    return false;
  const list = seats as LobbySeat[];
  const unique = (key: "coin" | "glaze") => new Set(list.map((s) => s[key])).size === list.length;
  return (
    list.every(
      (seat) =>
        typeof seat.name === "string" &&
        ["here", "bot", "open", "remote"].includes(seat.control) &&
        COIN_IDS.includes(seat.coin) &&
        GLAZE_IDS.includes(seat.glaze) &&
        BOT_LEVELS.includes(seat.bot),
    ) &&
    unique("coin") &&
    unique("glaze")
  );
}

/** The last table this browser set, with a fresh seed; online seats come back as bots,
 *  since no one holds them after a reload. A rule saved by an older lobby, or no longer
 *  offered, falls back to the default. */
function loadLobby(): LobbyState {
  const fresh = defaultLobby(createBrowserSeed());
  try {
    const saved = JSON.parse(window.localStorage.getItem(STORE) ?? "null") as Partial<LobbyState>;
    if (!saved || !seatsOk(saved.seats)) return fresh;
    const settings = {
      ...fresh.settings,
      ...saved.settings,
      seed: fresh.settings.seed,
      seats: saved.seats.length,
    };
    return {
      seats: saved.seats.map((seat) =>
        seat.control === "open" || seat.control === "remote"
          ? { ...seat, control: "bot", member: undefined, ready: false }
          : seat,
      ),
      settings: validSettings(settings) ? settings : fresh.settings,
    };
  } catch {
    return fresh;
  }
}

function shuffled(count: number): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = createBrowserSeed() % (i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/* ---- the screen -------------------------------------------------------------- */

/**
 * The lobby: the table on the left, the board the seed deals in the middle, the rules on
 * the right, and Begin where End turn will stand. Every change is a lobby command run
 * by the host (src/lobby/lobby.ts), the same transition the game server will run. No
 * choice resizes anything: panels, columns and the map's scale are fixed.
 */
export const LobbyScreen = memo(function LobbyScreen({
  onBegin,
  leaving,
  cues,
  initialLobby,
}: {
  onBegin: (recipe: MatchRecipe) => void;
  /** The game has begun: the panels go, and the map flies into it. */
  leaving: boolean;
  cues: OpeningCues;
  /** Preserved table and rules when returning from a match in-app. */
  initialLobby?: LobbyState;
}) {
  const k = useHudScale();
  const music = useOptionalMusic();
  const [lobby, setLobby] = useState<LobbyState>(() => initialLobby ?? loadLobby());
  const act: Act = (command) =>
    setLobby((previous) => {
      const result = reduceLobby(previous, HOST, command);
      return result.ok ? result.state : previous;
    });
  const musicEngine = music?.engine;
  useEffect(() => {
    if (!musicEngine || leaving) return;
    musicEngine.syncGameplay({
      mood: "lobby",
      ducked: false,
      duckReason: null,
      stingerKey: null,
      stingerTone: null,
    });
  }, [musicEngine, leaving]);
  useEffect(() => {
    try {
      window.localStorage.setItem(STORE, JSON.stringify(lobby));
    } catch {
      // Storage unavailable: the next visit starts from the default table.
    }
  }, [lobby]);

  const { settings } = lobby;
  const { board, seed } = settings;
  // The preview builds the game's own definition and deal, so it is the game's board.
  const definition = useMemo(
    () => resolveTunedDefinition(GAME_MODES[settings.mode].ruleset, rulesetPatch(settings)),
    [settings],
  );
  // As a player sees it: the map draws its trees from what the game's own map is given.
  const { dealt, fallback } = useMemo(() => {
    const opening = dealOpening(definition, seed, board);
    const G = createInitialStateFromDefinition(definition, seed, board, undefined, opening);
    return {
      dealt: projectForPlayer(definition, G, SEAT_IDS[0]).state,
      fallback: opening.fallback,
    };
  }, [definition, seed, board]);
  const blocker = startBlocker(lobby);

  return (
    <main
      className={`frame lobby${leaving ? " is-leaving" : ""}`}
      inert={leaving}
      style={{ "--k": k } as CSSProperties}
    >
      <HudCanvas>
        <TablePanel act={act} lobby={lobby} />
        <section aria-label="The board" className="lb-board">
          <div className="lb-music-slot">
            <MusicToggle slotPopover={false} />
          </div>
          <div className="lb-tabs" role="group" aria-label="Board">
            {(Object.keys(BOARD_WORDS) as BoardLayout[]).map((id) => (
              <button
                aria-pressed={board === id}
                className="lb-tab"
                key={id}
                onClick={() => setRules(act, { board: id })}
                type="button"
              >
                {BOARD_WORDS[id].label}
              </button>
            ))}
          </div>
          <p className="lb-board-note">{BOARD_WORDS[board].note}</p>
          <p className="lb-board-warn" aria-live="polite">
            {fallback
              ? "No island layout fits these limits, so the game lays its standby board."
              : ""}
          </p>
          <Suspense fallback={<div className="lb-map" />}>
            <LobbyMap
              G={dealt}
              cues={cues}
              label={`The ${board} board for seed ${seed}`}
              leaving={leaving}
            />
          </Suspense>
          <SeedLine act={act} board={dealt.board} seed={seed} />
        </section>
        <RulesPanel act={act} settings={settings} />
        {/* The arrows the game's panels print are in none of our faces. The browser takes
            20 ms to find one that has them, so it looks here, not as the game arrives. */}
        <span aria-hidden="true" className="visuallyHidden lb-arrows">
          <b>▸▲</b>
          <i>▸▲</i>
          <s>▸▲</s>
        </span>
        <div className="lb-begin">
          <p className="lb-why" aria-live="polite">
            {blocker ?? ""}
          </p>
          <Tooltip
            content={
              <Tip title="Begin the game">
                <TipBody>{blocker ?? "Seat the table and lay the board."}</TipBody>
              </Tip>
            }
            preferredPlacement="above"
          >
            <Lacquer
              className="lb-go"
              disabled={blocker !== null}
              onClick={() => onBegin(matchRecipe(lobby))}
            >
              Begin the game
            </Lacquer>
          </Tooltip>
        </div>
      </HudCanvas>
    </main>
  );
});

/* ---- the table --------------------------------------------------------------- */

function tableSummary(lobby: LobbyState): string {
  const count = (control: LobbySeat["control"]) =>
    lobby.seats.filter((seat) => seat.control === control).length;
  const here = count("here");
  const bots = count("bot");
  const online = count("remote") + count("open");
  return [
    here && `${here} at this screen`,
    bots && `${bots} ${bots === 1 ? "bot" : "bots"}`,
    online && `${online} online`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The table: its size, then a slot for each of the five seats a game may have. A seat
 *  out of play keeps its slot as a quiet line, so a count never moves the rows. */
function TablePanel({ lobby, act }: { lobby: LobbyState; act: (c: LobbyCommand) => void }) {
  const letters = blazons(lobby);
  return (
    <Panel className="lb-table" corners={["tl", "tr", "bl", "br"]} tone="glaze">
      <PanelHead sub={tableSummary(lobby)} title="The table" />
      <div className="lb-count">
        <Row label="Seats">
          <Choice
            label="Seats"
            onPick={(seats) => setRules(act, { seats })}
            options={words(SEAT_COUNTS)}
            value={lobby.settings.seats}
          />
        </Row>
      </div>
      <ol className="lb-seats">
        {SEAT_IDS.map((_, i) =>
          i < lobby.seats.length ? (
            <SeatRow act={act} blazon={letters[i]} index={i} key={i} lobby={lobby} />
          ) : (
            <li className="lb-seat" data-control="out" key={i}>
              <span aria-hidden="true" className="lb-seat-no">
                {ROMAN[i]}
              </span>
              <span className="lb-seat-out">Not in play</span>
            </li>
          ),
        )}
      </ol>
      <p className="lb-order">
        <span>Seat order is turn order.</span>
        <button
          className="lb-link"
          onClick={() => act({ type: "order", order: shuffled(lobby.seats.length) })}
          type="button"
        >
          Shuffle
        </button>
      </p>
    </Panel>
  );
}

function Coin({ coin, glaze, label }: { coin: CoinId; glaze: GlazeId; label?: string }) {
  return (
    <span
      aria-hidden={label ? undefined : true}
      aria-label={label}
      className="ch-coin lb-coin-face"
      data-coin={coin}
      data-glaze={glaze}
      role={label ? "img" : undefined}
    />
  );
}

function whoLabel(seat: LobbySeat): string {
  if (seat.control === "here") return "At this screen";
  if (seat.control === "bot") return `Bot · ${BOT_LABEL[seat.bot]}`;
  if (seat.control === "open") return "Open";
  return seat.ready ? "Online · ready" : "Online";
}

function SeatRow({
  lobby,
  index,
  blazon,
  act,
}: {
  lobby: LobbyState;
  index: number;
  blazon: string;
  act: (c: LobbyCommand) => void;
}) {
  const seat = lobby.seats[index];
  const name = seatName(lobby, index);
  const coinRef = useRef<HTMLButtonElement>(null);
  const whoRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<"look" | "who" | null>(null);
  const close = () => setOpen(null);

  return (
    <li className="lb-seat" data-control={seat.control}>
      <span aria-hidden="true" className="lb-seat-no">
        {ROMAN[index]}
      </span>
      <Tooltip
        content={
          <Tip title={`${COIN_LABELS[seat.coin]} in ${GLAZES[seat.glaze].glaze}`}>
            <TipBody>The coin and glaze that mark this seat on the board.</TipBody>
          </Tip>
        }
      >
        <button
          aria-expanded={open === "look"}
          aria-haspopup="dialog"
          aria-label={`${name}'s coin and glaze: ${COIN_LABELS[seat.coin]} in ${GLAZES[seat.glaze].glaze}`}
          className="lb-coin"
          onClick={() => setOpen(open === "look" ? null : "look")}
          ref={coinRef}
          type="button"
        >
          <Coin coin={seat.coin} glaze={seat.glaze} />
        </button>
      </Tooltip>
      <div className="lb-seat-words">
        <input
          aria-label={`Seat ${index + 1} name`}
          className="lb-name"
          maxLength={NAME_MAX}
          onChange={(event) => act({ type: "name", seat: index, name: event.target.value })}
          placeholder={COIN_NAMES[seat.coin]}
          spellCheck={false}
          value={seat.name}
        />
        <span className="lb-seat-sub">
          <span className="lb-blazon">{blazon}</span>
          {COIN_LABELS[seat.coin]} in {GLAZES[seat.glaze].glaze}
        </span>
      </div>
      <Tooltip
        content={
          <Tip title="Who plays">
            <TipBody>A person at this screen, or a bot. Online seats come with the server.</TipBody>
          </Tip>
        }
      >
        <button
          aria-expanded={open === "who"}
          aria-haspopup="dialog"
          aria-label={`Who plays ${name}: ${whoLabel(seat)}`}
          className="lb-who"
          onClick={() => setOpen(open === "who" ? null : "who")}
          ref={whoRef}
          type="button"
        >
          {whoLabel(seat)}
          <span aria-hidden="true" className="lb-caret" />
        </button>
      </Tooltip>
      {open === "look" ? (
        <LookPicker act={act} anchor={coinRef} index={index} lobby={lobby} onClose={close} />
      ) : null}
      {open === "who" ? (
        <WhoPicker act={act} anchor={whoRef} index={index} lobby={lobby} onClose={close} />
      ) : null}
    </li>
  );
}

type PickerProps = {
  lobby: LobbyState;
  index: number;
  act: (c: LobbyCommand) => void;
  anchor: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
};

/** Coin and glaze: each choice drawn as the coin it would strike. A pick another seat
 *  holds swaps with it, and says whose it was. */
function LookPicker({ lobby, index, act, anchor, onClose }: PickerProps) {
  const seat = lobby.seats[index];
  const holder = (key: "coin" | "glaze", value: string) => {
    const at = lobby.seats.findIndex((other, i) => i !== index && other[key] === value);
    return at < 0 ? null : seatName(lobby, at);
  };
  return (
    <Popover
      align="start"
      anchor={anchor}
      ariaLabel={`${seatName(lobby, index)}'s coin and glaze`}
      className="lb-pop"
      dismissOnOutside
      focusFirst
      onDismiss={onClose}
    >
      <div className="lb-pop-body">
        <h3 className="lb-pop-label">Coin</h3>
        <ul className="lb-look lb-look-coins">
          {COIN_IDS.map((coin) => (
            <li key={coin}>
              <button
                aria-pressed={seat.coin === coin}
                className="lb-look-pick"
                onClick={() => act({ type: "coin", seat: index, coin })}
                type="button"
              >
                <Coin coin={coin} glaze={seat.glaze} />
                <span className="lb-look-name">{COIN_LABELS[coin]}</span>
                <span className="lb-look-held">{holder("coin", coin) ?? ""}</span>
              </button>
            </li>
          ))}
        </ul>
        <h3 className="lb-pop-label">Glaze</h3>
        <ul className="lb-look">
          {GLAZE_IDS.map((glaze) => (
            <li key={glaze}>
              <button
                aria-pressed={seat.glaze === glaze}
                className="lb-look-pick"
                onClick={() => act({ type: "glaze", seat: index, glaze })}
                type="button"
              >
                <Coin coin={seat.coin} glaze={glaze} />
                <span className="lb-look-name">{GLAZES[glaze].glaze}</span>
                <span className="lb-look-held">{holder("glaze", glaze) ?? ""}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Popover>
  );
}

function WhoPicker({ lobby, index, act, anchor, onClose }: PickerProps) {
  const seat = lobby.seats[index];
  const choose = (command: LobbyCommand[]) => {
    command.forEach(act);
    onClose();
  };
  return (
    <Popover
      align="end"
      anchor={anchor}
      ariaLabel={`Who plays ${seatName(lobby, index)}`}
      className="lb-pop"
      dismissOnOutside
      focusFirst
      onDismiss={onClose}
    >
      <ul className="lb-pop-body lb-who-list">
        <li>
          <button
            aria-pressed={seat.control === "here"}
            className="lb-who-pick"
            onClick={() => choose([{ type: "control", seat: index, control: "here" }])}
            type="button"
          >
            <b>At this screen</b>
            <span>Plays in turn; the screen passes between people.</span>
          </button>
        </li>
        {BOT_LEVELS.map((level) => (
          <li key={level}>
            <button
              aria-pressed={seat.control === "bot" && seat.bot === level}
              className="lb-who-pick"
              onClick={() =>
                choose([
                  { type: "control", seat: index, control: "bot" },
                  { type: "bot", seat: index, level },
                ])
              }
              type="button"
            >
              <b>Bot · {BOT_LABEL[level]}</b>
            </button>
          </li>
        ))}
        <li>
          <button aria-disabled="true" className="lb-who-pick" type="button">
            <b>Online</b>
            <span>Comes with the game server.</span>
          </button>
        </li>
      </ul>
    </Popover>
  );
}

/* ---- the board's line ------------------------------------------------------------ */

function SeedLine({ seed, board, act }: { seed: number; board: HegemonyBoard; act: Act }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft) setRules(act, { seed: Number(draft) >>> 0 });
    setDraft(null);
  };
  const tiles = board.tiles.filter((tile) => tile.terrain !== "oracle").length;
  return (
    <div className="lb-seed">
      <label className="lb-seed-field">
        <span className="lb-seed-label">Seed</span>
        <input
          className="lb-seed-input"
          inputMode="numeric"
          maxLength={10}
          onBlur={commit}
          onChange={(event) => setDraft(event.target.value.replace(/\D/g, ""))}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          value={draft ?? String(seed)}
        />
      </label>
      <Tooltip
        content={
          <Tip title="Deal again">
            <TipBody>A new seed: a new board and new decks.</TipBody>
          </Tip>
        }
      >
        <button
          className="lb-link"
          onClick={() => setRules(act, { seed: createBrowserSeed() })}
          type="button"
        >
          Deal again
        </button>
      </Tooltip>
      <span className="lb-seed-stats">
        {tiles} tiles · {board.luxuries.length} luxury goods
      </span>
    </div>
  );
}

/* ---- the rules --------------------------------------------------------------- */

const words = <T extends number | null>(values: readonly T[]) =>
  values.map((value) => ({ value, label: value === null ? "Open" : String(value) }));
const RESOURCE_LABEL: Record<Resource, string> = {
  wood: "Wood",
  stone: "Stone",
  gold: "Gold",
  food: "Food",
  influence: "Influence",
};

type Fold = "board" | "goods" | "income";

const ISLAND_WORDS: { value: IslandsPreset; label: string }[] = [
  { value: "few", label: "Large" },
  { value: "mixed", label: "Mixed" },
  { value: "many", label: "Small" },
];
const SPREAD_WORDS: { value: SpreadPreset; label: string }[] = [
  { value: "close", label: "Close" },
  { value: "moderate", label: "Moderate" },
  { value: "wide", label: "Wide" },
];
const wordOf = <T,>(words: { value: T; label: string }[], value: T) =>
  words.find((word) => word.value === value)!.label;

function boardSummary(settings: LobbySettings): string {
  if (settings.board === "archipelago") {
    const islands = wordOf(ISLAND_WORDS, settings.islands);
    return `${islands} islands, ${wordOf(SPREAD_WORDS, settings.spread).toLowerCase()} spread`;
  }
  if (settings.board === "continental")
    return `${settings.coloniesPerTile} per tile · leapfrog ${settings.leapfrog ? "on" : "off"}`;
  return "nothing to set";
}

function incomeSummary(income: Record<Resource, number>): string {
  const paid = INCOME_RESOURCES.filter((resource) => income[resource] > 0);
  return paid.length
    ? paid.map((resource) => `+${income[resource]} ${resource}`).join(", ")
    : "none";
}

/**
 * The rules: Start, Length and To win set large; then three folds, one open at a time,
 * for the board's own rules, the luxury goods and the base income. The folds keep one
 * height whichever is open, so nothing outside them moves. Every row puts its name
 * first and its choices on one column.
 */
function RulesPanel({ settings, act }: { settings: LobbySettings; act: Act }) {
  const defaults = isDefaultRules(settings);
  const [fold, setFold] = useState<Fold>("board");
  const set = (patch: Partial<LobbySettings>) => setRules(act, patch);
  const board = BOARD_WORDS[settings.board].label;
  return (
    <Panel className="lb-rules" corners={["tl", "tr", "bl", "br"]}>
      <PanelHead sub={defaults ? "Default" : "Changed from default"} title="The rules" />
      <div className="lb-rules-body">
        <section aria-label="Start" className="lb-major">
          <h3 className="lb-major-label">Start</h3>
          <Choice
            label="Start"
            onPick={(mode) => set({ mode })}
            options={MODES.map((id) => ({ value: id, label: GAME_MODES[id].label }))}
            value={settings.mode}
          />
          <p className="lb-note">{GAME_MODES[settings.mode].description}</p>
        </section>
        <section aria-label="Length" className="lb-major">
          <h3 className="lb-major-label">Length</h3>
          <Row label="Years">
            <Choice
              label="Years"
              onPick={(years) => set({ years })}
              options={words(CHOICES.years)}
              value={settings.years}
            />
          </Row>
          <Row label="Minutes a turn">
            <Choice
              label="Minutes a turn"
              onPick={(turnTimer) => set({ turnTimer })}
              options={CHOICES.turnTimer.map((value) => ({
                value,
                label: value === 0 ? "Off" : String(value),
              }))}
              value={settings.turnTimer}
            />
          </Row>
        </section>
        <section aria-label="To win" className="lb-major">
          <h3 className="lb-major-label">To win</h3>
          <Row label="Victory cards">
            <Choice
              label="Victory cards"
              onPick={(cardsToWin) => set({ cardsToWin })}
              options={words(CHOICES.cardsToWin)}
              value={settings.cardsToWin}
            />
          </Row>
          <p className="lb-note lb-note-win">
            {settings.years === null
              ? "Hold them as your own turn starts. With no last year, only the race ends the game."
              : `Hold them as your own turn starts. After Year ${settings.years}, the most cards held wins; ties go to the realm count.`}
          </p>
        </section>
        <div className="lb-folds">
          <FoldRow
            id="board"
            onOpen={setFold}
            open={fold}
            summary={boardSummary(settings)}
            title={board}
          >
            {settings.board === "archipelago" ? (
              <>
                <Row label="Islands">
                  <Choice
                    label="Islands"
                    onPick={(islands) => set({ islands })}
                    options={ISLAND_WORDS}
                    value={settings.islands}
                  />
                </Row>
                <Row label="Spread">
                  <Choice
                    label="Spread"
                    onPick={(spread) => set({ spread })}
                    options={SPREAD_WORDS}
                    value={settings.spread}
                  />
                </Row>
              </>
            ) : settings.board === "continental" ? (
              <>
                <Row label="Colonies a tile">
                  <Choice
                    label="Colonies one tile holds"
                    onPick={(coloniesPerTile) => set({ coloniesPerTile })}
                    options={words(CHOICES.coloniesPerTile)}
                    value={settings.coloniesPerTile}
                  />
                </Row>
                <Row label="Leapfrog">
                  <Choice
                    label="Coastal leapfrog: found on any coast"
                    onPick={(leapfrog) => set({ leapfrog })}
                    options={[
                      { value: true, label: "On" },
                      { value: false, label: "Off" },
                    ]}
                    value={settings.leapfrog}
                  />
                </Row>
              </>
            ) : (
              <p className="lb-fold-note">The authored board has no rules of its own.</p>
            )}
          </FoldRow>
          <FoldRow
            id="goods"
            onOpen={setFold}
            open={fold}
            summary={`${settings.goods}, ${settings.randomGoods ? "at random" : "evenly"}`}
            title="Luxury goods"
          >
            <Row label="Goods">
              <Choice
                label="Luxury goods"
                onPick={(goods) => set({ goods })}
                options={words(CHOICES.goods)}
                value={settings.goods}
              />
            </Row>
            <Row label="Placed">
              <Choice
                label="Goods placed"
                onPick={(randomGoods) => set({ randomGoods })}
                options={[
                  { value: false, label: "Evenly" },
                  { value: true, label: "At random" },
                ]}
                value={settings.randomGoods}
              />
            </Row>
          </FoldRow>
          <FoldRow
            id="income"
            onOpen={setFold}
            open={fold}
            summary={incomeSummary(settings.baseIncome)}
            title="Base income"
          >
            {INCOME_RESOURCES.map((resource) => (
              <Row icon={`resources/${resource}`} key={resource} label={RESOURCE_LABEL[resource]}>
                <Choice
                  label={`${RESOURCE_LABEL[resource]} each settlement makes`}
                  onPick={(amount) =>
                    set({ baseIncome: { ...settings.baseIncome, [resource]: amount } })
                  }
                  options={words(INCOME_CHOICES)}
                  value={settings.baseIncome[resource]}
                />
              </Row>
            ))}
          </FoldRow>
        </div>
      </div>
      <footer className="lb-rules-foot">
        <Tooltip
          content={
            <Tip title="Back to default">
              <TipBody>
                {defaults ? "These are the default rules." : "Every rule as designed."}
              </TipBody>
            </Tip>
          }
        >
          <button
            aria-disabled={defaults || undefined}
            className="lb-link"
            onClick={() => {
              if (!defaults) set(defaultRules(settings.seats));
            }}
            type="button"
          >
            Back to default
          </button>
        </Tooltip>
      </footer>
    </Panel>
  );
}

/** A fold: its head names it and sums up what it holds; open, its rows show under it. */
function FoldRow({
  id,
  title,
  summary,
  open,
  onOpen,
  children,
}: {
  id: Fold;
  title: string;
  summary: string;
  open: Fold;
  onOpen: (fold: Fold) => void;
  children: ReactNode;
}) {
  const expanded = open === id;
  return (
    <section className="lb-fold" data-open={expanded || undefined}>
      <button
        aria-controls={`lb-fold-${id}`}
        aria-expanded={expanded}
        className="lb-fold-head"
        onClick={() => onOpen(id)}
        type="button"
      >
        <span aria-hidden="true" className="lb-fold-caret" />
        <span className="lb-fold-title">{title}</span>
        <span className="lb-fold-sum">{summary}</span>
      </button>
      <div className="lb-fold-body" hidden={!expanded} id={`lb-fold-${id}`}>
        {children}
      </div>
    </section>
  );
}

/** A rule's row: its name (and icon) in the first column, its choice in the second. */
function Row({ label, icon, children }: { label: string; icon?: string; children: ReactNode }) {
  return (
    <div className="lb-row">
      <span className="lb-row-label">
        {icon ? <Ico path={icon} size="chip" /> : null}
        {label}
      </span>
      {children}
    </div>
  );
}

/** A rule's choices as words in a line, the chosen one underlined. Choosing never
 *  changes a word's width. */
function Choice<T extends string | number | boolean | null>({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onPick: (value: T) => void;
}) {
  return (
    <div aria-label={label} className="lb-choice" role="group">
      {options.map((option) => (
        <button
          aria-pressed={option.value === value}
          className="lb-word"
          key={String(option.value)}
          onClick={() => onPick(option.value)}
          type="button"
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
