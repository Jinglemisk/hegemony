import type {
  EventCard,
  EventEffect,
  HegemonyState,
  LogMoment,
  PlayerId,
  Resource,
  Resources,
} from "./types";
import { formatPopName, formatRuleResourceDelta, formatTileLabel } from "./core/format";
import { totalPops } from "./core/pops";
import { addLog, getOwnedSettlement, getPlayerName } from "./core/query";
import { watchSeat } from "./seatChange";
import { applyResourceDelta, createResourceDelta } from "./core/resources";
import { applyUnrestTokenChange, describeUnrestTokenChange } from "./happiness";
import { MOVE_OK, invalid } from "./core/results";
import type { MoveResult } from "./core/results";
import { shuffleWithSeed } from "./core/rng";
import { settlementCapacity, settlementRoom } from "./settlement";

export function drawPlayerEvent(G: HegemonyState, playerID: PlayerId) {
  if (G.playerDrawPile.length === 0 && G.playerDiscardPile.length > 0) {
    const reshuffled = shuffleWithSeed(G.playerDiscardPile, G.rng.playerEvents);
    G.playerDrawPile = reshuffled.cards;
    G.rng.playerEvents = reshuffled.state;
    G.playerDiscardPile = [];
    addLog(G, "Player Event discard reshuffled into the draw pile.");
  }
  const card = G.playerDrawPile.shift();
  if (!card) return;
  G.lastPlayerEvent = card;
  addLog(
    G,
    `${getPlayerName(G, playerID)} received Player Event card ${card.name}. ${card.text}`,
    playerID,
  );
  const popEffect = getAddPopsEffect(card.effects);
  if (popEffect && getEventPopTargetTileIds(G, playerID, popEffect).length === 0) {
    G.playerDiscardPile.push(card);
    addLog(G, `${card.name} had no settlement with room and was discarded.`, playerID);
    return;
  }
  G.pendingPlayerEvent = { card, playerID };
}

/**
 * Resolve the seat's pending card, or decline a pop card. A declined card goes to the
 * bottom of the player deck and gives nothing; the Chronicle names it, so the table
 * knows the pile's last card while the pile's order stays hidden.
 */
export function resolvePendingPlayerEvent(
  G: HegemonyState,
  playerID: PlayerId,
  targetTileId?: string,
  decline = false,
): MoveResult {
  const pending = G.pendingPlayerEvent;
  if (!pending || pending.playerID !== playerID) return invalid();
  if (decline) {
    if (targetTileId || !canDeclinePlayerEvent(G, playerID))
      return invalid("Only a pop card can be declined.");
    G.playerDrawPile.push(pending.card);
    G.pendingPlayerEvent = null;
    addLog(
      G,
      `${getPlayerName(G, playerID)} declined ${pending.card.name}. It goes to the bottom of the player deck.`,
      playerID,
    );
    return MOVE_OK;
  }
  const popEffect = getAddPopsEffect(pending.card.effects);
  if (
    popEffect &&
    (!targetTileId || !getEventPopTargetTileIds(G, playerID, popEffect).includes(targetTileId))
  )
    return invalid();
  const change = watchSeat(G, playerID);
  applyEventEffects(G, pending.card, playerID, targetTileId);
  // Every effect writes its line; the card's moment goes on the last.
  // A written line is replaced, never edited: hypothetical copies share it (evalCopy.ts).
  const moment: LogMoment = {
    kind: "playerEvent",
    cardId: pending.card.id,
    turn: G.turn,
    change: change(),
    ...(targetTileId ? { tileId: targetTileId } : {}),
  };
  G.log[G.log.length - 1] = { ...G.log[G.log.length - 1], moment };
  G.playerDiscardPile.push(pending.card);
  G.pendingPlayerEvent = null;
  return MOVE_OK;
}

/** Whether the seat may decline its pending card: a pop card, with the rule on. */
export function canDeclinePlayerEvent(G: HegemonyState, playerID: PlayerId): boolean {
  const pending = G.pendingPlayerEvent;
  return (
    G.ruleset.events.optionalPops &&
    pending?.playerID === playerID &&
    getAddPopsEffect(pending.card.effects) !== undefined
  );
}

export function getAddPopsEffect(effects: readonly EventEffect[]) {
  return effects.find(
    (effect): effect is Extract<EventEffect, { type: "addPops" }> => effect.type === "addPops",
  );
}

/** The same room projection feeds the picker and legal commands; pops on the move hold room. */
export function getEventPopTargets(
  G: HegemonyState,
  playerID: PlayerId,
  effect: Extract<EventEffect, { type: "addPops" }>,
) {
  return G.players[playerID].settlements.flatMap((tileId) => {
    const settlement = getOwnedSettlement(G, tileId, playerID);
    if (!settlement) return [];
    const capacity = settlementCapacity(settlement, G);
    const filled = totalPops(settlement.pops);
    const room = settlementRoom(G, settlement);
    return room >= effect.amount ? [{ tileId, capacity, filled, room }] : [];
  });
}

export function getEventPopTargetTileIds(
  G: HegemonyState,
  playerID: PlayerId,
  effect: Extract<EventEffect, { type: "addPops" }>,
) {
  return getEventPopTargets(G, playerID, effect).map((target) => target.tileId);
}

function applyEventEffects(
  G: HegemonyState,
  card: EventCard,
  playerID: PlayerId,
  targetTileId?: string,
) {
  for (const effect of card.effects) {
    switch (effect.type) {
      case "resourceDelta":
        applyEventResourceDelta(
          G,
          playerID,
          createResourceDelta(effect.resource, effect.amount),
          card.name,
        );
        break;
      case "unrestTokens": {
        const change = applyUnrestTokenChange(G, playerID, effect.change);
        addLog(
          G,
          `${getPlayerName(G, playerID)} resolved ${card.name}: ${describeUnrestTokenChange(change)}.`,
          playerID,
        );
        break;
      }
      case "addPops": {
        const settlement = targetTileId && getOwnedSettlement(G, targetTileId, playerID);
        if (!settlement) break;
        settlement.pops[effect.pop] += effect.amount;
        G.players[playerID].popsGainedFromEvents += effect.amount;
        addLog(
          G,
          `${getPlayerName(G, playerID)} added ${effect.amount} ${formatPopName(effect.pop, effect.amount)} to ${formatTileLabel(G, targetTileId!)} from ${card.name}.`,
          playerID,
        );
        break;
      }
    }
  }
}

function applyEventResourceDelta(
  G: HegemonyState,
  playerID: PlayerId,
  delta: Resources,
  source: string,
) {
  const resources = G.players[playerID].resources;
  // A charge takes what the seat holds above the floor, so the log names what it took.
  for (const [resource, amount] of Object.entries(delta) as Array<[Resource, number]>) {
    if (amount < 0) {
      const floor = G.ruleset.economy.stockpileFloors[resource] ?? 0;
      delta[resource] = -Math.min(-amount, Math.max(0, resources[resource] - floor));
    }
  }
  applyResourceDelta(resources, delta);
  addLog(
    G,
    `${getPlayerName(G, playerID)} resolved ${source}: ${formatRuleResourceDelta(delta)}.`,
    playerID,
  );
}
