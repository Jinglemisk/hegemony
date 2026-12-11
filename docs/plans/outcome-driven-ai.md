---
status: active
phase: "post-v2"
updated: 2026-12-11
---

# Improving the bots

## Outcome

One bot that plays to win. It scores every decision by one number, its chance of winning,
and reads only what its seat may see. Easy, Medium and Hard are three settings of that one
bot.

Today's bot, master, does not play to win. Its score counts people, land and stock and adds
a flat bonus for a title it holds. It does not work toward a third title, stop a rival's, or
play for the final tally.

The full design, with the measurements and defect lists behind it, is in the
[bots and simulation roadmap](https://claude.ai/artifact/AFq3hXZFuDTNEDQ6Mio57N) (tabs Plan
and Evidence). This file is the queue. How master plays today is in the
[bots reference](../reference/ai.md).

## Decided

- **One bot, no personalities.** Slaver, civic and trader stay in the code only as frozen
  sparring partners for comparisons. They get no new work.
- **New code beside master.** Master's score depends on the turn it is called in, so it
  cannot judge a rival's position or a position a turn ahead. Master stays the baseline and
  the browser's bot until the new bot beats it one against three on both boards, Continental
  and Archipelago. Then master is deleted.
- **Built from the win condition back.** Six titles, each to the sole leader at or above a
  minimum. Three titles at the start of your own turn win. Otherwise, after year 14, the
  most titles win, then the realm count, then pops, then seat order. People, land and stock
  count only as inputs to that.
- **One decision order.** Win now. Stop a rival's win. Avoid collapse. Raise the chance of
  winning. Shorten the plan.
- **Its parts.** An observation of what the seat may see. A belief about hidden cards, with
  a card sampler. A forecast for every seat (master forecasts only itself). The race state
  over the six titles and the final tally. A valuation, the chance of winning. Plans, with a
  ledger of what each plan still needs. A model of rivals. A profile: one typed file that
  holds every number. A decision record: what was considered, the scores and what was
  chosen.
- **Three engine changes.** Separate random streams for the dice and for each deck, so one
  seed stays one game between two bots; this changes the save format. A fast path for tried
  moves, with no invariant check and no freezing; real moves keep both. A card sampler for
  hidden cards.
- **Difficulty is limits on one fair bot.** No level cheats. The limits: years projected,
  how well it picks its opening, search size, actions and spend a turn, rivals watched.
  Easy, Medium and Hard are three profiles. Noise comes last and stays small.
- **No compute for big batches, no weekly schedule.** Each step is proven by replaying
  recorded games, or by a comparison of at most 200 games with early stopping. Such a
  comparison can see about 8 points of win rate. The strength phase fits the bot's numbers to
  games already logged. Self-play tuning (SPSA) comes only if compute appears.
- **No full bot game in CI.** CI is already heavy. Slow checks, such as the mixed-table
  soak, are run by hand before a PR that changes bot play.
- **A pause between bot actions in the browser.** Skippable, 400 ms to start.

## Queue

### Phase 0: harness, speed and fixes

In progress. Every later phase is a comparison between two bots, so the tools for that come
first. Seven PRs, in this order:

1. **These docs.**
2. **Three cheap defects in master.** It takes deal terms through a counter although it
   declines them in an offer. It can buy votes for an item it wants to fail, because the side
   and the size of a bought vote come from different figures. A seat left holding a deal with
   a short payment cannot end its turn.
3. **Random streams.** One per seat for bot choices, one for the dice, one per deck. This
   lands before any baseline is recorded, because it changes every seed's game.
4. **Speed.** Record master games on both boards, then add the fast path for tried moves and
   caches, proven by replaying those games move for move. The target is under 5 seconds a
   game. A four-master game takes about 31 seconds today and a mixed table about 81. Scoring
   and forecasting are about half of that, hypothetical transitions about a quarter.
5. **Master's numbers into a profile.** 104 numbers are written into the code today. Proven
   by the same replay, with no move changed. Two bots that differ only in their numbers are
   what the dials and every comparison need.
6. **The compare command and the decision record.** The command runs paired seeds with seat
   rotation and early stopping. The record is kept for each decision.
7. **Freeze master and sweep the dials.** Master becomes the baseline. Seven comparisons:
   years projected at 1, 2 and 3; the opening from the best 2 and the best 5; the search at
   half and at a quarter of its size. The result is the first measured difficulty curve.

Master's other defects in trade scoring and the forecast are not patched. That code will be
deleted, and the new bot is built without them.

### Phase 1: the new bot's core

Observation, the forecast for every seat, the race state and the chance of winning. Gate: it
beats master one against three on both boards in a 200-game comparison. The owner plays it
at this gate.

### Phase 2: parity inside the new bot

Trade and deals, development cards, the Assembly, riots and hunger, each weighed by the
chance of winning and not by a separate rule. It follows the core so that each is valued
once.

### Phase 3: strength

Fit the profile to logged games. It follows parity: tuned earlier, the bot could not see
half the game.

### Phase 4: Easy, Medium and Hard

Three profiles, calibrated by comparisons and by the owner playing them. The owner plays
again at this gate.

### Later

Lookahead across turns.

## Three-axis parity

- **Engine / backend:** the random streams (a save format change), the fast path for tried
  moves and the card sampler. No rule changes.
- **Frontend:** master stays the browser's bot until the new bot replaces it. Then the pause
  between bot actions and a choice of Easy, Medium or Hard.
- **Simulation & AI:** the compare command, the decision record, the profile and the new
  bot. Replays and small comparisons prove each step; the slow checks stay out of CI.
