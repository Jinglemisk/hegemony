import { produce } from "immer";
import { mulberry32 } from "../game/core/rng";
import { enumerateLegalCommands, transition } from "../game/legalMoves";
import type { GameCommand } from "../game/legalMoves";
import type { HegemonyState, HexTile, PlayerId } from "../game/types";
import { devCardOf } from "../game/devCards";
import { allocateEntityId } from "../game/entity";
import { areNeighbours, hexDistance } from "../game/mapTopology";
import { nextSeat, seatsOf } from "../game/seats";
import { happinessLevel } from "../game/happiness";
import { ideaDraftOrder } from "../game/ideas";
import { calculateIncome } from "../game/economy/income";
import { lastYear } from "../game/year";
import { getOwnedSettlement, isCapital } from "../game/core/query";
import { totalPops } from "../game/core/pops";
import { settlementCapacity } from "../game/settlement";
import { STATE_SCHEMA_VERSION } from "../game/version";
import { choosePlacement } from "../sim/policies";
import { createSeatRngs, deriveBotSeed } from "../sim/rng";
import { botsToYear } from "./botsToYear";
import lateGameJson from "./late-game.json?raw";

/**
 * The DEV scenes: `?dev=<key>` shortcuts to Step 13's moments and the Assembly for the gate
 * script and the browser checks. The controller reads them only under
 * `import.meta.env.DEV`, so a production build carries none of this module.
 *
 * `?dev=draft` (the last seat choosing in the Idea draft), `?dev=draft-done` (the draft read
 * back after its last pick), `?dev=hunger` (the second seat's hunger card at End turn),
 * `?dev=hunger-short` (its turn, two short), `?dev=toasts` (a rival's hunger and purchase,
 * toasted to the third seat) and `?dev=ideas` (the third seat's purchase list after that
 * rival bought). Part B's: `?dev=year` (Year II's card, Plague, before the Assembly),
 * `?dev=year-back` (its back, held), `?dev=year-term` (Year III's card, Drought),
 * `?dev=riot-confirm` and `?dev=revolt-confirm` (End turn's confirm at each line),
 * `?dev=riot` (the riot sheet), `?dev=riot-result` (a riot rolled on 1, a Temple and a pop
 * lost), `?dev=riot-cards` (a riot rolled on
 * two pops, the seat holding two development cards), `?dev=revolt` (the revolt card),
 * `?dev=rival-unrest` (a rival's riot and another's revolt, toasted), `?dev=threat` (a rival
 * holding three titles, with the title toasts), the game's end as each table sees it:
 * `?dev=race` and `?dev=age-end` (people at every seat), `?dev=victory` and `?dev=defeat`
 * (one person against bots, on the Year 9 board; the camera's move wants a drawn map, so
 * see it by ending the turn under `?dev=threat`), `?dev=turn-notice` (the turn notice), `?dev=alarms` (a rival one title short,
 * and the seat with gold and stone for a Port), `?dev=assembly-ballot`, `-vote` and
 * `-rises` (the fourth sitting's ballot), `?dev=trade` (the seat holding wood to offer,
 * each rival holding stone), `?dev=trade-cards` (every seat holding a Caravan and a
 * Raiders to trade) and `?dev=assembly-trade` (the first sitting's preparation,
 * every seat sealed and none Ready). `?dev=cards`: the seat at the development deck,
 * with gold for a card, a Caravan held from an earlier turn and a Foraging on top of the
 * pile. `?dev=fate-pop`: the second seat's Free Settlers, to place or decline. For the
 * board: `?dev=mid-game` and `?dev=late-game` (the sim's master bots play
 * every seat to the start of Year 6 or Year 9; Year 9 is a stored board, seed 42), and
 * `?dev=shared-tiles` (two neighbouring tiles near the centre, each shared by two rivals'
 * colonies, as Continental allows: their plates stand side by side close in).
 * `?dev=deals`: on the Year 9 board, Damon's two standing deals, a yearly swap with Nikos
 * and Theron's Pearls on loan; `?dev=deal-short` two years on, with Nikos's short payment
 * waiting on Damon's answer. On any of them `&card=` puts cards in play (see `withCards`).
 */

