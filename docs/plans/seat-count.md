---
status: active
phase: "post-v2"
updated: 2026-12-13
---

# Two to five seats

## Outcome

A table of two, three, four or five seats, chosen in the lobby, on the same board. Four stays
the default. Steps 1 to 4 are built (PR `feat/seat-count`): the rules are in
[rules.md](../../rules.md#setting-up), the engine and lobby in
[architecture](../reference/architecture.md#the-lobby), the sim flag in
[simulation](../reference/simulation.md#new--start-a-game), bot timing in
[the AI reference](../reference/ai.md#limits-and-validation). What remains waits on the owner.

## Awaiting the owner

1. **The development deck's numbers** ([Q88](../questions.md#q88--how-many-development-cards-at-two-three-and-five-seats)). Each card's copies scale by n/4, rounded, never below
   one, so every kind stays in the deck:

   | Card                               | 2 seats | 3 seats | 4 seats | 5 seats |
   | ---------------------------------- | ------- | ------- | ------- | ------- |
   | Foraging, Woodcutters, Quarry Gang | 3 each  | 4 each  | 5 each  | 6 each  |
   | Caravan, Raiders                   | 2 each  | 3 each  | 4 each  | 5 each  |
   | Settlers, Festival Day             | 2 each  | 2 each  | 3 each  | 4 each  |
   | Agitators, Informer                | 1 each  | 2 each  | 2 each  | 3 each  |
   | The seven single cards             | 1 each  | 1 each  | 1 each  | 1 each  |
   | **Deck**                           | **26**  | **33**  | **40**  | **49**  |

   About ten cards a seat at three to five, thirteen at two, where the single cards keep
   every kind in. The rule is `devCardCopies` in `src/game/devCards.ts`.

2. **The fifth seat's coin and glaze.** Shipped as placeholders: the Epsilon coin (a plain
   struck coin with Ε, drawn in `tokens.css`) and Prasinos (`#2e6a4a`, a leek green off the
   forest's olive and the sea's teal), with Lykos as the coin's default name. The owner picks
   the real art; the generated options are asked for before any image generation.

3. **Batches per count**, on the owner's word only: whether the victory minimums, the deck
   numbers above or the goods need tuning at two, three or five seats. Archipelago first.

## Decided (owner, 2026-12-13)

- Two to five seats, on the same board (36 land tiles and the Oracle).
- Luxury goods default to 2n − 1, at most seven; the lobby's goods setting overrides.
- Victory minimums unchanged at every count.
- Two-seat Assembly: today's rule stands (a 1–1 tie fails unless `tiesPass` is on).
- Bots: no change to the search. Per-turn compute barely moves with the count (timed in the
  AI reference); the human-like pause between bot moves is planned separately.

## Three-axis parity

- **Engine / backend:** built. The count is the ruleset's optional `seats`; every seat loop
  reads the match's list; setup and rotation over n; goods and deck by count; invariants and
  byte-for-byte replays at two, three and five seats. Remaining: the deck numbers' approval.
- **Frontend:** built. The lobby's count and five seat slots; every surface that lists seats
  checked at five seats, at 1440×900 and 1280×800. Remaining: the fifth coin and glaze art.
- **Simulation & AI:** built. `--seats N` in the sim, `meta.seats` in reports, bots plan for
  however many rivals sit; per-turn timing measured. Remaining: batches per count, on the
  owner's word.
