import { SEAT_IDS } from "./data";
import type { Ruleset } from "./ruleset";
import type { PlayerId } from "./types";

/**
 * The table's size. A game seats two to five on the same board (owner, 2026-12-13). The
 * count is the ruleset's optional `seats`, absent in every built-in ruleset and read as
 * four, so a four-seat game keeps the definition hash it had before the count existed.
 * Every loop over seats reads the match's own list from here.
 */
export const SEAT_COUNTS = [2, 3, 4, 5] as const;
export const DEFAULT_SEATS = 4;

const LISTS = new Map<number, readonly PlayerId[]>(
  SEAT_COUNTS.map((count) => [count, Object.freeze(SEAT_IDS.slice(0, count))]),
);

export function seatCount(ruleset: Pick<Ruleset, "seats">): number {
  return ruleset.seats ?? DEFAULT_SEATS;
}

/** The seats a ruleset plays, in turn order. */
export function seatList(ruleset: Pick<Ruleset, "seats">): readonly PlayerId[] {
  const list = LISTS.get(seatCount(ruleset));
  if (!list) throw new Error(`a game seats 2 to 5, not ${String(ruleset.seats)}`);
  return list;
}

/** The match's seats, in turn order. */
export function seatsOf(G: { ruleset: Pick<Ruleset, "seats"> }): readonly PlayerId[] {
  return seatList(G.ruleset);
}

/** The seat after `seat` in turn order, round the table. */
export function nextSeat(G: { ruleset: Pick<Ruleset, "seats"> }, seat: PlayerId): PlayerId {
  const seats = seatsOf(G);
  return seats[(seats.indexOf(seat) + 1) % seats.length];
}

/** One value per seat of the match. */
export function bySeat<T>(seats: readonly PlayerId[], value: (seat: PlayerId) => T) {
  return Object.fromEntries(seats.map((seat) => [seat, value(seat)])) as Record<PlayerId, T>;
}