/** What a scene asks of the board's first render, beside its state. */
export type DevShell = {
  draftSummary?: boolean;
  ideasOpen?: boolean;
  toastReplayFrom?: number;
  /** Show the current year's card as if it had just turned; hold its back. */
  yearReveal?: boolean;
  yearBack?: boolean;
  endTurnConfirm?: boolean;
  /** Open the hunger card as if End turn had just been held. */
  hungerAsk?: boolean;
  riotResult?: boolean;
  turnNotice?: boolean;
  /** Read the seat's own moments (the revolt card) from this log index. */
  momentsFrom?: number;
  /** Toast title changes since this state, with the threat panel open. */
  titlesFrom?: HegemonyState;
  viewer?: PlayerId | null;
  /** The seats people play here, the bots taking the rest. */
  humans?: PlayerId[];
};

export type DevScene = { G: HegemonyState; shell?: DevShell };

/** Each plays real commands from a quick start; `?dev=hunger` and `?dev=toasts` also empty
 *  one seat's granary. */
export const DEV_SCENES: Record<string, (G: HegemonyState) => DevScene> = {
  draft: (G) => {
    // Every seat but the last takes its Idea by the bots' scorer.
    const rngs = createSeatRngs(deriveBotSeed(G.seed), seatsOf(G));
    while (G.phase === "setupIdeas" && G.currentPlayer !== ideaDraftOrder(G).at(-1))
      G = apply(
        G,
        choosePlacement(G, enumerateLegalCommands(G, G.currentPlayer), rngs[G.currentPlayer]),
      );
    return { G };
  },
  "draft-done": (G) => ({ G, shell: { draftSummary: true } }),
  hunger: (G) => ({ G: clearFate(starveNextSeat(G)), shell: { hungerAsk: true } }),
  "hunger-short": (G) => ({ G: clearFate(starveNextSeat(G)) }),
  toasts: (G) => {
    const start = starveNextSeat(G);
    return { G: rivalHungerAndPurchase(start), shell: { toastReplayFrom: start.log.length } };
  },
  ideas: (G) => {
    const seat = rivalHungerAndPurchase(starveNextSeat(G));
    const scene = produce(seat, (draft) => {
      draft.players[draft.currentPlayer].resources.influence = 9;
    });
    return { G: scene, shell: { ideasOpen: true } };
  },
  year: (G) => ({ G: toNextYear(G, "year-plague"), shell: { yearReveal: true } }),
  "year-back": (G) => ({
    G: toNextYear(G, "year-plague"),
    shell: { yearReveal: true, yearBack: true },
  }),
  "year-term": (G) => ({
    G: toNextYear(playOutAssembly(toNextYear(G, "year-plague")), "year-drought"),
    shell: { yearReveal: true },
  }),
  "riot-confirm": (G) => ({
    G: atLevel(clearFate(G), G.ruleset.economy.unrest.riotThreshold),
    shell: { endTurnConfirm: true },
  }),
  "revolt-confirm": (G) => ({
    G: atLevel(clearFate(G), G.ruleset.economy.unrest.revoltThreshold),
    shell: { endTurnConfirm: true },
  }),
  riot: (G) => ({
    G: apply(atLevel(clearFate(G), G.ruleset.economy.unrest.riotThreshold), END_TURN),
  }),
  "riot-result": (G) => {
    const seat = G.currentPlayer;
    // The die lands on 1, the mob torches the works: the capital's Temple and a pop.
    const built = produce(clearFate(G), (draft) => {
      getOwnedSettlement(draft, draft.players[seat].settlements[0], seat)?.buildings.push("temple");
    });
    const rioting = landOn(
      apply(atLevel(built, G.ruleset.economy.unrest.riotThreshold), END_TURN),
      1,
    );
    return {
      G: apply(rioting, { type: "resolveRiot" }),
      shell: { riotResult: true, viewer: seat },
    };
  },
  "riot-cards": (G) => {
    const seat = G.currentPlayer;
    const held = produce(clearFate(G), (draft) => {
      for (const cardId of ["caravan", "settlers"]) {
        const index = draft.devDrawPile.findIndex((id) => id.startsWith(`${cardId}#`));
        draft.devHands[seat].push({ id: draft.devDrawPile.splice(index, 1)[0], turn: 0 });
      }
    });
    // The die lands on 2, Revolt spreads: two pops.
    const rioting = landOn(
      apply(atLevel(held, G.ruleset.economy.unrest.riotThreshold), END_TURN),
      2,
    );
    return { G: apply(rioting, { type: "resolveRiot" }), shell: { viewer: seat } };
  },
  revolt: (G) => {
    const start = atLevel(clearFate(G), G.ruleset.economy.unrest.revoltThreshold);
    return {
      G: apply(start, END_TURN),
      shell: { viewer: start.currentPlayer, momentsFrom: start.log.length },
    };
  },
  "rival-unrest": (G) => {
    const { riotThreshold, revoltThreshold } = G.ruleset.economy.unrest;
    const riot = apply(atLevel(clearFate(G), riotThreshold), END_TURN);
    const next = apply(riot, { type: "resolveRiot" });
    return {
      G: clearFate(apply(atLevel(clearFate(next), revoltThreshold), END_TURN)),
      shell: { toastReplayFrom: riot.log.length },
    };
  },
  threat: (G) => ({
    G: threaten(clearFate(G), nextSeat(G, G.currentPlayer)),
    shell: { titlesFrom: G },
  }),
  alarms: (G) => {
    const seat = G.currentPlayer;
    const rival = nextSeat(G, seat);
    const scene = produce(threaten(clearFate(G), rival), (draft) => {
      draft.players[rival].resources.gold = 0;
      Object.assign(draft.players[seat].resources, { gold: 9, stone: 9 });
    });
    return { G: scene };
  },
  race: (G) => ({
    G: endCurrentTurn(threaten(G, nextSeat(G, G.currentPlayer))),
    shell: { viewer: G.currentPlayer },
  }),
  victory: (G) => {
    const end = wonByNextSeat(G);
    return { G: end, shell: { viewer: end.winner, humans: [end.winner!] } };
  },
  defeat: (G) => {
    const end = wonByNextSeat(G);
    const loser = nextSeat(end, end.winner!);
    return { G: end, shell: { viewer: loser, humans: [loser] } };
  },
  "age-end": (G) => {
    let last = produce(storedLateGame(G) ?? G, (draft) => {
      draft.year = lastYear(draft);
    });
    for (let guard = 0; last.phase === "gameplay" && guard < 8; guard++)
      last = endCurrentTurn(last);
    return { G: last, shell: { viewer: last.winner } };
  },
  "turn-notice": (G) => ({ G, shell: { turnNotice: true } }),
  // The fourth sitting, its proposals sealed: the ballot read, one item voted but for
  // its last seat, and the house risen.
  "assembly-ballot": (G) => ({ G: sealProposals(G) }),
  "assembly-vote": (G) => ({ G: castVotes(sealProposals(G), 1) }),
  "assembly-rises": (G) => ({ G: castVotes(sealProposals(G), 0) }),
  // The first sitting, its first seat holding a Law kept at the one before.
  "assembly-kept": (G) => ({
    G: produce(fastForwardToAssembly(G), (draft) => {
      draft.keptLaws[draft.currentPlayer] = draft.politicianDecks.perdiccas.shift()!;
    }),
  }),
  // The first sitting, Tenant Rights in its tenure and Sacred Fields on top of
  // Demosthenes's deck: a draw blocked when drawn, which the seat may still seal.
  "assembly-blocked": (G) => ({
    G: produce(fastForwardToAssembly(G), (draft) => {
      const deck = draft.politicianDecks.demosthenes.filter(
        (id) => id !== "tenant-rights" && id !== "sacred-fields",
      );
      draft.politicianDecks.demosthenes = ["sacred-fields", ...deck];
      draft.players[draft.currentPlayer].resources.influence = 2;
      draft.activeLaws.push({
        cardId: "tenant-rights",
        author: nextSeat(draft, draft.currentPlayer),
        enactedYear: draft.year,
        order: draft.lawOrder++,
      });
    }),
  }),
  "assembly-trade": (G) => {
    let sitting = fastForwardToAssembly(G);
    for (
      let guard = 0;
      guard < 8 && !sitting.assembly?.proposalDone[sitting.currentPlayer];
      guard++
    )
      sitting = apply(sitting, { type: "assemblyPass" });
    return { G: sitting };
  },
  trade: (G) => ({
    G: produce(clearFate(G), (draft) => {
      for (const seat of seatsOf(G)) {
        const mine = seat === draft.currentPlayer;
        Object.assign(draft.players[seat].resources, { wood: mine ? 8 : 0, stone: mine ? 0 : 4 });
      }
    }),
  }),
  // `?dev=trade` with a Caravan and a Raiders in every hand, from an earlier turn.
  "trade-cards": (G) => ({
    G: produce(clearFate(G), (draft) => {
      for (const seat of seatsOf(G)) {
        for (const cardId of ["caravan", "raiders"]) {
          const index = draft.devDrawPile.findIndex((id) => id.startsWith(`${cardId}#`));
          if (index >= 0)
            draft.devHands[seat].push({
              id: draft.devDrawPile.splice(index, 1)[0],
              turn: draft.turn - 1,
            });
        }
      }
    }),
  }),
  cards: (G) => ({
    G: produce(clearFate(G), (draft) => {
      const seat = draft.currentPlayer;
      const take = (cardId: string) =>
        draft.devDrawPile.splice(
          draft.devDrawPile.findIndex((id) => id.startsWith(`${cardId}#`)),
          1,
        )[0];
      draft.players[seat].resources.gold = Math.max(draft.players[seat].resources.gold, 6);
      draft.devHands[seat].push({ id: take("caravan"), turn: draft.turn - 1 });
      draft.devDrawPile.unshift(take("foraging"));
    }),
  }),
  // Five cards in hand (a yield pays on the draw, so none of those), one bought this
  // turn: the tray at its fullest.
  "full-hand": (G) => ({
    G: produce(clearFate(G), (draft) => {
      const seat = draft.currentPlayer;
      const held = draft.devDrawPile.filter((id) => devCardOf(G, id)?.kind !== "yield").slice(0, 5);
      draft.devDrawPile = draft.devDrawPile.filter((id) => !held.includes(id));
      for (const [index, id] of held.entries())
        draft.devHands[seat].push({ id, turn: index === 4 ? draft.turn : draft.turn - 1 });
    }),
  }),
  // The next seat draws Free Settlers at its income: place the freeman, or decline.
  "fate-pop": (G) => ({
    G: endCurrentTurn(
      produce(clearFate(G), (draft) => {
        const index = draft.playerDrawPile.findIndex((c) => c.id === "player-free-settlers");
        draft.playerDrawPile.unshift(...draft.playerDrawPile.splice(index, 1));
      }),
    ),
  }),
  "mid-game": (G) => ({ G: botsToYear(G, 6) }),
  "shared-tiles": (G) => ({ G: shareTwoTiles(clearFate(G)) }),
  "late-game": (G) => ({ G: storedLateGame(G) ?? botsToYear(G, 9) }),
  deals: (G) => ({ G: standingDeals(G) }),
  "deal-short": (G) => ({ G: shortPayment(standingDeals(G)) }),
};

