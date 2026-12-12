import {
  BUILDINGS,
  DEV_CARDS,
  LUXURY_GOODS,
  PLAYER_EVENT_CARDS,
  RIOT_TABLE,
  YEAR_CARDS,
  TERRAIN_DECK,
} from "./data";
import { NATIONAL_IDEAS } from "./nationalIdeas";
import type { NationalIdeaDefinition } from "./ideaTypes";
import { RESOLUTION_CARDS } from "./assembly/deck";
import type { ResolutionCard } from "./assembly/types";
import type {
  BuildingDefinition,
  BuildingId,
  DevCard,
  EventCard,
  EventTableDefinition,
  LuxuryGoodDefinition,
  LuxuryGoodId,
  YearCard,
} from "./types";

export type TerrainDeck = typeof TERRAIN_DECK;

export interface GameContent {
  nationalIdeas: NationalIdeaDefinition[];
  buildings: BuildingDefinition[];
  terrain: TerrainDeck;
  yearCards: YearCard[];
  playerEvents: EventCard[];
  riotTable: EventTableDefinition;
  devCards: DevCard[];
  resolutions: ResolutionCard[];
  luxuryGoods: LuxuryGoodDefinition[];
}

const AUTHORED_CONTENT: GameContent = {
  nationalIdeas: NATIONAL_IDEAS,
  buildings: BUILDINGS,
  terrain: TERRAIN_DECK,
  yearCards: YEAR_CARDS,
  playerEvents: PLAYER_EVENT_CARDS,
  riotTable: RIOT_TABLE,
  devCards: DEV_CARDS,
  resolutions: RESOLUTION_CARDS,
  luxuryGoods: LUXURY_GOODS,
};

/** Authored source package. Presets must clone it before making changes. */
export function getAuthoredGameContent(): GameContent {
  return AUTHORED_CONTENT;
}

/** Pure content selectors. Callers must supply the match's pinned content package. */
export function getBuildings(content: GameContent): BuildingDefinition[] {
  return content.buildings;
}

/** A frozen list's entries by id: the first with each id, as a search would find it. A
 *  list still open to change is searched every time. */
const entriesById = new WeakMap<readonly { id: string }[], Map<string, { id: string }>>();
function findById<T extends { id: string }>(entries: readonly T[], id: string): T | undefined {
  if (!Object.isFrozen(entries)) return entries.find((entry) => entry.id === id);
  let byId = entriesById.get(entries);
  if (!byId) {
    byId = new Map();
    for (const entry of entries) if (!byId.has(entry.id)) byId.set(entry.id, entry);
    entriesById.set(entries, byId);
  }
  return byId.get(id) as T | undefined;
}

export function getBuilding(
  content: GameContent,
  buildingId: BuildingId,
): BuildingDefinition | undefined {
  return findById(content.buildings, buildingId);
}

export function getTerrainDeck(content: GameContent): TerrainDeck {
  return content.terrain;
}

export function getYearCards(content: GameContent): YearCard[] {
  return content.yearCards;
}

export function getPlayerEventCards(content: GameContent): EventCard[] {
  return content.playerEvents;
}

export function getRiotTable(content: GameContent): EventTableDefinition {
  return content.riotTable;
}

export function getDevCards(content: GameContent): DevCard[] {
  return content.devCards;
}

export function getResolutionCards(content: GameContent): ResolutionCard[] {
  return content.resolutions;
}

export function getResolutionCard(content: GameContent, cardId: string): ResolutionCard | null {
  return findById(content.resolutions, cardId) ?? null;
}

export function getLuxuryGoods(content: GameContent): LuxuryGoodDefinition[] {
  return content.luxuryGoods;
}

export function getLuxuryGood(
  content: GameContent,
  goodId: LuxuryGoodId,
): LuxuryGoodDefinition | undefined {
  return content.luxuryGoods.find((good) => good.id === goodId);
}
