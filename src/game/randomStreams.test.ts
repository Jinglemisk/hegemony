import { describe, expect, it } from "vitest";

import { assemblyDraw, openAssembly } from "./assembly";
import { POLITICIANS } from "./assembly/deck";
import { devCardOf, discardAtRandom, drawFreeCard } from "./devCards";
import { drawPlayerEvent } from "./events";
import { rollDie } from "./tables";
import { scenario } from "./testing/scenario";
import type { HegemonyState, RandomStreams } from "./types";
import { revealYearCard } from "./year";

/** An open sitting, so every deck can be drawn from: seat 0 can pay for any draw. */
function table(): HegemonyState {
  const G = scenario({ seed: 11 }).opening().withResources("0", { influence: 30 }).build();
  G.year = 2;
  G.pendingPlayerEvent = null;
  G.pendingRiot = null;
  openAssembly(G, "0");
  return G;
}

type Deck = {
  stream: string;
  /** Spend the deck, draw through the rule that reshuffles it, and give the new order. */
  reshuffle: (G: HegemonyState) => string[];
};

const DECKS: Deck[] = [
  {
    stream: "years",
    reshuffle: (G) => {
      G.yearDiscardPile = G.yearDrawPile.splice(1);
      revealYearCard(G);
      return G.yearDrawPile.map((card) => card.id);
    },
  },
  {
    stream: "playerEvents",
    reshuffle: (G) => {
      G.playerDiscardPile = G.playerDrawPile.splice(0);
      drawPlayerEvent(G, "0");
      return [G.lastPlayerEvent!.id, ...G.playerDrawPile.map((card) => card.id)];
    },
  },
  {
    stream: "devCards",
    reshuffle: (G) => {
      // Held cards only: a yield would resolve as it is drawn, and some roll a die.
      G.devDiscardPile = G.devDrawPile.splice(0).filter((id) => devCardOf(G, id)!.kind !== "yield");
      drawFreeCard(G, "0");
      return [G.devHands["0"].at(-1)!.id, ...G.devDrawPile];
    },
  },
  ...POLITICIANS.map(({ id }) => ({
    stream: id,
    reshuffle: (G: HegemonyState) => {
      G.politicianDiscards[id] = G.politicianDecks[id].splice(0);
      // A seat draws once a sitting. The fixture lets it draw from each deck in turn.
      G.assembly!.draws["0"] = 0;
      G.assembly!.held["0"] = null;
      expect(assemblyDraw(G, "0", id).ok).toBe(true);
      return [G.assembly!.held["0"]!.card.id, ...G.politicianDecks[id]];
    },
  })),
];

const flat = ({ politicians, ...streams }: RandomStreams): Record<string, number> => ({
  ...streams,
  ...politicians,
});

/** The streams that stand somewhere else after `act`. */
function moved(G: HegemonyState, act: () => void): string[] {
  const before = flat(structuredClone(G.rng));
  act();
  const after = flat(G.rng);
  return Object.keys(before).filter((stream) => before[stream] !== after[stream]);
}

describe("the game's random streams", () => {
  it("starts every stream somewhere else", () => {
    const starts = Object.values(flat(table().rng));
    expect(starts).toHaveLength(4 + POLITICIANS.length);
    expect(new Set(starts).size).toBe(starts.length);
  });

  it("shares no deck stream between neighbouring seeds, as a batch plays them", () => {
    // Mixed in one step, seed 1000's first politician deck was seed 1001's second.
    const starts = [1000, 1001, 1002, 1003].flatMap((seed) => {
      const { dice: _dice, ...decks } = flat(scenario({ seed }).build().rng);
      return Object.values(decks);
    });
    expect(new Set(starts).size).toBe(starts.length);
  });

  it.each(DECKS)("a die roll leaves the next $stream reshuffle as it was", ({ reshuffle }) => {
    const plain = reshuffle(table());
    const G = table();
    expect(moved(G, () => rollDie(G, 6))).toEqual(["dice"]);
    expect(reshuffle(G)).toEqual(plain);
    expect(plain.length).toBeGreaterThan(2);
  });

  it.each(DECKS)("a $stream reshuffle moves no other deck and no die", ({ stream, reshuffle }) => {
    const G = table();
    expect(moved(G, () => reshuffle(G))).toEqual([stream]);

    // Every other deck then deals what it would have dealt, and the die falls the same.
    for (const other of DECKS.filter((deck) => deck.stream !== stream)) {
      expect(other.reshuffle(G)).toEqual(other.reshuffle(table()));
    }
    expect(rollDie(G, 1000)).toBe(rollDie(table(), 1000));
  });

  it("draws a card discarded at random from the dice, not from the deck", () => {
    const G = scenario({ seed: 11 })
      .opening()
      .withDevCard("0", "caravan")
      .withDevCard("0", "settlers")
      .build();
    expect(moved(G, () => discardAtRandom(G, "0"))).toEqual(["dice"]);
  });
});
