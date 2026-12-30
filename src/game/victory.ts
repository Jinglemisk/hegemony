import { seatsOf } from "./seats";
import { settleDealsAtGameEnd } from "./deals";
import type { HegemonyState, GameOverReason, PlayerId, VictoryMetric } from "./types";
import { totalPops } from "./core/pops";
import { addLog, getOwnedSettlement, getPlayerName, realmPops } from "./core/query";
import { standingHappiness } from "./happiness";

/**
 * The victory race (roadmap-appendix D1). Six public cards use "Most X, minimum Y":
 * only the sole leader at the minimum holds one. Every card is a level read off the
 * board, so each can be broken off its holder. Holding `ruleset.victory.cardsToWin`
 * cards at the start of your own turn wins immediately.
 *
 * The game's length in years is the clock: if its last year passes before anyone
 * wins the race, most cards held takes the game (tiebreak: the realm count, then pops,
 * then seat order).
 *
 * Minimums live in `ruleset.victory` so game length is a data dial, not code.
 */

export interface VictoryCardDefinition {
  id: string;
  name: string;
  /** The name in rows that list several titles, where `name` runs long. */
  shortName?: string;
  metric: VictoryMetric;
  /** Player-facing summary; the minimum is appended from the ruleset at display time. */
  description: string;
}

export const VICTORY_CARDS: VictoryCardDefinition[] = [
  {
    id: "polis-builder",
    name: "Polis Builder",
    metric: "cities",
    description: "Most cities standing",
  },
  { id: "demos", name: "Demos", metric: "pops", description: "Most total pops" },
  { id: "civic-elite", name: "Civic Elite", metric: "citizens", description: "Most citizens" },
  {
    id: "treasurer",
    name: "Treasurer",
    metric: "gold",
    description: "Largest gold stock",
  },
  {
    id: "beloved",
    name: "Beloved of the People",
    shortName: "Beloved",
    metric: "happiness",
    description: "Highest happiness",
  },
  {
    id: "voice",
    name: "Voice of the Assembly",
    shortName: "Voice",
    metric: "voice",
    description: "Most standing Laws authored",
  },
];

/** The current value of a victory metric for one player. */
export function victoryMetricValue(
  G: HegemonyState,
  playerID: PlayerId,
  metric: VictoryMetric,
): number {
  const player = G.players[playerID];

  switch (metric) {
    case "voice":
      // A level, not a tally: a repeal or a replaced Law takes it back off its author.
      return G.activeLaws.filter((law) => law.author === playerID).length;
    case "gold":
      return player.resources.gold;
    case "happiness":
      // Beloved reads the level without calm, which lasts a year.
      return standingHappiness(G, playerID);
    case "cities":
      return player.settlements.filter((tileId) => {
        const settlement = getOwnedSettlement(G, tileId, playerID);
        return settlement !== undefined && settlement.kind !== "colony";
      }).length;
    // A pop on the move is still in its realm: Demos and Civic Elite count it.
    case "pops":
      return totalPops(realmPops(G, playerID));
    case "citizens":
      return realmPops(G, playerID).citizens;
  }
}

export interface VictoryCardStanding {
  card: VictoryCardDefinition;
  minimum: number;
  /** The sole leader at or above the minimum, or null (tied / nobody qualifies). */
  holder: PlayerId | null;
  /** The sole leader before the minimum gate, or null on a tie. */
  leader: PlayerId | null;
  leadingValue: number;
  values: Record<PlayerId, number>;
}

/** All six cards with their current holders — the single source for engine checks and UI. */
export function victoryStandings(G: HegemonyState): VictoryCardStanding[] {
  return VICTORY_CARDS.map((card) => {
    const minimum = G.ruleset.victory.minimums[card.metric];
    const values = {} as Record<PlayerId, number>;
    for (const playerID of seatsOf(G))
      values[playerID] = victoryMetricValue(G, playerID, card.metric);

    let holder: PlayerId | null = null;
    let best = -Infinity;

    for (const playerID of seatsOf(G)) {
      if (values[playerID] > best) {
        best = values[playerID];
        holder = playerID;
      } else if (values[playerID] === best) {
        holder = null;
      }
    }

    return {
      card,
      minimum,
      holder: holder !== null && best >= minimum ? holder : null,
      leader: holder,
      leadingValue: best,
      values,
    };
  });
}