/** The race won on the Year 9 board, by the seat after the one playing. */
function wonByNextSeat(G: HegemonyState): HegemonyState {
  const board = clearFate(storedLateGame(G) ?? G);
  return endCurrentTurn(threaten(board, nextSeat(board, board.currentPlayer)));
}

/** On the Year 9 board, Damon's two standing deals: 3 stone a year to Nikos for 2 food
 *  a year, and Theron's Pearls on loan for 2 influence a year. Made by real offers. */
function standingDeals(initial: HegemonyState): HegemonyState {
  const board = storedLateGame(initial);
  if (!board) return initial;
  let G = produce(clearFate(board), (draft) => {
    Object.assign(draft.players["1"].resources, { food: 6, wood: 3 });
    Object.assign(draft.players["0"].resources, { food: 4, gold: 3 });
  });
  const none = { citizens: 0, freemen: 0, slaves: 0 };
  const side = (more: object) => ({ resources: {}, goods: [], pops: none, cards: 0, ...more });
  const deal = (partner: PlayerId, give: object, get: object) => {
    G = applyAs(G, "0", {
      type: "tradeOffer",
      to: [partner],
      terms: { give: side(give), get: side(get) },
      places: {},
    });
    const offerId = G.offers.at(-1)?.id ?? "";
    G = applyAs(G, partner, {
      type: "tradeAnswer",
      offerId,
      answer: { kind: "accept", places: {} },
    });
  };
  deal("1", { yearly: { stone: 3 } }, { yearly: { food: 2 } });
  const pearls = G.board.luxuries.find((asset) => asset.owner === "2");
  if (pearls) deal("2", { yearly: { influence: 2 } }, { lent: [pearls.id] });
  return G;
}

