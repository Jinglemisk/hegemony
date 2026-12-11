export function expandDeck<Card extends { count: number }>(cards: Card[]): Card[] {
  return cards.flatMap((card) => Array.from({ length: card.count }, () => card));
}

/**
 * One mulberry32 step: advance the 32-bit state and yield a unit float in [0, 1).
 * The returned state is what callers persist (e.g. on {@link HegemonyState.rng})
 * to keep every later draw reproducible from the game's initial seed.
 */
export function mulberry32(seedState: number): { state: number; value: number } {
  const state = ((seedState >>> 0) + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return { state: state >>> 0, value: ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296 };
}

/**
 * The start of one named stream: the seed mixed with the stream's own constant, then
 * scrambled once so streams of one seed share no run of draws. A family of streams
 * numbered from 0 (the politicians, the bot seats) is derived in two steps, the family's
 * constant and then the number: mixed in one step, small numbers and neighbouring seeds
 * cancel, and seed 1000's second stream was seed 1001's first.
 */
export function deriveStreamSeed(seed: number, salt: number): number {
  return Math.floor(mulberry32((seed ^ salt) >>> 0).value * 4_294_967_296);
}

/**
 * Deterministic Fisher-Yates shuffle driven by a mulberry32 PRNG. Returns the
 * shuffled copy plus the advanced PRNG state so the caller can persist it on
 * {@link HegemonyState.rng} and keep later reshuffles reproducible from the
 * game's initial seed.
 */
export function shuffleWithSeed<T>(cards: T[], seedState: number): { cards: T[]; state: number } {
  let state = seedState >>> 0;
  const nextUnit = () => {
    const step = mulberry32(state);
    state = step.state;
    return step.value;
  };

  const shuffled = [...cards];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(nextUnit() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [shuffled[swapIndex], shuffled[index]];
  }

  return { cards: shuffled, state: state >>> 0 };
}
