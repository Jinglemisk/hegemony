import { getActiveEffects } from "../../../game/activeEffects";
import { PLAYER_IDS } from "../../../game/data";
import { formatPopName, formatRuleNumber, formatTokenChange } from "../../../game/core/format";
import { getPlayerName } from "../../../game/core/query";
import type { EventEffect, HegemonyState, PlayerId, YearCard } from "../../../game/types";

/**
 * What a card in play looks like on the map. A card has a scene by having a row here; a
 * card without one draws nothing. A row says only what to draw and where: who and how long
 * are read from the game. A Fate card's scene, and a card's played on a rival, stand for
 * that turn; a year card's for its year; a realm's hunger or strike for as long as it lasts.
 *
 * Nothing here imports three.js. `sceneLayout.ts` stages each scene and `scene.ts` draws it.
 */

/** Where a scene plays: in one town, in every city (of one realm, or of all), on the land
 *  of one terrain, or at sea. */
type Reach = "town" | "cities" | "land" | "sea";

type Row = {
  reach: Reach;
  /** Whether it helps whoever it befalls: its disc's ring. */
  good: boolean;
  /** Its disc's icon: what the card gives or takes. */
  icon: string;
};

const ROWS = {
  // Fate cards: the drawer's capital, or the town its pop went to.
  "player-good-stores": {
    reach: "town",
    good: true,
    icon: "resources/food",
  },
  "player-timber": {
    reach: "town",
    good: true,
    icon: "resources/wood",
  },
  "player-shipment": {
    reach: "town",
    good: true,
    icon: "resources/stone",
  },
  "player-profit": {
    reach: "town",
    good: true,
    icon: "resources/gold",
  },
  "player-patronage": {
    reach: "town",
    good: true,
    icon: "resources/influence",
  },
  "player-free-settlers": {
    reach: "town",
    good: true,
    icon: "pops/freemen",
  },
  "player-captured-laborers": {
    reach: "town",
    good: true,
    icon: "pops/slaves",
  },
  "player-rats": {
    reach: "town",
    good: false,
    icon: "resources/food",
  },
  "player-bandits": {
    reach: "town",
    good: false,
    icon: "resources/gold",
  },
  "player-fire": {
    reach: "town",
    good: false,
    icon: "resources/wood",
  },
  "player-local-unrest": {
    reach: "town",
    good: false,
    icon: "unrest/unrest",
  },
  "player-public-calm": {
    reach: "town",
    good: true,
    icon: "unrest/calm-verb",
  },
  // Development cards played on a rival: its capital.
  raiders: {
    reach: "town",
    good: false,
    icon: "resources/stockpile",
  },
  agitators: { reach: "town", good: false, icon: "unrest/unrest" },
  // Year cards.
  "year-drought": {
    reach: "land",
    good: false,
    icon: "resources/food",
  },
  "year-wildfire": {
    reach: "land",
    good: false,
    icon: "resources/wood",
  },
  "year-silent-mines": {
    reach: "land",
    good: false,
    icon: "resources/stone",
  },
  "year-piracy": {
    reach: "sea",
    good: false,
    icon: "resources/gold",
  },
  "year-blockade": { reach: "sea", good: false, icon: "resources/luxury" },
  "year-ostracism": {
    reach: "cities",
    good: false,
    icon: "resources/influence",
  },
  "year-plague": {
    reach: "cities",
    good: false,
    icon: "unrest/unrest",
  },
  "year-festival": {
    reach: "cities",
    good: true,
    icon: "unrest/calm",
  },
  // What a realm is going through.
  hunger: { reach: "cities", good: false, icon: "unrest/starvation" },
  strike: {
    reach: "cities",
    good: false,
    icon: "assembly/directive",
  },
} as const satisfies Record<string, Row>;

export type SceneKind = keyof typeof ROWS;

/** Every card and effect with a scene, for the tests. */
export const SCENE_KINDS = Object.keys(ROWS) as SceneKind[];

/** The land a year card leaves barren. */
export const BARREN = {
  "year-drought": "plains",
  "year-wildfire": "forest",
  "year-silent-mines": "mountain",
} as const satisfies Partial<Record<SceneKind, string>>;

export type CardScene = Row & {
  kind: SceneKind;
  name: string;
  /** What it does, in the rules' terms: "-2 food". And what brought it. */
  effect: string;
  cause: string;
  /** The seat it concerns, or null: everyone. */
  owner: PlayerId | null;
  /** The one place it plays in: a town or a piece of land by its tile, a good by its
   *  vertex. Null: everywhere it reaches. */
  home: string | null;
};

/** Whether a scene plays in this place, as far as its `home` goes. */
export const playsAt = (scene: CardScene, place: string) =>
  scene.home === null || scene.home === place;

const isKind = (id: string): id is SceneKind => Object.hasOwn(ROWS, id);

/** What a Fate or a year card does by its typed effects. */
const authored = (effect: EventEffect | YearCard["effect"], text: string): string => {
  switch (effect.type) {
    case "resourceDelta":
      return `${formatRuleNumber(effect.amount, true)} ${effect.resource}`;
    case "addPops":
      return `${formatRuleNumber(effect.amount, true)} ${formatPopName(effect.pop, effect.amount)}`;
    case "unrestTokens":
      return effect.change === "clearAll"
        ? "all Unrest tokens cleared"
        : formatTokenChange(effect.change === "placeOne" ? 1 : -1);
    case "zeroTerm":
      return text;
  }
};
/** A year card reaches every realm alike. */
const yearly = (card: YearCard) =>
  authored(card.effect, card.text) + (card.effect.type === "zeroTerm" ? "" : " in every realm");