/** Who holds Voice of the Assembly, or null. */
export function voiceHolder(G: HegemonyState): PlayerId | null {
  return victoryStandings(G).find((standing) => standing.card.metric === "voice")?.holder ?? null;
}

/** How many cards `playerID` holds, by the rule {@link victoryStandings} applies: the
 *  sole leader at or above the minimum. A seat under a card's minimum is not compared
 *  with the others, which spares most of the reads: the bots ask this of every state
 *  they score. */
export function victoryCardsHeld(G: HegemonyState, playerID: PlayerId): number {
  let held = 0;
  for (const { metric } of VICTORY_CARDS) {
    const mine = victoryMetricValue(G, playerID, metric);
    if (
      mine >= G.ruleset.victory.minimums[metric] &&
      seatsOf(G).every((other) => other === playerID || victoryMetricValue(G, other, metric) < mine)
    )
      held += 1;
  }
  return held;
}

/**
 * The start-of-turn win check: if the player opening their turn holds enough cards,
 * the game ends on the spot. Runs before income — the table had a full round
 * to break a card off them.
 */
export function checkVictoryAtTurnStart(G: HegemonyState) {
  if (G.phase !== "gameplay") {
    return;
  }

  const playerID = G.currentPlayer;
  const held = victoryCardsHeld(G, playerID);

  if (held >= G.ruleset.victory.cardsToWin) {
    settleDealsAtGameEnd(G);
    endGame(G, playerID, "victoryRace");
  }
}

/** What a seat's realm counts when victory cards tie: its cities (the capital is one),
 *  colonies, buildings and the luxury goods it owns, lent out or not, each at its
 *  weight in `ruleset.victory.tiebreak`. */
export function realmCount(G: HegemonyState, seat: PlayerId): number {
  const weights = G.ruleset.victory.tiebreak;
  const settlements = G.players[seat].settlements.flatMap(
    (tileId) => getOwnedSettlement(G, tileId, seat) ?? [],
  );
  return (
    settlements.reduce(
      (sum, settlement) =>
        sum +
        (settlement.kind === "colony" ? weights.colony : weights.city) +
        settlement.buildings.length * weights.building,
      0,
    ) +
    G.board.luxuries.filter((asset) => asset.owner === seat).length * weights.good
  );
}

/** One seat in the age-end tally, with the three numbers its rank is read off. */
export interface TallyRow {
  seat: PlayerId;
  titles: number;
  realm: number;
  pops: number;
}

/**
 * The age-end tally: most victory cards held, then the realm count, then total pops,
 * then seat order. `decidedBy` names the first of those that separates the leader from
 * the next seat.
 */
export function ageEndRanking(G: HegemonyState): {
  rows: TallyRow[];
  decidedBy: "titles" | "realm" | "pops" | "seat";
} {
  const rows = seatsOf(G).map((seat) => ({
    seat,
    titles: victoryCardsHeld(G, seat),
    realm: realmCount(G, seat),
    pops: victoryMetricValue(G, seat, "pops"),
  }));
  const keys = ["titles", "realm", "pops"] as const;
  rows.sort((a, b) => {
    for (const key of keys) if (a[key] !== b[key]) return b[key] - a[key];
    return seatsOf(G).indexOf(a.seat) - seatsOf(G).indexOf(b.seat);
  });
  const decidedBy = keys.find((key) => rows[0][key] !== rows[1]?.[key]) ?? "seat";
  return { rows, decidedBy };
}

/**
 * The failsafe ending: the game's last year is played. Most victory cards held wins;
 * ties break on the realm count, then total pops, then seat order. The reason keeps its
 * older name, `deckExhausted`, so reports stay comparable.
 */
