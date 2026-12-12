import { PLAYER_IDS } from "./data";
import type {
  HegemonyBoard,
  HegemonyState,
  HexTile,
  LuxuryAsset,
  PlayerState,
  PopulationTransfer,
  Settlement,
} from "./types";

// Spread and loops throughout: a published state is frozen, and V8 copies a frozen
// array far faster by spread than by `slice` or `map`. Spread also keeps key order, so
// a copy serializes exactly as its source.

/** A copy of plain data that shares nothing with its source. */
function copyDeep<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value;
  if (Array.isArray(value)) return copyItems(value, copyDeep) as T;
  const copy = { ...value } as Record<string, unknown>;
  for (const key in copy) {
    const field = copy[key];
    if (typeof field === "object" && field !== null) copy[key] = copyDeep(field);
  }
  return copy as T;
}

/** The array with each object in it replaced by `copy`'s result. */
function copyItems<T>(items: readonly T[], copy: (item: T) => T): T[] {
  const copied = [...items];
  for (let index = 0; index < copied.length; index += 1) {
    const item = copied[index];
    if (typeof item === "object" && item !== null) copied[index] = copy(item);
  }
  return copied;
}

type Plain = string | number | boolean | null | undefined;
/** A copy of an object that holds plain values only, which its type must say. */
function copyFlat<T extends { [K in keyof T]: Plain }>(value: T): T {
  return { ...value };
}

/** A copy of a record of lists of plain values. */
function copyLists<T extends Record<string, Plain[]>>(lists: T): T {
  const copy: Record<string, Plain[]> = { ...lists };
  for (const key in copy) copy[key] = [...copy[key]];
  return copy as T;
}

function copyTransfer(transfer: PopulationTransfer): PopulationTransfer {
  const copy = { ...transfer };
  copy.pops = { ...transfer.pops };
  return copy;
}

function copySettlement(settlement: Settlement): Settlement {
  const copy = { ...settlement };
  copy.buildings = [...settlement.buildings];
  copy.pops = { ...settlement.pops };
  return copy;
}

/** A tile's terrain and yield are fixed for the match; its settlements are not. */
function copyTile(tile: HexTile): HexTile {
  const copy = { ...tile };
  copy.settlements = copyItems(tile.settlements, copySettlement);
  return copy;
}

/** A good's two tiles are fixed for the match. */
function copyLuxury(asset: LuxuryAsset): LuxuryAsset {
  return { ...asset };
}

function copyBoard(board: HegemonyBoard): HegemonyBoard {
  const copy = { ...board };
  copy.tiles = copyItems(board.tiles, copyTile);
  copy.luxuries = copyItems(board.luxuries, copyLuxury);
  return copy;
}

function copyPlayer(player: PlayerState): PlayerState {
  const copy = { ...player };
  copy.nationalIdeas = [...player.nationalIdeas];
  copy.resources = { ...player.resources };
  copy.settlements = [...player.settlements];
  copy.grownSettlementsThisTurn = [...player.grownSettlementsThisTurn];
  copy.buildDiscount = { ...player.buildDiscount };
  return copy;
}

function copyPlayers(players: HegemonyState["players"]): HegemonyState["players"] {
  const copy = { ...players };
  for (const id of PLAYER_IDS) if (copy[id]) copy[id] = copyPlayer(copy[id]);
  return copy;
}

function copyHands(hands: HegemonyState["devHands"]): HegemonyState["devHands"] {
  const copy = { ...hands };
  for (const id of PLAYER_IDS) if (copy[id]) copy[id] = copyItems(copy[id], copyFlat);
  return copy;
}

/**
 * A private, mutable copy of a match for a hypothetical: rule code may write to it
 * freely and the source never changes. It is what a bot's search edits in place of an
 * Immer draft. Everything a rule writes to is copied. Shared with the source is what
 * no rule edits in place: the pinned definition and ruleset, the bank's rates, a tile's
 * yield and a good's tiles, a seat's record of each Idea, the cards in the year and
 * event piles, which rules move whole, and the lines of the log, which rules append and
 * replace. A published state is frozen, so a write to one of those throws.
 *
 * The large and the common parts are copied by shape, the rest by a walk, and a part
 * added to the state later is walked. A game played through this copy, in
 * `src/sim/evalPath.test.ts`, checks that it shares nothing else.
 */
export function copyForEval(state: HegemonyState): HegemonyState {
  const copy = { ...state };
  copy.board = copyBoard(state.board);
  copy.players = copyPlayers(state.players);
  copy.transfers = copyItems(state.transfers, copyTransfer);
  copy.devHands = copyHands(state.devHands);
  copy.activeLaws = copyItems(state.activeLaws, copyFlat);
  copy.tallyMonuments = copyItems(state.tallyMonuments, copyFlat);
  copy.politicianDecks = copyLists(state.politicianDecks);
  copy.politicianDiscards = copyLists(state.politicianDiscards);
  copy.keptLaws = copyFlat(state.keptLaws);
  copy.assemblyPassedByPlayer = copyFlat(state.assemblyPassedByPlayer);
  copy.offersMade = copyFlat(state.offersMade);
  for (const key in copy) {
    switch (key) {
      case "definition":
      case "ruleset":
      case "bank":
      case "activeYearCard":
      case "lastPlayerEvent":
      case "board":
      case "players":
      case "transfers":
      case "devHands":
      case "activeLaws":
      case "tallyMonuments":
      case "politicianDecks":
      case "politicianDiscards":
      case "keptLaws":
      case "assemblyPassedByPlayer":
      case "offersMade":
        break;
      case "log":
      case "yearDrawPile":
      case "yearDiscardPile":
      case "playerDrawPile":
      case "playerDiscardPile":
      case "devDrawPile":
      case "devDiscardPile":
        (copy[key] as unknown[]) = [...(copy[key] as unknown[])];
        break;
      default: {
        const field = copy[key as keyof HegemonyState];
        if (typeof field === "object" && field !== null)
          (copy as Record<string, unknown>)[key] = copyDeep(field);
      }
    }
  }
  return copy;
}