/** `?dev=deals` two years on: last year Damon paid in full and played first, then Nikos
 *  paid 1 of his 2 food. It waits on the deal, and Damon's answer waits. */
function shortPayment(G: HegemonyState): HegemonyState {
  return produce(G, (draft) => {
    const deal = draft.deals.find((open) => open.seats.includes("1"));
    if (!deal) return;
    deal.madeYear -= 2;
    deal.short["1"] = { owed: { food: 2 }, paid: { food: 1 } };
    deal.settled["0"] = { year: draft.year - 1, paid: { stone: 3 } };
    deal.settled["1"] = { year: draft.year - 1, paid: { food: 1 } };
    deal.waiting["0"] = { food: 1 };
    draft.players["1"].resources.food -= 1;
  });
}

/** Two rivals' colonies on each of two neighbouring open tiles, the pair nearest the
 *  centre. Placed directly, so the scene holds on any board. */
function shareTwoTiles(G: HegemonyState): HegemonyState {
  return produce(G, (draft) => {
    const open = draft.board.tiles
      .filter((tile) => tile.settlements.length === 0 && tile.terrain !== "oracle" && tile.slots)
      .sort((a, b) => hexDistance(a, { q: 0, r: 0 }) - hexDistance(b, { q: 0, r: 0 }));
    const first = open.find((tile) => open.some((other) => areNeighbours(tile, other)));
    const second = first && open.find((other) => areNeighbours(first, other));
    if (!first || !second) return;
    const share = (tile: HexTile, seats: PlayerId[]) => {
      for (const owner of seats) {
        tile.settlements.push({
          id: allocateEntityId(draft, "settlement"),
          tileId: tile.id,
          owner,
          kind: "colony",
          buildings: [],
          pops: { citizens: 0, freemen: 1, slaves: 1 },
        });
        draft.players[owner].settlements.push(tile.id);
      }
    };
    share(first, ["0", "1"]);
    share(second, ["2", "3"]);
  });
}