/** The scenes on the map now. */
export function cardScenes(G: HegemonyState): CardScene[] {
  const scenes: CardScene[] = [];
  const add = (
    id: string,
    about: Pick<CardScene, "name" | "effect" | "cause" | "owner">,
    home: string | null = null,
  ) => {
    if (isKind(id)) scenes.push({ kind: id, ...ROWS[id], ...about, home });
  };
  if (G.phase !== "gameplay") return scenes;
  if (showcased()) return showcase(G);
  const year = G.activeYearCard;
  if (year)
    add(year.id, { name: year.name, effect: yearly(year), cause: "This year's card", owner: null });

  for (const owner of PLAYER_IDS) {
    for (const { kind, source, duration, mechanics } of getActiveEffects(G, owner)) {
      const name = source.label;
      const seat = getPlayerName(G, owner);
      const [mechanic] = mechanics;
      if (kind === "incomeSuppression" && mechanic.type === "suppressIncome") {
        const turns = `${mechanic.turns} ${mechanic.turns === 1 ? "turn" : "turns"}`;
        const effect = `No income for ${turns}`;
        add("strike", { name, effect, cause: `An Assembly directive against ${seat}`, owner });
      }
      // Only once its stores will not see it through its next income: a granary merely
      // draining is most realms, most of the time.
      if (kind === "hunger" && mechanic.type === "hunger" && duration.remaining === 0) {
        const { netFood, stockpile, unfed } = mechanic;
        const effect =
          `${formatRuleNumber(netFood, true)} food a turn, ${stockpile} in store` +
          (unfed ? `: ${unfed} ${unfed === 1 ? "pop leaves" : "pops leave"} at turn end` : "");
        add("hunger", { name, effect, cause: `${seat}'s realm is short of food`, owner });
      }
    }
  }

  // This turn's cards, newest first. The Assembly sits between two turns: neither is on.
  const { playerEvents, devCards } = G.definition.content;
  for (let i = G.log.length - 1; i >= 0 && !G.assembly; i--) {
    const { about, moment } = G.log[i];
    if (!moment || !about || (moment.kind !== "playerEvent" && moment.kind !== "devCard")) continue;
    if (moment.turn !== G.turn) break;
    const dev = moment.kind === "devCard";
    const owner = dev ? moment.target : about;
    const card = [...playerEvents, ...devCards].find((entry) => entry.id === moment.cardId);
    const tile = dev ? undefined : moment.tileId;
    const home = owner && (tile ?? G.players[owner].settlements[0]);
    if (!owner || !home || !card) continue;
    const cause = `${dev ? "Played by" : "Fate card, drawn by"} ${getPlayerName(G, about)}`;
    add(card.id, { name: card.name, effect: moment.change ?? card.text, cause, owner }, home);
  }
  return scenes;
}

/** A dev build's `?scenes=all`: every scene at once, each in one place, to look them over.
 *  No game could be in this state. */
const showcased = () =>
  import.meta.env.DEV &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("scenes") === "all";

function showcase(G: HegemonyState): CardScene[] {
  const { playerEvents, devCards, yearCards } = G.definition.content;
  const about = (kind: string) => {
    const fate = playerEvents.find((card) => card.id === kind);
    if (fate) return [fate.name, authored(fate.effects[0], fate.text), "Fate card"];
    const yearCard = yearCards.find((card) => card.id === kind);
    if (yearCard) return [yearCard.name, yearly(yearCard), "This year's card"];
    const dev = devCards.find((card) => card.id === kind);
    if (dev) {
      const hit = dev.effect.type === "raid" ? `-${dev.effect.amount} wood` : formatTokenChange(1);
      return [dev.name, hit, "Played by a rival"];
    }
    return kind === "hunger"
      ? ["Hunger", "-2 food a turn, 0 in store: 2 pops leave at turn end", "Short of food"]
      : ["General Strike", "No income for 1 turn", "An Assembly directive"];
  };
  const { tiles, luxuries } = G.board;
  const towns = tiles.flatMap((tile) => tile.settlements.slice(0, 1));
  const cities = towns.filter((town) => town.kind !== "colony");
  const free = tiles.filter((tile) => !tile.settlements.length);
  const used = new Set<string>();
  const next = <T>(list: readonly T[], key: (entry: T) => string) => {
    const entry = list.find((candidate) => !used.has(key(candidate)));
    if (entry) used.add(key(entry));
    return entry;
  };
  // The scenes of cities first, so a city is left for them; then every other town's.
  const order = { cities: 0, town: 1, land: 2, sea: 3 };
  return [...SCENE_KINDS]
    .sort((a, b) => order[ROWS[a].reach] - order[ROWS[b].reach])
    .flatMap((kind): CardScene[] => {
      const [name, effect, cause] = about(kind);
      const scene = { kind, ...ROWS[kind], name, effect, cause };
      if (kind === "year-piracy") return [{ ...scene, owner: null, home: null }];
      if (kind === "year-blockade") {
        // The one whose surroundings are least crowded on the Year 9 board.
        const good = luxuries.find((asset) => asset.goodId === "fine-linen") ?? luxuries[0];
        return good ? [{ ...scene, owner: null, home: good.vertexId }] : [];
      }
      if (scene.reach === "land") {
        const tile = next(
          free.filter((t) => t.terrain === BARREN[kind as keyof typeof BARREN]),
          (t) => t.id,
        );
        return tile ? [{ ...scene, owner: null, home: tile.id }] : [];
      }
      const town =
        (scene.reach === "cities" ? next(cities, (t) => t.tileId) : undefined) ??
        next(towns, (t) => t.tileId);
      return town ? [{ ...scene, owner: town.owner, home: town.tileId }] : [];
    });
}
