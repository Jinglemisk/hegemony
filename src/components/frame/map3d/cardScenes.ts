import type { HegemonyState, PlayerId } from "../../../game/types";

/**
 * What a card in play looks like on the map. A card has a scene by having a row here; a
 * card without one draws nothing. A Fate card's scene stands in its seat's capital until
 * that seat's turn ends, a year card's across the board for its year, so a row says only
 * what to draw: the rest is read from the game.
 *
 * Nothing here imports three.js. `layout.ts` places each scene and `scene.ts` draws it.
 */

type SceneKind = "rats" | "fire" | "drought" | "piracy";

type Row = {
  kind: SceneKind;
  /** The chip's icon: what the card costs. */
  icon: string;
  /** What the tiles it touches show, said. */
  says: string;
};

/** By card id, Fate and year decks alike. */
const CARD_SCENES: Readonly<Record<string, Row>> = {
  "player-rats": { kind: "rats", icon: "resources/food", says: "rats swarm the town" },
  "player-fire": { kind: "fire", icon: "resources/wood", says: "its timber yard burns" },
  "year-drought": { kind: "drought", icon: "unrest/starvation", says: "parched by the drought" },
  "year-piracy": { kind: "piracy", icon: "resources/gold", says: "pirates off the coast" },
};

export type CardScene = Row & {
  cardId: string;
  name: string;
  /** The seat whose capital it stands in, or null: the whole board. */
  owner: PlayerId | null;
  /** That capital's tile. */
  home: string | null;
};

/** The scenes on the map now. */
export function cardScenes(G: HegemonyState): CardScene[] {
  const scenes: CardScene[] = [];
  const year = G.activeYearCard;
  if (year && CARD_SCENES[year.id])
    scenes.push({
      ...CARD_SCENES[year.id],
      cardId: year.id,
      name: year.name,
      owner: null,
      home: null,
    });
  // A turn resolves one Fate card; the log's later lines are the rest of that turn's.
  let i = G.log.length - 1;
  while (i >= 0 && G.log[i].moment?.kind !== "playerEvent") i--;
  const line = G.log[i];
  if (G.phase !== "gameplay" || line?.moment?.kind !== "playerEvent" || !line.about) return scenes;
  // The Assembly sits between two turns, and neither is on.
  const { cardId, turn } = line.moment;
  const home = G.players[line.about].settlements[0];
  const row = CARD_SCENES[cardId];
  if (row && home && turn === G.turn && !G.assembly) {
    const card = G.definition.content.playerEvents.find((entry) => entry.id === cardId);
    scenes.push({ ...row, cardId, name: card?.name ?? cardId, owner: line.about, home });
  }
  return scenes;
}