/** The Year 9 board stored by `npm run dev:late-game`, when it was played under the same
 *  rules and state shape as this game; otherwise the scene plays the bots (a minute or
 *  more). */
function storedLateGame(G: HegemonyState): HegemonyState | null {
  const stored = JSON.parse(lateGameJson) as { stateSchemaVersion: number; state: HegemonyState };
  // JSON loses the shared definition reference the engine checks on every move, so the
  // board takes this game's definition back (the same rules, by the id check).
  if (
    stored.stateSchemaVersion === STATE_SCHEMA_VERSION &&
    stored.state.definitionId === G.definitionId
  )
    return { ...stored.state, definition: G.definition, ruleset: G.ruleset };
  console.warn("?dev=late-game: the stored board is stale; run `npm run dev:late-game`");
  return null;
}

/** Reach the fourth sitting and seal a Directive, a repeal, a Law and a silence, so the
 *  ballot carries every kind of item. */
function sealProposals(initial: HegemonyState): HegemonyState {
  let G = fastForwardToAssembly(initial);
  for (let sitting = 1; sitting < 4; sitting++) G = fastForwardToAssembly(playOutAssembly(G));
  G = produce(G, (draft) => {
    for (const player of Object.values(draft.players))
      player.resources.influence = Math.max(player.resources.influence, 6);
  });
  const plan = ["stratokles", "repeal", "perdiccas", "pass"];
  for (let guard = 0; G.assembly?.phase === "proposal" && guard < 12; guard++) {
    const commands = enumerateLegalCommands(G, G.currentPlayer);
    const pick = (type: GameCommand["type"]) => commands.find((c) => c.type === type);
    const step = plan[G.assembly.voteOrder.indexOf(G.currentPlayer)];
    const draw = commands.find((c) => c.type === "assemblyDraw" && c.politician === step);
    const command =
      pick("assemblyPropose") ??
      draw ??
      (step === "repeal" ? pick("assemblyProposeRepeal") : undefined) ??
      pick("assemblyPass") ??
      pick("assemblyReady");
    if (!command) break;
    G = apply(G, command);
  }
  return G;
}

