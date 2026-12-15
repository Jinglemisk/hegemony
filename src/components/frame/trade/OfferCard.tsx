import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { seatsOf } from "../../../game/seats";
import { totalPops } from "../../../game/core/pops";
import {
  counterOf,
  emptyBundle,
  getTradeAnswerStatus,
  getTradeOfferStatus,
  getTradeSettleStatus,
  tradePopSources,
  tradePopTargets,
} from "../../../game/trade";
import type {
  HegemonyState,
  LeaseLength,
  PlayerId,
  TradeBundle,
  TradeOffer,
  TradePlaces,
  TradeTerms,
} from "../../../game/types";
import { previewTrade } from "../../../ui/confirmPreview";
import { seatName } from "../../../ui/formatters";
import { PLAYER_GLAZES } from "../../../ui/playerGlazes";
import { ActionButton } from "../../ActionButton";
import { useGameUi } from "../../board/GameUiContext";
import { Knob } from "../../chrome/controls";
import { SeatCoin } from "../../chrome/SeatCoin";
import { Prose } from "../../AnnotatedText";
import { Delta, Ico } from "../parts";
import {
  MARK_GLYPH,
  ROW_LABEL,
  TRADE_ROWS,
  answerMark,
  bundleWords,
  heldOf,
  isGood,
  itemCount,
  itemIcon,
  itemKey,
  itemName,
  itemsOf,
  offerTitle,
  pickable,
  rowOf,
  withCount,
} from "./tradeView";
import type { Sides, TradeItem, TradeRow } from "./tradeView";
import { useTradePick } from "./tradePick";

/**
 * The compact offer card. One card
 * composes an offer and answers it; nothing takes over the screen. Its two columns are
 * what the acting seat wants and what it gives; a counter edits them
 * in place, each changed line showing what it was. Every "can I?" is the engine's
 * status for the command the button sends.
 */

/** A count the receiving side may ask for: the engine checks what is real. */
const ASK_CAP = 99;

const both = (sides: Sides) => [...itemsOf(sides.gives), ...itemsOf(sides.gets)];
const lends = (sides: Sides) => both(sides).some((item) => item.kind === "lent");

/** The terms a card sends: its two sides, and the lent goods' length when any are lent. */
function termsOf(sides: Sides, lease: LeaseLength): TradeTerms {
  return { give: sides.gives, get: sides.gets, ...(lends(sides) ? { lease } : {}) };
}

const LEASE_WORDS: Record<LeaseLength, string> = {
  turn: "One turn",
  standing: "Until ended",
};
const sameSides = (a: Sides, b: Sides) =>
  both(a).length === both(b).length &&
  (["gives", "gets"] as const).every((side) =>
    itemsOf(a[side]).every((item) => itemCount(a[side], item) === itemCount(b[side], item)),
  );

