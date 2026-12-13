import { PLAYER_IDS, PLAYER_NAMES } from "./data";
import {
  getAuthoredGameContent,
  getPlayerEventCards,
  getYearCards,
  getTerrainDeck,
} from "./content";
import { createGameDefinition } from "./definition";
import type { GameDefinition } from "./definition";
import { ARCHIPELAGO_LIMITS, generateArchipelago } from "./archipelago";
import { deriveBankRates } from "./bank";
import { createLuxuryAssets } from "./luxury";
import { devDeckInstances } from "./devCards";
import { createInitialMap } from "./map";
import type { BoardLayout, HegemonyState, HexTile, PlayerId, RandomStreams } from "./types";
import { deriveStreamSeed, expandDeck, shuffleWithSeed } from "./core/rng";
import { DEFAULT_RULESET } from "./ruleset";
import type { Ruleset } from "./ruleset";
import { createPoliticianDecks } from "./assembly/assembly";
import { POLITICIANS } from "./assembly/deck";
import { CURRENT_RECIPE_VERSIONS } from "./version";

/**
 * Each reshuffling deck's stream starts from the game seed mixed with its own constant
 * (a politician's is the politicians' stream mixed again with its place in the roster). The constants are
 * arbitrary; they only have to differ. Changing one changes every later reshuffle of
 * that deck, so it needs a state schema bump.
 */
const STREAM_SALTS = {
  years: 0x2c1b3c6d,
  playerEvents: 0x51ed270b,
  devCards: 0x7f4a7c15,
  politicians: 0x3243f6a8,
};

/** The streams of a new game. `dice` carries on the chain the setup shuffles left. */
function createRandomStreams(seed: number, dice: number): RandomStreams {
  return {
    dice,
    years: deriveStreamSeed(seed, STREAM_SALTS.years),
    playerEvents: deriveStreamSeed(seed, STREAM_SALTS.playerEvents),
    devCards: deriveStreamSeed(seed, STREAM_SALTS.devCards),
    politicians: Object.fromEntries(
      POLITICIANS.map((politician, index) => [
        politician.id,
        deriveStreamSeed(deriveStreamSeed(seed, STREAM_SALTS.politicians), index),
      ]),
    ) as RandomStreams["politicians"],
  };
}

export function createInitialState(
  seed: number,
  ruleset: Ruleset = DEFAULT_RULESET,
  boardLayout: BoardLayout = "scenario",
): HegemonyState {
  return createInitialStateFromDefinition(
    createGameDefinition({
      ruleset,
      content: getAuthoredGameContent(),
    }),
    seed,
    boardLayout,
  );
}

/** Create a match pinned to one immutable definition. Browser, sim and replay use this path. */
/**
 * The year and event decks and the board a seed deals, in the seed chain's order, and the
 * chain's state after them. `fallback` says the island generator found no layout within
 * the game's limits and laid its standby board, which the lobby warns of.
 */
export function dealOpening(definition: GameDefinition, seed: number, boardLayout: BoardLayout) {
  const { content, ruleset } = definition;
  let rng = seed >>> 0;
  const years = shuffleWithSeed(expandDeck(getYearCards(content)), rng);
  rng = years.state;
  const player = shuffleWithSeed(expandDeck(getPlayerEventCards(content)), rng);
  rng = player.state;

  // The one place the layout's name is read: every rule asks the tiles laid here.
  const terrainDeck = getTerrainDeck(content);
  let tiles: HexTile[];
  let fallback = false;
  if (boardLayout === "continental") {
    const shuffled = shuffleWithSeed(terrainDeck, rng);
    tiles = createInitialMap(shuffled.cards);
    rng = shuffled.state;
  } else if (boardLayout === "archipelago") {
    const islands = generateArchipelago(rng, terrainDeck, {
      ...ARCHIPELAGO_LIMITS,
      ...ruleset.archipelago,
    });
    tiles = islands.tiles;
    rng = islands.rng;
    fallback = islands.fallback;
  } else if (boardLayout === "scenario") {
    tiles = createInitialMap(terrainDeck);
  } else {
    // A legacy script can still carry a retired name; it is rejected, not read as another board.
    throw new Error(`unknown board layout "${String(boardLayout)}"`);
  }
  return { years, player, tiles, fallback, rng };
}

