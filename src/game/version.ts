/**
 * Runtime compatibility contract for persisted matches.
 *
 * Engine releases may change without invalidating data. State and command schema
 * versions move only when their serialized shapes require migration or rejection.
 */
export const ENGINE_VERSION = "0.1.0";
/** v2 (Phase 4): the board carries the luxury-asset registry and the ruleset the
 *  `economy.luxury` block. Pre-luxury saves are rejected rather than limped along —
 *  their pinned rulesets cannot answer the new happiness questions. */
/** v3 (v2 migration, Step 3): tiles carry slots and a resource type with no printed
 *  amount, and hunger replaces the food-deficit counter on the player. Saves from
 *  `main` are rejected, not migrated. */
/** v4 (v2 migration, Step 4): the building roster is six, the ruleset carries pieces,
 *  the Dole and the move price, and players carry the move and calm flags. v2 commands
 *  add the Dole. Older saves are rejected, not migrated. */
/** v5 (v2 migration, Step 5): happiness is a level derived from the board. Players
 *  hold no happiness and no timed moods; they carry a count of Unrest tokens. Older
 *  saves are rejected, not migrated. */
/** v6 (v2 migration, Step 6): the year deck replaces seasons and the omen; Voice
 *  reads standing Laws. Older saves are rejected, not migrated. */
/** v7 (Step 7): twelve player-card kinds, explicit token verbs, no coupon state.
 *  Command v3 removes card choice and venture stake arguments. */
/** v8 (Step 8): player-only Assembly, Appendix B effects, no veto/replacement choice.
 * Command v4 names the vote payment. Older saves are rejected. */
/** v9 (Step 9): public Ideas, concealed setup picks; command v5 adds pick/buy. */
/** v10 (Step 13): an open Idea draft with no setup-pick store, pending hunger, and log
 *  moments. Command v6 adds the hunger choice. Older saves are rejected. */
/** v11 (Step 17): hunger is settled at turn end, and food may be below zero during
 *  its owner's turn. A v10 save can hold a hunger pick taken at income, so older
 *  saves are rejected. Commands are unchanged. */
/** v12 (Step 18): pops on the move count for happiness, the titles and the vote, and
 *  no stock but food goes below zero. A v11 recording replays differently, so older
 *  saves are rejected. Commands are unchanged. */
/** v13 (code health, single sources): the ruleset carries the Idea price and purchase
 *  limit, the revolt's slave share and the Assembly tie rule. Older pinned rulesets
 *  cannot answer them, so older saves are rejected. Commands are unchanged. */
/** v14 (code health, typed Laws): every Law effect is typed data, no Law is a named
 *  rule flag, a Law card carries no `tradeOff`, and the Port's luxury claim is a
 *  building flag. Older pinned content holds rule flags nothing reads and no claim
 *  flag, so older saves are rejected. Commands are unchanged. */
/** v15 (player trade, PR 1): open trade offers on the state, a Ready step in the
 *  Assembly's preparation, and traded pops on the move that name their giver. Command v7
 *  adds the trade commands and Ready. Older saves are rejected. */
/** v16 (player trade, PR 2): the bank is a ruleset switch, off by default, every
 *  settlement makes base food, and the state counts each seat's offers in the trading
 *  window. Older pinned rulesets cannot answer the switches, so older saves are
 *  rejected. Commands are unchanged. */
/** v17 (game settings, engine): base food becomes a base income in every resource, all
 *  zero by default, and the ruleset carries the game's length in years. Older pinned
 *  rulesets carry `baseFood` and no length, so older saves are rejected. Commands are
 *  unchanged. */
/** v18 (board modes, slice 1): the layouts are renamed, `shuffled` to `continental` and
 *  `classic` to `scenario`. Older saves name a layout this engine no longer reads, so
 *  they are rejected, not aliased. Commands are unchanged. */
/** v19 (board modes, slice 2): the `archipelago` layout, and the ruleset's placement block
 *  carries the sea reach. Older pinned rulesets cannot answer it, so older saves are
 *  rejected. Commands are unchanged. */
/** v20 (board modes, Q81): Silphium makes seven luxury goods, and an Archipelago board
 *  deals the oracle onto an island. The same seed lays a different board and seats the
 *  goods elsewhere, so older saves are rejected. Commands are unchanged. */
/** v21 (development deck, slice 1): the deck replaces Ventures. The state carries the
 *  deck's pile, discards and hands and the once-a-turn card flags, the ruleset the card's
 *  price for the venture stake, and the content the cards for the expedition tables.
 *  Command v8 drops the venture and adds buying and playing a card. The same seed deals
 *  the deck after every older shuffle, but older saves are rejected, not migrated. */
/** v22 (development deck, slice 2): the free card at +3 and a riot's card. The ruleset
 *  carries both switches and the free card's level, and a pending riot carries the pops
 *  still to answer once its die is cast. Command v9 adds the answer, pop or card. Older
 *  saves are rejected, not migrated. */
