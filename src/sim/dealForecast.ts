import {
  closeDealsAtYearEnd,
  dealShortfall,
  dealsAwaitingAnswer,
  dealsOf,
  partnerIn,
  returnLoansAtTurnEnd,
  settleDealsAtGameEnd,
  settleDealsAtIncome,
  startLoanTurns,
} from "../game/deals";
import { calculateIncome } from "../game/economy/income";
import { applyIncome } from "../game/core/resources";
import { nextSeat, seatsOf } from "../game/seats";
import type { Deal, HegemonyState, PlayerId, Resource, Resources } from "../game/types";

/** A seat's standing deals, played beside its forecast ({@link forecastDeals}). */
export type DealForecast = {
  /** Plays what the partners pay before the seat's next income. */
  toIncome(): void;
  /** Settles the seat's own side, once its income is in. */
  settle(): void;
  /** The seat's turn ends: its one-turn loans go back. */
  endTurn(): void;
  /** The forecast closes: the year is played out and what was paid is taken. */
  finish(): void;
  /** What the deals still standing add to `resource` each year. */
  yearly(resource: Resource): number;
  /** The deals, by id, that are no longer standing. */
  ended(): string[];
};

/** A deal the settlement may write to. Its yearly lines are only ever replaced. */
function copyDeal(deal: Deal): Deal {
  const short: Deal["short"] = {};
  const waiting: Deal["waiting"] = {};
  for (const seat of deal.seats) {
    const late = deal.short[seat];
    if (late) short[seat] = { owed: { ...late.owed }, paid: { ...late.paid } };
    if (deal.waiting[seat]) waiting[seat] = { ...deal.waiting[seat] };
  }
  return {
    ...deal,
    loans: deal.loans.map((loan) => ({ ...loan })),
    settled: { ...deal.settled },
    short,
    waiting,
  };
}

/**
 * The deals of `me` over its forecast, by the engine's own rules: who plays first each
 * year, what waits on a deal, loans that go back, deals that run out. The forecast's own
 * year stands still, so left on it a deal made this year would never settle and one
 * running out never close. Null for a seat with no deals.
 *
 * A partner pays from the stocks the table sees and its printed income, unspent. A payment
 * that falls short ends the deal there, whichever side it is: the seat across cancels.
 *
 * `projected` keeps the loans, for the level, and loses the yearly lines, which are
 * settled here. `loansMoved` is called when a loan starts or stops counting.
 */
export function forecastDeals(
  projected: HegemonyState,
  me: PlayerId,
  loansMoved: () => void,
): DealForecast | null {
  const own = dealsOf(projected, me);
  if (own.length === 0) return null;

  const others = projected.deals.filter((deal) => !own.includes(deal));
  const table: HegemonyState = {
    ...projected,
    deals: own.map(copyDeal),
    // The seat's stocks are the forecast's own.
    players: {
      ...projected.players,
      [me]: { ...projected.players[me], collectedThisTurn: true },
    },
    log: [],
  };
  let lent = -1;
  const show = () => {
    const count = table.deals.reduce((sum, deal) => sum + deal.loans.length, 0);
    if (count === lent) return;
    lent = count;
    projected.deals = [
      ...others,
      ...table.deals.map((deal) => ({ ...deal, yearly: {}, waiting: {} })),
    ];
    loansMoved();
  };

  const inYear = (opener: PlayerId) => {
    const seats = seatsOf(table);
    const first = seats.indexOf(opener);
    return [...seats.slice(first), ...seats.slice(0, first)];
  };
  let left = inYear(table.yearOpener).filter((seat) => !projected.players[seat].collectedThisTurn);

  // The turn being played ends before anything here, unless it is the seat's own.
  if (table.currentPlayer !== me) returnLoansAtTurnEnd(table, table.currentPlayer);
  show();

  const incomes = new Map<PlayerId, Resources>();
  for (const deal of own) {
    const partner = partnerIn(deal, me);
    if (incomes.has(partner)) continue;
    incomes.set(partner, calculateIncome({ ...projected, activeYearCard: null }, partner));
    const player = projected.players[partner];
    table.players[partner] = {
      ...player,
      collectedThisTurn: true,
      resources: { ...player.resources },
    };
  }

  const settleSeat = (seat: PlayerId) => {
    startLoanTurns(table, seat);
    settleDealsAtIncome(table, seat);
    for (const deal of dealsAwaitingAnswer(table, seat)) dealShortfall(table, seat, deal.id, false);
  };
  const partnerTurn = (seat: PlayerId) => {
    const income = incomes.get(seat);
    if (!income) return;
    const { resources } = table.players[seat];
    applyIncome(resources, income, table.ruleset.economy.stockpileFloors);
    resources.food = Math.max(0, resources.food);
    settleSeat(seat);
    returnLoansAtTurnEnd(table, seat);
  };
  const openTurn = (seat: PlayerId) => {
    table.turn += 1;
    table.currentPlayer = seat;
  };

  return {
    toIncome() {
      for (;;) {
        if (left.length === 0) {
          closeDealsAtYearEnd(table);
          table.year += 1;
          table.yearOpener = nextSeat(table, table.yearOpener);
          left = inYear(table.yearOpener);
        }
        const seat = left.shift()!;
        openTurn(seat);
        if (seat === me) break;
        partnerTurn(seat);
      }
      show();
    },
    settle() {
      settleSeat(me);
      show();
    },
    endTurn() {
      returnLoansAtTurnEnd(table, me);
      show();
    },
    finish() {
      for (const seat of left) {
        openTurn(seat);
        partnerTurn(seat);
      }
      settleDealsAtGameEnd(table);
    },
    yearly(resource) {
      return table.deals.reduce((sum, deal) => {
        if (deal.endsYear !== null) return sum;
        const takes = deal.yearly[partnerIn(deal, me)]?.[resource] ?? 0;
        return sum + takes - (deal.yearly[me]?.[resource] ?? 0);
      }, 0);
    },
    ended() {
      const standing = table.deals.filter((deal) => deal.endsYear === null);
      return own.map(({ id }) => id).filter((id) => !standing.some((deal) => deal.id === id));
    },
  };
}
