import type { GameCommand } from "../game/legalMoves";
import type { HegemonyState, PlayerId } from "../game/types";

/**
 * Which part of a bot answered:
 * - `offer`: an answer to an offer naming the seat;
 * - `assembly`: anything the seat does in a sitting, its trades there included;
 * - `setup`: an opening placement or an Idea pick;
 * - `deal`: answering a partner's short payment, or ending a standing deal;
 * - `riot`, `hunger`, `event`: a pending riot, hunger split or pop card;
 * - `counter`: taking a counter on its own offer, or withdrawing an answered one;
 * - `card`: playing or buying a development card;
 * - `trade`: making its turn's offer;
 * - `search`: the first move of the best line the turn's search found;
 * - `end`: ending the turn with nothing better to do;
 * - `random`: the random policy's draw.
 */
export type DecisionBy =
  | "offer"
  | "assembly"
  | "setup"
  | "deal"
  | "riot"
  | "hunger"
  | "event"
  | "counter"
  | "card"
  | "trade"
  | "search"
  | "end"
  | "random";

/** A score and the named parts that add up to it, within rounding. */
export type ScoreParts = { score: number; terms: Record<string, number> };

/** What a bot chose once, and what it weighed to get there. */
export type DecisionRecord = {
  seat: PlayerId;
  year: number;
  turn: number;
  /** The policy's name: a profile id or a full spec. */
  bot: string;
  by: DecisionBy;
  chosen: GameCommand;
  /** A turn the search ran on: the lines it ended with, best first. The best line it
   *  found leads when one beat the position; then the last depth's lines. */
  candidates?: { moves: GameCommand[]; score: number }[];
  /** A seat's own turn: the score of the position before the move, and its parts. */
  standing?: ScoreParts;
  /** The parts of the first candidate's final position. */
  best?: ScoreParts;
};

/** Where a caller receives a bot's records. A bot asked without one keeps no record and
 *  works out nothing for one. */
export type DecisionSink = (decision: DecisionRecord) => void;

/** What a handler adds to the plain record. */
export type DecisionDetail = Pick<DecisionRecord, "candidates" | "standing" | "best">;

/** The record of `bot` choosing `chosen` for `seat` on `G`. */
export function decisionRecord(
  G: HegemonyState,
  seat: PlayerId,
  bot: string,
  by: DecisionBy,
  chosen: GameCommand,
  detail: DecisionDetail = {},
): DecisionRecord {
  return { seat, year: G.year, turn: G.turn, bot, by, chosen, ...detail };
}

/** A score with its parts. Every breakdown a record holds is built here, and only when
 *  a decision is recorded. */
export function scoreParts(score: number, terms: Record<string, number>): ScoreParts {
  return { score, terms };
}
