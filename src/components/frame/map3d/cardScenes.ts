import { getActiveEffects } from "../../../game/activeEffects";
import { PLAYER_IDS } from "../../../game/data";
import type { HegemonyState, PlayerId } from "../../../game/types";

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
  /** Its chip's icon: what the card gives or takes. */
  icon: string;
  /** What the tiles it touches show, said. */
  says: string;
};

const ROWS = {
  // Fate cards: the drawer's capital, or the town its pop went to.
  "player-good-stores": { reach: "town", icon: "resources/food", says: "carts bring in grain" },
  "player-timber": { reach: "town", icon: "resources/wood", says: "carts bring in timber" },
  "player-shipment": { reach: "town", icon: "resources/stone", says: "carts bring in stone" },
  "player-profit": { reach: "town", icon: "resources/gold", says: "a merchant's carts come home" },
  "player-patronage": { reach: "town", icon: "resources/influence", says: "a statue goes up" },
  "player-free-settlers": { reach: "town", icon: "pops/freemen", says: "settlers arrive" },
  "player-captured-laborers": { reach: "town", icon: "pops/slaves", says: "captives are led in" },
  "player-rats": { reach: "town", icon: "resources/food", says: "rats swarm the town" },
  "player-bandits": { reach: "town", icon: "resources/gold", says: "bandits on the roads" },
  "player-fire": { reach: "town", icon: "resources/wood", says: "its timber yard burns" },
  "player-local-unrest": { reach: "town", icon: "unrest/unrest", says: "a crowd is up in arms" },
  "player-public-calm": { reach: "town", icon: "unrest/calm-verb", says: "doves over the town" },
  // Development cards played on a rival: its capital.
  raiders: { reach: "town", icon: "resources/stockpile", says: "raiders are in the town" },
  agitators: { reach: "town", icon: "unrest/unrest", says: "agitators raise a crowd" },
  // Year cards.
  "year-drought": { reach: "land", icon: "resources/food", says: "parched, growing no food" },
  "year-wildfire": { reach: "land", icon: "resources/wood", says: "burnt, yielding no wood" },
  "year-silent-mines": {
    reach: "land",
    icon: "resources/stone",
    says: "flooded, yielding no stone",
  },
  "year-piracy": { reach: "sea", icon: "resources/gold", says: "pirates off the coast" },
  "year-blockade": { reach: "sea", icon: "resources/luxury", says: "blockaded" },
  "year-ostracism": {
    reach: "cities",
    icon: "resources/influence",
    says: "potsherds are cast in the agora",
  },
  "year-plague": { reach: "cities", icon: "unrest/unrest", says: "pyres burn for the plague" },
  "year-festival": { reach: "cities", icon: "unrest/calm", says: "garlands up for the festival" },
  // What a realm is going through.
  hunger: { reach: "cities", icon: "unrest/starvation", says: "its stores are empty" },
  strike: { reach: "cities", icon: "assembly/directive", says: "its people are on strike" },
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
  /** The seat it concerns, or null: everyone. */
  owner: PlayerId | null;
  /** The town it plays in, by its tile; null for the rest. */
  home: string | null;
};

const isKind = (id: string): id is SceneKind => Object.hasOwn(ROWS, id);

/** The scenes on the map now. */
export function cardScenes(G: HegemonyState): CardScene[] {
  const scenes: CardScene[] = [];
  const add = (id: string, name: string, owner: PlayerId | null, home: string | null = null) => {
    if (isKind(id)) scenes.push({ kind: id, ...ROWS[id], name, owner, home });
  };
  if (G.phase !== "gameplay") return scenes;
  if (G.activeYearCard) add(G.activeYearCard.id, G.activeYearCard.name, null);

  for (const owner of PLAYER_IDS) {
    for (const effect of getActiveEffects(G, owner)) {
      if (effect.kind === "incomeSuppression") add("strike", effect.source.label, owner);
      // Only once its stores will not see it through its next income: a granary merely
      // draining is most realms, most of the time.
      if (effect.kind === "hunger" && effect.duration.remaining === 0)
        add("hunger", effect.source.label, owner);
    }
  }

  // This turn's cards, newest first. The Assembly sits between two turns: neither is on.
  const { playerEvents, devCards } = G.definition.content;
  for (let i = G.log.length - 1; i >= 0 && !G.assembly; i--) {
    const { about, moment } = G.log[i];
    if (!moment || !about || (moment.kind !== "playerEvent" && moment.kind !== "devCard")) continue;
    if (moment.turn !== G.turn) break;
    const owner = moment.kind === "devCard" ? moment.target : about;
    const card = [...playerEvents, ...devCards].find((entry) => entry.id === moment.cardId);
    const tile = moment.kind === "playerEvent" ? moment.tileId : undefined;
    const home = owner && (tile ?? G.players[owner].settlements[0]);
    if (owner && home && card) add(card.id, card.name, owner, home);
  }
  return scenes;
}
