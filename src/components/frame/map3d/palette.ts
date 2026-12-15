import type { PlayerId, Terrain } from "../../../game/types";
import { PLAYER_GLAZES } from "../../../ui/playerGlazes";

/**
 * The living map's fired colours, as three.js takes them. The scene is art, like the
 * icons, so its values live here rather than in the token table; the sea, the ink and
 * the ochre are the tokens' own (--sea, --sea-lit, --sea-deep, --ink, --ochre).
 */

/** Each terrain's glaze; a tile is drawn part of the way from its glaze to bone
 *  (`landColour`), under its ground pattern. */
const GLAZE: Record<Terrain, number> = {
  plains: 0xd8be73,
  forest: 0x75824a,
  hill: 0xc08243,
  mountain: 0xa8a290,
  oracle: 0xede4cd,
};
export const BONE = 0xe2d4b6;

/** Mix two colours channel by channel, as the prototype does. */
export function mix(a: number, b: number, k: number) {
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const x = (a >> shift) & 255;
    const y = (b >> shift) & 255;
    out |= Math.round(x + (y - x) * k) << shift;
  }
  return out;
}

/** The land's own colour, unsettled: its glaze drawn toward bone, enough to sit together,
 *  not so much that plains, hills and mountains are one tan. */
export const landColour = (terrain: Terrain) => mix(GLAZE[terrain], BONE, 0.34);
export const INK = 0x241910;
export const OCHRE = 0xd98a35;
/** The pick's frame, and the Realm drawer's own tiles': a bright white gold that
 *  breathes toward a deeper gold (still under reduced motion), between ink keylines so
 *  it reads on the palest land as well as on a realm's paint. */
export const FRAME = { bright: 0xfff4cf, deep: 0xf0ae2c };
export const VASE_BLACK = 0x181210;
/** A ship's dashed route over the water. */
export const ROUTE = 0xfff8e7;
/** The Oracle's vapour. */
export const VAPOUR = 0xf6f1e6;
/** Smoke from a town's hearths, and from a riot. */
export const SMOKE = {
  hearth: 0xe6ddcc,
  riot: 0x3f3832,
  fire: 0x2f2a27,
  pyre: 0x5c6148,
  ash: 0x4a4541,
};
/** What a drought washes the grain with. */
export const PARCHED_GRAIN = 0xa8876a;
/** What a wildfire washes the trees with. */
export const CHARRED = 0x5c4a3e;
/** A trade ship's dotted route. */
export const TRADE_ROUTE = 0xf2d28a;

export const SEA = {
  lit: 0x2e8a9a,
  /** The shelf round the land, between the shallows and the lit sea. */
  shelf: 0x3d9aa0,
  sea: 0x206e7c,
  deep: 0x17505c,
  shallow: 0x68b0aa,
  foam: 0xf4ecd8,
  /** The dark joint between the tiles. */
  grout: 0x123b44,
};

/** What the ground's patterns lean toward, over each terrain's own colour. */
export const GROUND = {
  sand: 0xecd9ab,
  /** Plains in a drought. */
  parched: 0xd8b472,
  /** Forests after a wildfire, and the water in a flooded mountain. */
  ash: 0x4a4038,
  flood: 0x3f7f88,
};

/** The sky's light from above and off the land, and the tone ramp's three steps. Sky
 *  and sun together give a flat lit top 0.960, 0.905, 0.798 of its colour, so lit land
 *  keeps its colours; the sky's grey sets how a shadow reads. The owner picked this soft
 *  light over a cool and a dusk one (2026-12-10). */
export const LIGHT = {
  sky: [0.5, 0.5, 0.5],
  ground: [0.36, 0.3, 0.24],
  ramp: [128, 190, 255],
} as const;
/** A cloud in that sun and out of it: the land's warm light, and the sea's cool air. */
export const CLOUD = { lit: [1.0, 0.972, 0.91], dim: [0.6, 0.71, 0.76] } as const;
export const LIT_TOP = [0.96, 0.905, 0.798] as const;

/** The Painted bronze materials at their middle stops, plus quiet ground tones for
 *  the terrain. */
export const MATERIAL = {
  marble: 0xf3e8cd,
  stone: 0xb9b09a,
  rock: 0x9c8b6e,
  crag: 0xa49b86,
  quarry: 0xd2c9b3,
  clay: 0xc08243,
  clayDark: 0x9a5a30,
  clayLight: 0xd59865,
  bronze: 0xc49245,
  timber: 0xc19a61,
  bark: 0x8f5e35,
  door: 0x3a2a1e,
  linen: 0xe3d4ad,
  /** An offering bearer's robe. */
  ochre: 0xb59a70,
  skin: 0xc38d5e,
  leaf: 0x7d8f51,
  leafSoft: 0x74844e,
  leafDark: 0x56663b,
  wheat: 0xd8be73,
  stubble: 0xc2a96f,
  earth: 0x8a6a48,
  grainBase: 0x9f7937,
  grainStem: 0xc5a34e,
  grainLeaf: 0xd4b45f,
  grainHead: 0xf0d891,
  grainGold: 0xe1c473,
  townSoil: 0xb9a37a,
  pathSoil: 0xcdbc97,
  gold: 0xd8b45e,
  rat: 0x41342b,
  cloak: 0x4b2f2a,
  rag: 0x8a6a52,
  garland: 0x6f8f3c,
  blossom: 0xc8452f,
  shroud: 0xd9d0bd,
  crow: 0x1f1a18,
  char: 0x2e241d,
  /** A pirate's hull and sail. */
  pitch: 0x3a2a20,
  sable: 0x1d1713,
  /** Tinted per instance with the owner's glaze. */
  owner: 0xffffff,
};

/** What glows: a flame, which the sun does not shade. A fire's is redder than a torch's. */
export const GLOW = { flame: 0xe8ad50, flameCore: 0xfff0b0, ember: 0xe2571c, emberCore: 0xffb52e };

export type MaterialName = keyof typeof MATERIAL | keyof typeof GLOW;

/** A seat's glaze, as a number. */
export const glazeOf = (owner: PlayerId) => parseInt(PLAYER_GLAZES[owner].color.slice(1), 16);