/** Cast votes, yea and nay in turn, until `left` votes remain in the sitting's first
 *  item, or until the house rises when `left` is 0. */
function castVotes(initial: HegemonyState, left: number): HegemonyState {
  let G = initial;
  for (let guard = 0; G.assembly?.phase === "voting" && guard < 40; guard++) {
    const { voteIndex, voteOrder } = G.assembly;
    if (left && voteOrder.length - voteIndex <= left) break;
    G = apply(G, { type: "assemblyVote", yea: voteIndex % 2 === 0 });
  }
  return G;
}

const END_TURN: GameCommand = { type: "endTurn" };

/** Put the named card on top of the year deck and play the year out to it. */
function toNextYear(initial: HegemonyState, cardId: string): HegemonyState {
  let G = produce(initial, (draft) => {
    const index = draft.yearDrawPile.findIndex((card) => card.id === cardId);
    if (index > 0) draft.yearDrawPile.unshift(...draft.yearDrawPile.splice(index, 1));
  });
  const year = G.year;
  for (let guard = 0; G.year === year && G.phase === "gameplay" && guard < 8; guard++)
    G = endCurrentTurn(G);
  return G;
}

/** Set the current seat's Unrest tokens so its level sits exactly on `level`. */
function atLevel(G: HegemonyState, level: number): HegemonyState {
  return produce(G, (draft) => {
    const seat = draft.players[draft.currentPlayer];
    seat.unrestTokens = Math.max(
      0,
      seat.unrestTokens + happinessLevel(draft, draft.currentPlayer) - level,
    );
  });
}

/** Give a seat 31 gold and enough citizens in its capital to lead the pops and the
 *  citizens past their minimums: Treasurer, Demos and Civic Elite. */
function threaten(G: HegemonyState, seat: PlayerId): HegemonyState {
  return produce(G, (draft) => {
    const { minimums } = draft.ruleset.victory;
    const player = draft.players[seat];
    player.resources.gold = minimums.gold + 1;
    const capitalId = player.settlements.find((tileId) => isCapital(draft, seat, tileId))!;
    const capital = getOwnedSettlement(draft, capitalId, seat)!;
    const pops = () =>
      player.settlements.reduce(
        (sum, tileId) => sum + totalPops(getOwnedSettlement(draft, tileId, seat)!.pops),
        0,
      );
    while (pops() < minimums.pops + 1 || capital.pops.citizens < minimums.citizens + 1)
      capital.pops.citizens += 1;
  });
}

/** The starved second seat buys an Idea and ends its turn short, taking the default
 *  hunger choice; then the third seat's turn opens with its own fate card cleared. */
function rivalHungerAndPurchase(start: HegemonyState): HegemonyState {
  let next = clearFate(start);
  const buy = enumerateLegalCommands(next, next.currentPlayer).find((c) => c.type === "buyIdea");
  if (buy) next = apply(next, buy);
  return clearFate(endCurrentTurn(next));
}

function apply(G: HegemonyState, command: GameCommand): HegemonyState {
  return applyAs(G, G.currentPlayer, command);
}

function applyAs(G: HegemonyState, actor: PlayerId, command: GameCommand): HegemonyState {
  const result = transition(G.definition, G, actor, command);
  if (!result.ok) console.warn(`dev scene: ${command.type} refused`, result.reasons);
  return result.ok ? result.state : G;
}