/** v23 (agency package, optional event pops): a seat may decline a pop card to the bottom
 *  of the player deck. The ruleset carries the switch, and command v10 adds the decline
 *  to resolving an event. Older saves are rejected, not migrated. */
/** v24 (agency package, kept Laws): repeals are voted first, and a Law still blocked at
 *  its turn is kept by its seat. The state carries each seat's kept Law and the ruleset
 *  the switch. Proposing takes the same command, now for a blocked or a kept Law too, so
 *  commands are unchanged. Older saves are rejected, not migrated. */
/** v25 (agency package, the Port rule): a good counts only while its holder has a Port
 *  beside it, and goes back to the board when the last one falls. The ruleset carries the
 *  switch, so older pinned rulesets cannot answer it. Building a Port takes the same
 *  command, now beside a claimed good too, so commands are unchanged. Older saves are
 *  rejected, not migrated. */
/** v26 (development deck, slice 3): held cards trade. A trade bundle carries a number of
 *  cards and a seat's places the cards it picked, so open offers carry both. Command v11
 *  carries them in the trade commands. Older saves are rejected, not migrated. */
/** v27 (agency package, per-turn caps): the Dole, calm, the ladder and growing are capped
 *  per turn by the ruleset, so a seat counts its uses of each instead of holding the
 *  once-a-turn calm and ladder flags, and Guild Charter scales the growth cap. Each use is
 *  the same one-unit command, so commands are unchanged. Older saves are rejected, not
 *  migrated. */
/** v28 (board modes, shared colonies): a tile holds one settlement unless the board's
 *  patch lets two rivals' colonies share it, which only Continental's does. The same
 *  recipe on another board plays differently, so older saves are rejected, not migrated.
 *  Commands are unchanged. */
/** v29 (agency package, year forecast): next year's card is public, and a game longer
 *  than the deck shuffles the spent years back in a year earlier, so the next card can
 *  show. Such a v28 recording replays differently, so older saves are rejected. Commands
 *  are unchanged. */
/** v30 (trade deals): a trade may carry yearly lines and lent goods, which leave a
 *  standing deal on the state; seats settle deals at their own income, and a lent good
 *  counts for its borrower. Command v12 carries the new terms and adds ending a deal and
 *  answering a short payment. Older saves are rejected, not migrated. */
/** v31 (trade deals, payments wait): a seat took its partner's yearly line before the
 *  partner had paid it, so a cancelled or ended deal could leave stock that came from
 *  nowhere. A payment now waits on the deal until its receiver's income, and a deal
 *  carries what waits and each seat's latest settlement. Commands are unchanged. Older
 *  saves are rejected, not migrated. */
/** v32 (a thing pays once a year): a luxury good carries the year it last counted toward
 *  a free card, and traded pops on the move carry the year they worked for their giver.
 *  The ruleset carries the realm count's weights, which break a tie on victory cards in
 *  place of happiness. Commands are unchanged. Older saves are rejected, not migrated. */
/** v33 (random streams): the dice and each deck that reshuffles (years, player events,
 *  development cards, each politician) draw from their own stream, so `rng` is a record
 *  of streams in place of one number. The same seed lays the same board and deals the
 *  same opening decks, and plays differently from the first reshuffle on. Commands are
 *  unchanged. Older saves are rejected, not migrated. */
export const STATE_SCHEMA_VERSION = 33;
export const COMMAND_SCHEMA_VERSION = 12;

/** v3: a save and a script park one bot stream a seat in `botRngState`, in place of one
 *  shared number. A v2 file holds an older state, so it is rejected. */
export const SAVE_FORMAT_VERSION = 3;
export const SCRIPT_FORMAT_VERSION = 3;

export const CURRENT_RECIPE_VERSIONS = Object.freeze({
  engineVersion: ENGINE_VERSION,
  stateSchemaVersion: STATE_SCHEMA_VERSION,
  commandSchemaVersion: COMMAND_SCHEMA_VERSION,
});

export interface RecipeVersions {
  engineVersion: string;
  stateSchemaVersion: number;
  commandSchemaVersion: number;
}

export class UnsupportedVersionError extends Error {
  readonly name = "UnsupportedVersionError";

  constructor(
    readonly subject: string,
    readonly received: unknown,
    readonly supported: string | number,
  ) {
    super(`unsupported ${subject} version ${String(received)}; this engine supports ${supported}`);
  }
}

export function assertCurrentRecipeVersions(
  recipe: Partial<RecipeVersions>,
  subject: string,
): void {
  if (recipe.stateSchemaVersion !== STATE_SCHEMA_VERSION) {
    throw new UnsupportedVersionError(
      `${subject} state schema`,
      recipe.stateSchemaVersion,
      STATE_SCHEMA_VERSION,
    );
  }
  if (recipe.commandSchemaVersion !== COMMAND_SCHEMA_VERSION) {
    throw new UnsupportedVersionError(
      `${subject} command schema`,
      recipe.commandSchemaVersion,
      COMMAND_SCHEMA_VERSION,
    );
  }
}
