import { deriveStreamSeed, mulberry32 } from "../game/core/rng";
import { PLAYER_IDS } from "../game/data";
import type { PlayerId } from "../game/types";

/**
 * A bot's own PRNG stream, independent of the game's `G.rng`: bot decisions
 * must never advance the dice or a deck, or changing a bot policy would
 * change which cards come up. Same mulberry32 core, separate stream.
 */
export type SimRng = {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [0, maxExclusive). */
  int(maxExclusive: number): number;
  pick<T>(items: T[]): T;
  /** The serializable stream position — persist it to keep later runs deterministic. */
  state(): number;
};

/** Default bot seed: the game seed pushed onto a decorrelated stream. */
export function deriveBotSeed(gameSeed: number): number {
  return (gameSeed ^ 0x9e3779b9) >>> 0;
}

export function createSimRng(seed: number): SimRng {
  let state = seed >>> 0;

  const next = () => {
    const step = mulberry32(state);
    state = step.state;
    return step.value;
  };

  return {
    next,
    int: (maxExclusive: number) => Math.floor(next() * maxExclusive),
    pick: <T>(items: T[]): T => {
      if (items.length === 0) {
        throw new Error("cannot pick from an empty list");
      }
      return items[Math.floor(next() * items.length)];
    },
    state: () => state,
  };
}

/**
 * One stream per seat, so a seat's choices never depend on how many numbers another
 * seat's bot drew. Without this, swapping one seat's policy would reshuffle every
 * other seat's tie-breaks and hide what the swap itself changed.
 */
export type SeatRngs = Record<PlayerId, SimRng>;
/** Where each seat's stream is parked: what a save persists. */
export type SeatRngStates = Record<PlayerId, number>;

const SEAT_STREAM_SALT = 0x6a09e667;

/** Every seat's stream from one bot seed, each mixed again with its seat's number. */
export function createSeatRngs(botSeed: number): SeatRngs {
  return forEachSeat((_seat, index) =>
    createSimRng(deriveStreamSeed(deriveStreamSeed(botSeed, SEAT_STREAM_SALT), index)),
  );
}

/** The streams picked up where a save parked them. */
export function resumeSeatRngs(states: SeatRngStates): SeatRngs {
  return forEachSeat((seat) => createSimRng(states[seat]));
}

export function seatRngStates(rngs: SeatRngs): SeatRngStates {
  return forEachSeat((seat) => rngs[seat].state());
}

/**
 * The parked streams a file holds. A v1 file (`legacy`) parks one shared stream, or none:
 * that number seeds every seat. A current file must hold all four, so a damaged one is
 * refused and never plays on from streams it did not park.
 */
export function readSeatRngStates(
  parked: SeatRngStates | number | null | undefined,
  gameSeed: number,
  legacy: boolean,
): SeatRngStates {
  if (legacy && (parked === undefined || typeof parked === "number"))
    return seatRngStates(createSeatRngs(parked ?? deriveBotSeed(gameSeed)));
  if (
    typeof parked !== "object" ||
    parked === null ||
    PLAYER_IDS.some((seat) => !Number.isInteger(parked[seat]))
  )
    throw new Error("the file's botRngState must park a stream for every seat");
  return parked;
}

function forEachSeat<T>(make: (seat: PlayerId, index: number) => T): Record<PlayerId, T> {
  return Object.fromEntries(PLAYER_IDS.map((seat, index) => [seat, make(seat, index)])) as Record<
    PlayerId,
    T
  >;
}