/** Resolve the current seat's drawn fate card, if any. */
function clearFate(G: HegemonyState): HegemonyState {
  const fate = enumerateLegalCommands(G, G.currentPlayer).find((c) => c.type === "resolveEvent");
  return fate ? apply(G, fate) : G;
}

/** `&card=player-rats,year-piracy` on any scene: cards in play, as if drawn or played. A
 *  year card and a Fate card trade places with the one the game had out, so every deck
 *  keeps its cards; a development card goes from the pile to the seat's hand and is played
 *  on the first rival it may be; `hunger` empties the seat's granary, `strike` strikes it,
 *  `rich` gives it 999 of every resource. */
export function withCards(initial: HegemonyState, ids: readonly string[]): HegemonyState {
  let G = initial;
  const { playerEvents, devCards, yearCards } = G.definition.content;
  const has = (list: readonly { id: string }[], id: string) => list.some((card) => card.id === id);
  const take = <T>(id: string, idOf: (entry: T) => string, ...piles: T[][]) => {
    for (const pile of piles) {
      const i = pile.findIndex((entry) => idOf(entry) === id);
      if (i >= 0) return pile.splice(i, 1)[0];
    }
    return undefined;
  };
  // The card the seat had out gives way to the one asked for, or is taken as usual.
  if (ids.some((id) => has(playerEvents, id)))
    G = produce(G, (draft) => {
      if (draft.pendingPlayerEvent) draft.playerDiscardPile.push(draft.pendingPlayerEvent.card);
      draft.pendingPlayerEvent = null;
    });
  else G = clearFate(G);
  for (const id of ids) {
    const seat = G.currentPlayer;
    if (id === "rich") {
      G = produce(G, (draft) => {
        const stock = draft.players[seat].resources;
        for (const key of Object.keys(stock) as (keyof typeof stock)[]) stock[key] = 999;
      });
    } else if (id === "hunger" || id === "strike") {
      G = produce(G, (draft) => {
        if (id === "hunger") draft.players[seat].resources.food = -2;
        else draft.players[seat].incomeSuppressedTurns = 1;
      });
    } else if (has(playerEvents, id)) {
      G = produce(G, (draft) => {
        const card = take(id, (c) => c.id, draft.playerDrawPile, draft.playerDiscardPile);
        if (card) draft.pendingPlayerEvent = { card, playerID: seat };
      });
      G = clearFate(G);
    } else if (has(yearCards, id)) {
      G = produce(G, (draft) => {
        if (draft.activeYearCard?.id === id) return;
        const card = take(id, (c) => c.id, draft.yearDrawPile, draft.yearDiscardPile);
        if (!card) return;
        if (draft.activeYearCard) draft.yearDiscardPile.push(draft.activeYearCard);
        draft.activeYearCard = card;
      });
    } else if (has(devCards, id)) {
      const of = (instance: string) => devCardOf(G, instance)?.id ?? "";
      G = produce(G, (draft) => {
        const card = take(id, of, draft.devDrawPile, draft.devDiscardPile);
        if (card) draft.devHands[seat].push({ id: card, turn: draft.turn - 1 });
        draft.players[seat].devCardPlayedThisTurn = false;
      });
      const play = enumerateLegalCommands(G, seat).find(
        (command) => command.type === "playDevCard" && of(command.card) === id,
      );
      if (play) G = apply(G, play);
    } else console.warn(`?card=${id}: no such card`);
  }
  return G;
}

/** Resolve whatever the current seat owes, then hold its End turn. */
function endCurrentTurn(initial: HegemonyState): HegemonyState {
  let G = initial;
  const seat = G.currentPlayer;
  for (let guard = 0; G.currentPlayer === seat && G.phase === "gameplay" && guard < 12; guard++) {
    const commands = enumerateLegalCommands(G, seat);
    const command = commands.find((c) => c.type === "endTurn") ?? commands[0];
    if (!command) break;
    G = apply(G, command);
  }
  return G;
}