export function createInitialStateFromDefinition(
  definition: GameDefinition,
  seed: number,
  boardLayout: BoardLayout = "scenario",
  /** The names the table chose in the lobby; the classic four otherwise. */
  names: Record<PlayerId, string> = PLAYER_NAMES,
): HegemonyState {
  const { content, ruleset } = definition;
  const opening = dealOpening(definition, seed, boardLayout);
  const { years, player, tiles } = opening;
  let rng = opening.rng;

  // Each politician's deck is shuffled from the same seed chain as the event decks, so
  // an assembly four years away is still reproducible from the game's seed alone.
  const politicians = createPoliticianDecks(rng, content);
  rng = politicians.rng;
  // The development deck is shuffled last in the chain, so a seed lays the same board
  // and deals the same year, event and politician decks as before the deck existed.
  const devDeck = shuffleWithSeed(devDeckInstances(content), rng);
  rng = devDeck.state;

  // Seat the luxury goods (Phase 4). Uses the initial seed, not the rng chain: the
  // moorings are a fact of the board like the bank rates, not a draw in the deck
  // sequence, so adding them cannot shift any existing shuffle.
  const identity = { nextEntityId: 1 };
  const luxuries = createLuxuryAssets(identity, tiles, ruleset, content, seed >>> 0);

  return {
    ...CURRENT_RECIPE_VERSIONS,
    nextEntityId: identity.nextEntityId,
    phase: "setupCapital",
    currentPlayer: "0",
    turn: 1,
    seed: seed >>> 0,
    yearOpener: "0",
    winner: null,
    gameOverReason: null,
    boardLayout,
    ruleset,
    definition,
    definitionId: definition.identity.id,
    board: { tiles, luxuries },
    players: PLAYER_IDS.reduce(
      (players, playerId) => ({
        ...players,
        [playerId]: {
          id: playerId,
          nationalIdeas: [],
          name: names[playerId],
          resources: { ...ruleset.startingResources },
          settlements: [],
          collectedThisTurn: false,
          grownSettlementsThisTurn: [],
          unrestTokens: 0,
          popsLostToUnrest: 0,
          revolts: 0,
          popsLostToHunger: 0,
          popsGainedFromEvents: 0,
          doleUsesThisTurn: 0,
          calmUsesThisTurn: 0,
          ladderUsesThisTurn: 0,
          devCardBoughtThisTurn: false,
          devCardPlayedThisTurn: false,
          moveUsedThisTurn: false,
          buildDiscount: {},
          incomeSuppressedTurns: 0,
        },
      }),
      {} as HegemonyState["players"],
    ),
    transfers: [],
    offers: [],
    offersMade: {},
    deals: [],
    yearDrawPile: years.cards,
    yearDiscardPile: [],
    playerDrawPile: player.cards,
    playerDiscardPile: [],
    devDrawPile: devDeck.cards,
    devDiscardPile: [],
    devHands: { "0": [], "1": [], "2": [], "3": [] },
    activeYearCard: null,
    lastPlayerEvent: null,
    pendingPlayerEvent: null,
    pendingRiot: null,
    pendingHunger: null,
    lastTableRoll: null,
    // The bank's per-material rates are a function of THIS board (Q14) — derived
    // once here, static for the whole game.
    bank: deriveBankRates(tiles, ruleset.economy.bank),
    year: 1,
    rng: createRandomStreams(seed >>> 0, rng),
    log: [{ id: "start", year: 1, message: "Year 1 begins." }],
    assembly: null,
    activeLaws: [],
    tallyMonuments: [],
    politicianDecks: politicians.decks,
    politicianDiscards: politicians.discards,
    lawOrder: 0,
    assemblyPassedByPlayer: { "0": 0, "1": 0, "2": 0, "3": 0 },
    pendingIsonomiaTarget: null,
    keptLaws: { "0": null, "1": null, "2": null, "3": null },
    assembliesHeld: 0,
  };
}
