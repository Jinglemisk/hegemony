import type { GlyphId } from "./glyphs";

/**
 * The game's icon art, by `family/concept` path.
 *
 * Two sets, one rule (docs/reference/frontend-presentation.md, "Icons"):
 * - `painted/` is the house set. Every thing the game shows — a resource, a class, a
 *   place, a building, a state, an event — is one small realistic painting, drawn at
 *   every size and on the map. Each file is 256 px with a soft dark rim baked in, so
 *   it only ever scales down.
 * - `symbols/` holds a one-colour shape for the concepts that sit on a button of their
 *   own (sidebar, tabs, map modes, action buttons, menu rows). A symbol is a mask: the
 *   button's ink is its colour.
 */
const PAINTED = import.meta.glob("../../../assets/icons/painted/**/*.webp", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

const SYMBOLS = import.meta.glob("../../../assets/icons/symbols/**/*.png", {
  eager: true,
  query: "?url",
  import: "default",
}) as Record<string, string>;

/** The painting for a `family/concept` path. */
export function rasterIcon(path: string): string | undefined {
  return PAINTED[`../../../assets/icons/painted/${path}.webp`];
}

/** The one-colour shape for a path, where the concept has one: a button's own icon. */
export function symbolIcon(path: string): string | undefined {
  return SYMBOLS[`../../../assets/icons/symbols/${path}.png`];
}

/** Every path the symbol set covers, for the tests. */
export const SYMBOL_PATHS: readonly string[] = Object.keys(SYMBOLS).map((file) =>
  file.slice("../../../assets/icons/symbols/".length, -".png".length),
);

/* The glyph set's pictures: `<Icon glyph>` draws the raster named here and falls back
   to its line drawing only where no entry exists (a caret, a plus). The glyph set folds
   some ideas together on purpose (forest is the wood tree); those keep one picture. */
const GLYPH_RASTERS: Partial<Record<GlyphId, string | undefined>> = {
  wood: rasterIcon("resources/wood"),
  stone: rasterIcon("resources/stone"),
  gold: rasterIcon("resources/gold"),
  food: rasterIcon("resources/food"),
  influence: rasterIcon("resources/influence"),
  happiness: rasterIcon("resources/happiness"),
  unhappiness: rasterIcon("resources/unhappiness"),
  stockpile: rasterIcon("resources/stockpile"),
  luxury: rasterIcon("resources/luxury"),

  citizens: rasterIcon("pops/citizens"),
  freemen: rasterIcon("pops/freemen"),
  slaves: rasterIcon("pops/slaves"),
  promote: rasterIcon("pops/promote"),
  demote: rasterIcon("pops/demote"),
  crowd: rasterIcon("pops/crowd"),
  popGain: rasterIcon("pops/pop-gain"),
  popLoss: rasterIcon("pops/pop-loss"),
  // Grow adds a pop; the owner approved the one picture for both.
  grow: rasterIcon("pops/pop-gain"),
  move: rasterIcon("pops/move"),

  capital: rasterIcon("settlements/capital"),
  city: rasterIcon("settlements/city"),
  colony: rasterIcon("settlements/colony"),
  found: rasterIcon("settlements/found"),
  upgrade: rasterIcon("settlements/upgrade"),

  marketplace: rasterIcon("buildings/marketplace"),
  temple: rasterIcon("buildings/temple"),
  granary: rasterIcon("buildings/granary"),
  forum: rasterIcon("buildings/forum"),
  estate: rasterIcon("buildings/estate"),
  port: rasterIcon("buildings/port"),
  build: rasterIcon("buildings/build"),
  ruin: rasterIcon("buildings/ruin"),

  plains: rasterIcon("terrain/plains"),
  hill: rasterIcon("terrain/hill"),
  mountain: rasterIcon("terrain/mountain"),
  oracle: rasterIcon("terrain/oracle"),

  income: rasterIcon("market/income"),
  suppress: rasterIcon("market/income-suppressed"),
  costUp: rasterIcon("market/cost-up"),
  costDown: rasterIcon("market/cost-down"),

  calm: rasterIcon("unrest/calm-verb"),
  starvation: rasterIcon("unrest/starvation"),
  riot: rasterIcon("unrest/riot"),

  law: rasterIcon("assembly/law"),
  repeal: rasterIcon("assembly/repeal"),
  bribe: rasterIcon("assembly/bribe"),
  voice: rasterIcon("assembly/voice"),
  bema: rasterIcon("assembly/agora"),
  directive: rasterIcon("assembly/directive"),
  stele: rasterIcon("assembly/stele"),
  // One Orator for every politician until each has a portrait.
  demosthenes: rasterIcon("assembly/politician"),
  kleistophenes: rasterIcon("assembly/politician"),
  perdiccas: rasterIcon("assembly/politician"),
  stratokles: rasterIcon("assembly/politician"),

  die: rasterIcon("events/die"),

  laurel: rasterIcon("victory/laurel"),
  chronicle: rasterIcon("chrome/chronicle"),
  codex: rasterIcon("chrome/codex"),
};

export function glyphRaster(glyph: GlyphId): string | undefined {
  return GLYPH_RASTERS[glyph];
}