/** One side's lines; editable with − n + steppers and a + picker for what is missing. */
function Column({
  G,
  label,
  bundle,
  rows,
  was,
  edit,
}: {
  G: HegemonyState;
  label: string;
  bundle: TradeBundle;
  /** The rows either side fills, so both columns line up. */
  rows: readonly TradeRow[];
  was?: TradeBundle;
  edit?: {
    cap: (item: TradeItem) => number;
    picks: TradeItem[];
    held?: (item: TradeItem) => number;
    onChange: (bundle: TradeBundle) => void;
  };
}) {
  const [picking, setPicking] = useState(false);
  const add = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLSpanElement>(null);
  // The picker hangs below its "+", placed against the card rather than the rows,
  // so the card's scrolling body never clips it and it opens over the card's frame.
  useLayoutEffect(() => {
    const button = add.current;
    const box = picker.current;
    const card = button?.closest<HTMLElement>(".trade-card");
    if (!picking || !button || !box || !card) return;
    const outer = card.getBoundingClientRect();
    const k = outer.width / card.offsetWidth || 1;
    const at = button.getBoundingClientRect();
    const half = box.offsetWidth / 2;
    const centre = (at.left + at.width / 2 - outer.left) / k;
    box.style.top = `${(at.bottom - outer.top) / k + 6}px`;
    box.style.left = `${Math.min(Math.max(centre, half), card.offsetWidth - half)}px`;
  }, [picking]);
  // A counter keeps the lines it started with, at zero too, so each shows what it was.
  const items = [
    ...itemsOf(bundle),
    ...(was ? itemsOf(was).filter((item) => itemCount(bundle, item) === 0) : []),
  ];

  const labelled = rows.some((row) => row !== "now");
  const chip = (item: TradeItem) => {
    const n = itemCount(bundle, item);
    const before = was ? itemCount(was, item) : n;
    const name = itemName(G, item, n);
    const cap = edit?.cap(item) ?? 0;
    return (
      <span
        className={`trade-chip${n === 0 ? " is-zero" : ""}${before !== n ? " is-changed" : ""}`}
        key={itemKey(item)}
      >
        <Ico path={itemIcon(item)} size="ui" />
        {edit && !isGood(item) ? (
          <Knob
            className="trade-step"
            label={`One less ${itemName(G, item, 1)}`}
            onClick={() => edit.onChange(withCount(bundle, item, n - 1))}
            title={`One less ${itemName(G, item, 1)}`}
          >
            −
          </Knob>
        ) : null}
        <b className="stat-lg num trade-n">{isGood(item) ? name : n}</b>
        <span className="visuallyHidden">
          {isGood(item) ? "" : ` ${name}`}
          {item.kind === "yearly" ? " every year" : item.kind === "lent" ? " on loan" : ""}
        </span>
        {edit ? (
          isGood(item) ? (
            <Knob
              className="trade-step"
              label={`Take ${name} off`}
              onClick={() => edit.onChange(withCount(bundle, item, 0))}
              title={`Take ${name} off`}
            >
              ×
            </Knob>
          ) : (
            <Knob
              className="trade-step"
              disabled={n >= cap}
              label={`One more ${itemName(G, item, 1)}`}
              onClick={() => edit.onChange(withCount(bundle, item, n + 1))}
              title={
                n >= cap
                  ? `No more ${itemName(G, item, 2)} to trade`
                  : `One more ${itemName(G, item, 1)}`
              }
            >
              +
            </Knob>
          )
        ) : null}
        {before !== n ? (
          <span className="caption trade-was">
            was <s>{before}</s>
          </span>
        ) : null}
      </span>
    );
  };

  return (
    <div className="trade-col">
      <div className="trade-colhead">
        <span className="caps trade-label">{label}</span>
        {edit && edit.picks.length > 0 ? (
          <button
            aria-expanded={picking}
            aria-label={`Add to ${label}`}
            ref={add}
            className={`name trade-add${picking ? " is-open" : ""}`}
            onClick={() => setPicking((open) => !open)}
            type="button"
          >
            +
          </button>
        ) : null}
        {edit && picking ? (
          <span className="trade-picker" ref={picker}>
            {TRADE_ROWS.map((row) => {
              const picks = edit.picks.filter((item) => rowOf(item) === row);
              if (picks.length === 0) return null;
              return (
                <span className="trade-pickrow" key={row}>
                  <span className="caption trade-pickcap">{ROW_LABEL[row]}</span>
                  {picks.map((item) => {
                    const held = edit.held?.(item);
                    const off = held === 0;
                    const words = `${itemName(G, item, 1)}${row === "now" ? "" : `, ${ROW_LABEL[row].toLowerCase()}`}`;
                    // A pop leaves from one place, so its count is the most one place holds.
                    const holds =
                      held === undefined
                        ? ""
                        : item.kind === "pop"
                          ? `, up to ${held} from one place`
                          : `, you hold ${held}`;
                    return (
                      <button
                        aria-disabled={off ? true : undefined}
                        aria-label={`${words}${holds}`}
                        className="trade-pick"
                        key={itemKey(item)}
                        onClick={() => {
                          if (off) return;
                          setPicking(false);
                          edit.onChange(withCount(bundle, item, 1));
                        }}
                        title={`${words}${holds}`}
                        type="button"
                      >
                        <Ico path={itemIcon(item)} size="ui" />
                        {held === undefined ? null : (
                          <span className="caption trade-held">{held}</span>
                        )}
                      </button>
                    );
                  })}
                </span>
              );
            })}
          </span>
        ) : null}
      </div>
      {rows.map((row) => {
        const here = items.filter((item) => rowOf(item) === row);
        return (
          <div className="trade-line" key={row}>
            {labelled ? <span className="caption trade-line-label">{ROW_LABEL[row]}</span> : null}
            <div className="trade-chips">
              {here.length ? here.map(chip) : <span className="caption trade-none">—</span>}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** The two columns, from the acting seat's view: what it wants on the left, what it
 *  gives on the right, with the arrows between. The seat composing or countering speaks
 *  as "I"; an open offer's terms are read in the offering seat's name. */
function Exchange({
  G,
  actor,
  named = false,
  others,
  sides,
  was,
  onChange,
  lease = "standing",
  onLease,
}: {
  G: HegemonyState;
  actor: PlayerId;
  /** Label the columns with the seat's name rather than "I". */
  named?: boolean;
  /** The seats across the table, whose goods may be asked for. */
  others: readonly PlayerId[];
  sides: Sides;
  was?: Sides;
  onChange?: (sides: Sides) => void;
  /** How long lent goods stay; a choice while composing or countering. */
  lease?: LeaseLength;
  onLease?: (lease: LeaseLength) => void;
}) {
  const name = G.players[actor].name;
  const present = new Set([...both(sides), ...(was ? both(was) : [])].map(rowOf));
  const rows = TRADE_ROWS.filter((row) => row === "now" || present.has(row));
  const edit = (side: keyof Sides) =>
    onChange && {
      cap: (item: TradeItem) => (side === "gives" ? heldOf(G, actor, item) : ASK_CAP),
      picks: pickable(G, actor, sides, side, others),
      held: side === "gives" ? (item: TradeItem) => heldOf(G, actor, item) : undefined,
      onChange: (bundle: TradeBundle) => onChange({ ...sides, [side]: bundle }),
    };
  return (
    <>
      <div className="trade-xchg">
        <Column
          G={G}
          bundle={sides.gets}
          edit={edit("gets")}
          label={named ? `${name} wants` : "I want"}
          rows={rows}
          was={was?.gets}
        />
        <span aria-hidden="true" className="trade-flow">
          <span className="trade-arrow is-out" />
          <span className="trade-arrow is-in" />
        </span>
        <Column
          G={G}
          bundle={sides.gives}
          edit={edit("gives")}
          label={named ? `${name} gives` : "I give"}
          rows={rows}
          was={was?.gives}
        />
      </div>
      {lends(sides) ? <Lease lease={lease} onLease={onLease} /> : null}
    </>
  );
}

/** How long the lent goods stay: through the borrower's next turn, or until a seat ends
 *  the deal. A choice while the card is being written; words once it is sent. */
function Lease({ lease, onLease }: { lease: LeaseLength; onLease?: (lease: LeaseLength) => void }) {
  return (
    <div className="trade-lease">
      <span className="caps">Lent for</span>
      {onLease ? (
        <span className="trade-lease-pick" role="group" aria-label="Lent for">
          {(["turn", "standing"] as const).map((length) => (
            <button
              aria-pressed={lease === length}
              className={`btn kicker${lease === length ? " is-on" : ""}`}
              key={length}
              onClick={() => onLease(length)}
              type="button"
            >
              {LEASE_WORDS[length]}
            </button>
          ))}
        </span>
      ) : (
        <span className="body body-sm">{LEASE_WORDS[lease]}</span>
      )}
      <span className="caption trade-caption">
        {lease === "turn"
          ? "Back after the borrower's next turn."
          : "Back when a seat ends the deal, at the year's end."}
      </span>
    </div>
  );
}

/** What a seat would hold after the trade (the shared confirm preview): every store,
 *  class of pops and hand of cards the terms change and its level, each new value
 *  toned by whether it helps, then the Riot or Revolt line it crosses. `lead` names
 *  whose they are ("Nikos would hold"). */
function After({
  G,
  seat,
  sides,
  lead,
}: {
  G: HegemonyState;
  seat: PlayerId;
  sides: Sides;
  lead?: string;
}) {
  const { changes, warn } = previewTrade(G, seat, sides.gives, sides.gets);
  if (changes.length === 0) return null;
  return (
    <span aria-label={lead ?? "Stocks after the trade"} className="trade-after">
      {lead ? <span className="caption trade-lead">{lead}</span> : null}
      {changes.map((change) => (
        <span className="body body-sm trade-delta" key={change.label}>
          {change.icon ? <Ico path={change.icon} size="chip" /> : null}
          <span className="visuallyHidden">{change.label}</span>
          <Delta format={change.format} from={change.from} to={change.to} />
        </span>
      ))}
      {warn ? <span className="caption trade-warn">{warn}.</span> : null}
    </span>
  );
}

/** The settlements a seat would name for its traded pops: the first that serves each
 *  end, or the ones already named while they still serve, and the first cards in its
 *  hand. The buttons ask the engine with these; the map pick and the card pick name the
 *  real ones as the command goes. */
function firstPlaces(
  G: HegemonyState,
  seat: PlayerId,
  sides: Sides,
  named: TradePlaces = {},
): TradePlaces {
  const froms = totalPops(sides.gives.pops) > 0 ? tradePopSources(G, seat, sides.gives.pops) : [];
  const tos = totalPops(sides.gets.pops) > 0 ? tradePopTargets(G, seat, sides.gets.pops) : [];
  const from = named.from && froms.includes(named.from) ? named.from : froms[0];
  const to = named.to && tos.includes(named.to) ? named.to : tos[0];
  const cards = G.devHands[seat].slice(0, sides.gives.cards).map((held) => held.id);
  return {
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(sides.gives.cards > 0 ? { cards } : {}),
  };
}

function CardHead({
  seat,
  kicker,
  title,
  caption,
  onClose,
  children,
}: {
  seat: PlayerId;
  kicker?: string;
  title: string;
  caption?: string;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <header className="trade-head">
      <SeatCoin className="trade-coin" seat={seat} size={32} />
      <span className="trade-words">
        {kicker ? <span className="kicker">{kicker}</span> : null}
        <span className="name trade-title">{title}</span>
        {caption ? <span className="caption trade-caption">{caption}</span> : null}
        {children}
      </span>
      <button aria-label="Close" className="name trade-x" onClick={onClose} type="button">
        ×
      </button>
    </header>
  );
}

/** Compose an offer for `seat`: the seats it goes to, none meaning the table, and the
 *  two sides. Pops it trades are placed on the map as it offers. */
export function ComposeCard({
  seat,
  partner,
  onClose,
}: {
  seat: PlayerId;
  /** A rival to offer to alone (the picked place's owner, or the rival picked when the
   *  dock's Trade opens it); the table without one. */
  partner?: PlayerId | null;
  onClose: () => void;
}) {
  const { G, moves } = useGameUi();
  const pick = useTradePick();
  const rivals = seatsOf(G).filter((id) => id !== seat);
  const [to, setTo] = useState<PlayerId[]>(() => (partner && partner !== seat ? [partner] : []));
  const [sides, setSides] = useState<Sides>({ gives: emptyBundle(), gets: emptyBundle() });
  const [lease, setLease] = useState<LeaseLength>("standing");
  const terms = termsOf(sides, lease);
  const status = getTradeOfferStatus(G, seat, to, terms, firstPlaces(G, seat, sides));
  const names = to.map((id) => G.players[id].name);
  // Three names of a five-seat table do not fit the line: name the one left out.
  const left = rivals.filter((id) => !to.includes(id));
  const listed =
    names.length > 2 && left.length === 1
      ? null
      : names.length > 1
        ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
        : names[0];
  const toggle = (id: PlayerId) => {
    const next = to.includes(id) ? to.filter((other) => other !== id) : [...to, id];
    setTo(next.length === rivals.length ? [] : seatsOf(G).filter((other) => next.includes(other)));
  };
  const filled = itemsOf(sides.gives).length > 0 && itemsOf(sides.gets).length > 0;

  return (
    <section aria-label="Offer a trade" className="trade-card is-compose">
      <CardHead onClose={onClose} seat={seat} title="Offer a trade">
        <span className="trade-to">
          {rivals.map((id) => {
            const glaze = PLAYER_GLAZES[id];
            const on = to.includes(id);
            return (
              <button
                aria-label={on ? `Take ${glaze.name} off the offer` : `Offer to ${glaze.name}`}
                aria-pressed={on}
                className={`trade-seat${to.length === 0 ? "" : on ? " is-on" : " is-off"}`}
                key={id}
                onClick={() => toggle(id)}
                title={on ? `Take ${glaze.name} off the offer` : `Offer to ${glaze.name}`}
                type="button"
              >
                <SeatCoin aria-hidden="true" seat={id} size={32} />
              </button>
            );
          })}
          <span className="caption trade-caption">
            {!to.length
              ? "The table"
              : listed
                ? `Only ${listed}`
                : `All but ${G.players[left[0]].name}`}
          </span>
        </span>
      </CardHead>
      <div className="trade-body">
        <Exchange
          G={G}
          actor={seat}
          lease={lease}
          onChange={setSides}
          onLease={setLease}
          others={to.length ? to : rivals}
          sides={sides}
        />
      </div>
      <footer className="trade-foot">
        {filled ? (
          <After G={G} seat={seat} sides={sides} />
        ) : (
          <span className="caption trade-reason">Add something on each side.</span>
        )}
        {filled && !status.can ? (
          <span className="caption trade-reason">
            <Prose links={false}>{status.reasons[0]}</Prose>
          </span>
        ) : null}
        <span className="trade-grow" />
        <ActionButton
          blockedReason={status.reasons.join(" ")}
          className="btn kicker is-primary"
          enabled={status.can}
          heading="Offer"
          onClick={() => {
            pick(
              {
                seat,
                partner: to.length === 1 ? to[0] : null,
                gives: sides.gives.pops,
                gets: sides.gets.pops,
                cards: sides.gives.cards,
              },
              (places) => moves.tradeOffer(seat, to, terms, places),
            );
            onClose();
          }}
        >
          {to.length === 0
            ? "Offer to the table"
            : `Offer to ${to.length === 1 ? names[0] : `${to.length} seats`}`}
        </ActionButton>
      </footer>
    </section>
  );
}

/** A named seat's counter, edited on the card in place: its own view of the offer,
 *  each changed line showing what it was. */
function Counter({
  offer,
  seat,
  onBack,
}: {
  offer: TradeOffer;
  seat: PlayerId;
  onBack: () => void;
}) {
  const { G, moves, viewerId } = useGameUi();
  const pick = useTradePick();
  const base: Sides = { gives: offer.terms.get, gets: offer.terms.give };
  const baseLease = offer.terms.lease ?? "standing";
  const [draft, setDraft] = useState<Sides>(base);
  const [lease, setLease] = useState<LeaseLength>(baseLease);
  // A counter's terms read from the offering seat, like the offer's.
  const counterTerms = termsOf({ gives: draft.gets, gets: draft.gives }, lease);
  const status = getTradeAnswerStatus(G, seat, offer.id, {
    kind: "counter",
    terms: counterTerms,
    places: firstPlaces(G, seat, draft),
  });
  const changed = !sameSides(draft, base) || (lends(draft) && lease !== baseLease);
  const who = seatName(G, seat, viewerId, true);

  return (
    <div className="trade-answer">
      <span className="kicker trade-next">{who === "You" ? "You counter" : `${who} counters`}</span>
      <Exchange
        G={G}
        actor={seat}
        lease={lease}
        onChange={setDraft}
        onLease={setLease}
        others={[offer.from]}
        sides={draft}
        was={base}
      />
      <footer className="trade-foot">
        <After G={G} seat={seat} sides={draft} />
        {changed && !status.can ? (
          <span className="caption trade-reason">
            <Prose links={false}>{status.reasons[0]}</Prose>
          </span>
        ) : null}
        <span className="trade-grow" />
        <button className="btn kicker" onClick={onBack} type="button">
          Back
        </button>
        <ActionButton
          blockedReason={changed ? status.reasons.join(" ") : "Change at least one number."}
          className="btn kicker is-primary"
          enabled={changed && status.can}
          heading="Send counter"
          onClick={() => {
            pick(
              {
                seat,
                partner: offer.from,
                gives: draft.gives.pops,
                gets: draft.gets.pops,
                cards: draft.gives.cards,
              },
              (places) =>
                moves.tradeAnswer(seat, offer.id, { kind: "counter", terms: counterTerms, places }),
            );
            onBack();
          }}
        >
          Send counter
        </ActionButton>
      </footer>
    </div>
  );
}

/** "holds 4 stone, 2 gold": what a seat holds of the stocks the offer asks of it. */
function holdsWords(G: HegemonyState, seat: PlayerId, asked: TradeBundle) {
  const held = G.players[seat].resources;
  const lines = itemsOf(asked)
    .filter((item) => item.kind === "resource")
    .map((item) => `${Math.max(0, held[item.id as keyof typeof held])} ${itemName(G, item)}`);
  return lines.length ? `holds ${lines.join(", ")}` : "";
}

/** Every seat the offer names, at once: the first to accept trades. A seat may decline
 *  or counter instead; the offering seat takes a counter or withdraws. A bot's seat
 *  answers on its own, so its row only reads. */
function Answers({
  offer,
  onCounter,
  onClose,
}: {
  offer: TradeOffer;
  onCounter: (seat: PlayerId) => void;
  onClose: () => void;
}) {
  const { G, moves, viewerId, humans } = useGameUi();
  const pick = useTradePick();
  const owner = offer.from;
  const ownerPlays = humans.includes(owner);
  const theirs: Sides = { gives: offer.terms.get, gets: offer.terms.give };

  return (
    <div className="trade-answers">
      <span className="caps">The first to accept trades</span>
      {offer.to.map((seat) => {
        const mark = answerMark(G, offer, seat);
        const reply = offer.answers[seat];
        const counter = counterOf(offer, seat);
        const name = G.players[seat].name;
        const accept =
          reply || !humans.includes(seat)
            ? null
            : getTradeAnswerStatus(G, seat, offer.id, {
                kind: "accept",
                places: firstPlaces(G, seat, theirs),
              });
        const ownSides = counter ? { gives: counter.terms.give, gets: counter.terms.get } : null;
        const take =
          ownSides && ownerPlays
            ? getTradeSettleStatus(
                G,
                owner,
                offer.id,
                seat,
                firstPlaces(G, owner, ownSides, offer.places),
              )
            : null;
        const status = counter
          ? `${MARK_GLYPH.counter} Counters: ${seatName(G, owner, viewerId)} ${owner === viewerId ? "give" : "gives"} ${bundleWords(G, counter.terms.give)}, ${owner === viewerId ? "get" : "gets"} ${bundleWords(G, counter.terms.get)}`
          : reply
            ? `${MARK_GLYPH.decline} Declines`
            : accept && !accept.can
              ? `${MARK_GLYPH.cantPay} ${accept.reasons[0]}`
              : holdsWords(G, seat, offer.terms.get);
        return (
          <div className={`trade-row is-${mark}`} key={seat}>
            <SeatCoin className="trade-coin" seat={seat} size={24} />
            <span className="body body-sm trade-row-words">
              <b className="name">{name}</b>
              {status ? (
                <span>
                  <Prose links={false}>{status}</Prose>
                </span>
              ) : null}
              {/* Accepting trades at once, so the row says first what it leaves; a seat
                  that can pay and has not answered reads the same. */}
              {!reply && mark !== "cantPay" && (accept?.can ?? true) ? (
                <After
                  G={G}
                  lead={`${seatName(G, seat, viewerId, true)} would hold`}
                  seat={seat}
                  sides={theirs}
                />
              ) : null}
              {take?.can && ownSides ? (
                <After
                  G={G}
                  lead={`${seatName(G, owner, viewerId, true)} would hold`}
                  seat={owner}
                  sides={ownSides}
                />
              ) : null}
            </span>
            {accept ? (
              <span className="trade-row-acts">
                <button
                  aria-label={`${name} declines`}
                  className="btn kicker"
                  onClick={() => moves.tradeAnswer(seat, offer.id, { kind: "decline" })}
                  type="button"
                >
                  Decline
                </button>
                <button
                  aria-label={`${name} counters`}
                  className="btn kicker"
                  onClick={() => onCounter(seat)}
                  type="button"
                >
                  Counter
                </button>
                <ActionButton
                  aria-label={`${name} accepts`}
                  blockedReason={accept.reasons.join(" ")}
                  className="btn kicker is-primary"
                  enabled={accept.can}
                  heading={`${name} accepts`}
                  onClick={() => {
                    pick(
                      {
                        seat,
                        partner: owner,
                        gives: theirs.gives.pops,
                        gets: theirs.gets.pops,
                        cards: theirs.gives.cards,
                      },
                      (places) => moves.tradeAnswer(seat, offer.id, { kind: "accept", places }),
                    );
                    onClose();
                  }}
                >
                  Accept
                </ActionButton>
              </span>
            ) : null}
            {take && counter && ownSides ? (
              <ActionButton
                blockedReason={take.reasons.join(" ")}
                className="btn kicker"
                enabled={take.can}
                heading="Take counter"
                onClick={() => {
                  pick(
                    {
                      seat: owner,
                      partner: seat,
                      gives: ownSides.gives.pops,
                      gets: ownSides.gets.pops,
                      cards: ownSides.gives.cards,
                      places: offer.places,
                    },
                    (places) => moves.tradeSettle(owner, offer.id, seat, places),
                  );
                  onClose();
                }}
              >
                Take counter
              </ActionButton>
            ) : null}
          </div>
        );
      })}
      {ownerPlays ? (
        <footer className="trade-foot">
          <span className="trade-grow" />
          <button
            className="btn kicker"
            onClick={() => moves.tradeWithdraw(owner, offer.id)}
            type="button"
          >
            Withdraw
          </button>
        </footer>
      ) : null}
    </div>
  );
}

/** An open offer: the terms from the offering seat's side, and every named seat's
 *  answer at once. A counter takes the card over, in place, until it is sent. */
export function OfferCard({ offer, onClose }: { offer: TradeOffer; onClose: () => void }) {
  const { G, viewerId } = useGameUi();
  const [countering, setCountering] = useState<PlayerId | null>(null);
  const counterSeat =
    countering && offer.to.includes(countering) && !offer.answers[countering] ? countering : null;

  return (
    <section aria-label={offerTitle(G, offer)} className="trade-card is-offer">
      <CardHead
        caption="Every seat sees it"
        kicker={offer.toTable ? "On the table" : "To chosen seats"}
        onClose={onClose}
        seat={offer.from}
        title={offerTitle(G, offer)}
      />
      <div className="trade-body">
        {counterSeat ? (
          <Counter
            key={counterSeat}
            offer={offer}
            onBack={() => setCountering(null)}
            seat={counterSeat}
          />
        ) : (
          <>
            <Exchange
              G={G}
              actor={offer.from}
              lease={offer.terms.lease}
              named
              others={offer.to}
              sides={{ gives: offer.terms.give, gets: offer.terms.get }}
            />
            <div className="trade-owner-after">
              <After
                G={G}
                lead={`${seatName(G, offer.from, viewerId, true)} would hold`}
                seat={offer.from}
                sides={{ gives: offer.terms.give, gets: offer.terms.get }}
              />
            </div>
            <Answers offer={offer} onClose={onClose} onCounter={setCountering} />
          </>
        )}
      </div>
    </section>
  );
}