/** Give a seat more mouths than its next income feeds, two short, with the
 *  influence to buy an Idea. */
function starve(initial: HegemonyState, seat: PlayerId): HegemonyState {
  return produce(initial, (draft) => {
    const capitalId = draft.players[seat].settlements.find((tileId) =>
      isCapital(draft, seat, tileId),
    )!;
    const capital = getOwnedSettlement(draft, capitalId, seat)!;
    while (
      calculateIncome(draft, seat).food > -2 &&
      totalPops(capital.pops) < settlementCapacity(capital, draft)
    )
      capital.pops.freemen += 1;
    draft.players[seat].resources.food = 0;
    draft.players[seat].resources.influence = draft.ruleset.ideas.influenceCost;
  });
}

/** Starve the next seat and pass the turn to it: its income leaves it two food short. */
function starveNextSeat(G: HegemonyState): HegemonyState {
  return endCurrentTurn(starve(G, nextSeat(G, G.currentPlayer)));
}

/** Resolve the sitting that is open, biased toward landing Laws on the board: draw,
 *  propose what you drew, and vote yea. A sitting that passes nothing leaves the
 *  next Assembly looking exactly like the first, which is the state this exists to
 *  get past. */
export function playOutAssembly(initial: HegemonyState): HegemonyState {
  let G = initial;
  let rngState = G.seed ^ 0x1d872b41;
  let guard = 0;

  const preferred = new Set(["assemblyDraw", "assemblyPropose", "assemblyClose"]);

  while (G.assembly && G.phase === "gameplay" && guard++ < 400) {
    const player =
      G.assembly.phase === "voting" ? G.assembly.voteOrder[G.assembly.voteIndex] : null;
    const actor = player ?? G.assembly.activePlayer ?? G.currentPlayer;
    const commands = enumerateLegalCommands(G, actor);

    if (commands.length === 0) {
      return G;
    }

    const step = mulberry32(rngState);
    rngState = step.state;
    const yea = commands.find((command) => command.type === "assemblyVote" && command.yea);
    const wanted = commands.find((command) => preferred.has(command.type));
    const command = yea ?? wanted ?? commands[Math.floor(step.value * commands.length)];

    const result = transition(G.definition, G, actor, command);

    if (!result.ok) {
      // Fall back to whatever the engine will accept rather than spinning: this is
      // a dev shortcut, and a stuck one is worse than an imperfect one.
      const any = commands.find(
        (candidate) => transition(G.definition, G, actor, candidate).ok === true,
      );

      if (!any) {
        return G;
      }

      const forced = transition(G.definition, G, actor, any);
      G = forced.ok ? forced.state : G;
      continue;
    }

    G = result.state;
  }

  return G;
}

/** Play seed-driven legal commands until the Assembly convenes (or the game ends). Uses
 *  the same enumerate→transition path the sim does, so events and riots along the way
 *  resolve through the real engine rather than being skipped. */
export function fastForwardToAssembly(initial: HegemonyState): HegemonyState {
  let G = initial;
  let rngState = G.seed ^ 0x5bf03635;
  let guard = 0;

  while (!G.assembly && G.phase === "gameplay" && guard++ < 4000) {
    const commands = enumerateLegalCommands(G, G.currentPlayer);

    if (commands.length === 0) {
      return G;
    }

    const step = mulberry32(rngState);
    rngState = step.state;
    // Bias hard toward ending the turn: the point is to reach Year 2, not
    // to play a good game on the way there.
    const endTurnCommand = commands.find((command) => command.type === "endTurn");
    const command =
      endTurnCommand && step.value < 0.7
        ? endTurnCommand
        : commands[Math.floor(step.value * commands.length)];

    const result = transition(G.definition, G, G.currentPlayer, command);
    if (!result.ok) {
      return G;
    }
    G = result.state;
  }

  return G;
}

/** The seat's riot die set to land on `face`, through the game's own dice stream. */
function landOn(G: HegemonyState, face: number): HegemonyState {
  return produce(G, (draft) => {
    let state = 1;
    while (1 + Math.floor(mulberry32(state).value * 6) !== face) state += 1;
    draft.rng.dice = state;
  });
}