export function resolveAgeEnd(G: HegemonyState) {
  if (G.phase !== "gameplay") {
    return;
  }

  addLog(G, "The years have run their course. The age ends.");
  // Payments still waiting on deals land first, so the tally counts them.
  settleDealsAtGameEnd(G);
  endGame(G, ageEndRanking(G).rows[0].seat, "deckExhausted");
}

/** Who holds each title, by card id. */
export type TitleHolders = Record<string, PlayerId | null>;

export function titleHolders(G: HegemonyState): TitleHolders {
  return Object.fromEntries(
    victoryStandings(G).map((standing) => [standing.card.id, standing.holder]),
  );
}

/** The best value among the seats other than `seat`, and whose it is (the first in
 *  seat order on a tie). */
function runnerUp(standing: VictoryCardStanding, seat: PlayerId | null) {
  let best: { seat: PlayerId; value: number } | null = null;
  for (const id of Object.keys(standing.values) as PlayerId[]) {
    if (id !== seat && (!best || standing.values[id] > best.value))
      best = { seat: id, value: standing.values[id] };
  }
  return best;
}

export interface TitleChange {
  card: VictoryCardDefinition;
  from: PlayerId | null;
  to: PlayerId | null;
  /** The new holder's value, or the tied leaders' when the title fell to nobody. */
  value: number;
  minimum: number;
  /** The best value beside the new holder's (or beside the old holder's on a fall). */
  runnerUp: { seat: PlayerId; value: number } | null;
}

/** Every title whose holder differs from `before`, a fall to nobody included. */
export function titleChanges(G: HegemonyState, before: TitleHolders): TitleChange[] {
  return victoryStandings(G)
    .filter((standing) => (before[standing.card.id] ?? null) !== standing.holder)
    .map((standing) => {
      const from = before[standing.card.id] ?? null;
      return {
        card: standing.card,
        from,
        to: standing.holder,
        value: standing.holder ? standing.values[standing.holder] : standing.leadingValue,
        minimum: standing.minimum,
        runnerUp: runnerUp(standing, standing.holder ?? from),
      };
    });
}

/** A title in a seat's hands, with the nearest challenger. */
export interface HeldTitle {
  card: VictoryCardDefinition;
  value: number;
  runnerUp: { seat: PlayerId; value: number } | null;
}

/** Each title `seat` holds: what won the game for its winner, once it is over. */
export function titlesHeld(
  G: HegemonyState,
  seat: PlayerId,
  standings = victoryStandings(G),
): HeldTitle[] {
  return standings
    .filter((standing) => standing.holder === seat)
    .map((standing) => ({
      card: standing.card,
      value: standing.values[seat],
      runnerUp: runnerUp(standing, seat),
    }));
}

/** A seat holding enough titles to win at the start of its next turn, unless the
 *  table breaks one first. */
export interface VictoryThreat {
  seat: PlayerId;
  titles: HeldTitle[];
}

export function victoryThreats(G: HegemonyState): VictoryThreat[] {
  return seatsHolding(G, (count) => count >= G.ruleset.victory.cardsToWin);
}

/** Seats one title short of the race: a title more, and they win at their next turn. */
export function oneTitleShort(G: HegemonyState): VictoryThreat[] {
  const short = G.ruleset.victory.cardsToWin - 1;
  return short > 0 ? seatsHolding(G, (count) => count === short) : [];
}

function seatsHolding(G: HegemonyState, holds: (count: number) => boolean): VictoryThreat[] {
  if (G.phase !== "gameplay") return [];
  const standings = victoryStandings(G);
  return seatsOf(G).flatMap((seat) => {
    const titles = titlesHeld(G, seat, standings);
    return holds(titles.length) ? [{ seat, titles }] : [];
  });
}

function endGame(G: HegemonyState, winner: PlayerId, reason: GameOverReason) {
  G.phase = "gameOver";
  G.winner = winner;
  G.gameOverReason = reason;
  addLog(
    G,
    reason === "victoryRace"
      ? `${getPlayerName(G, winner)} holds ${G.ruleset.victory.cardsToWin} victory cards — the game is won!`
      : `${getPlayerName(G, winner)} leads the victory cards as the age ends — the game is won!`,
    winner,
  );
}
