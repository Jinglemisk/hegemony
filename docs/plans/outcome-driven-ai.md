---
status: active
phase: "post-v2"
updated: 2026-12-13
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

Done (#207 to #214). The bots' deal and vote defects are fixed, dice and each deck draw from
their own stream, a bot game is about five times faster, master's numbers are in a profile,
and `compare`, the decision record and `baseline` exist. The
[dial sweep](../reports/simulation/2026-12-12-dial-sweep.md) measured the first difficulty
curve, on Archipelago against three masters:

- **Years projected is the difficulty dial.** One year wins about 10%, two years about 16%,
  three years is level with master's six.
- **Search size is not a dial.** With no turn plan the bot wins 15%. From a quarter of the
  search to twice it, strength does not change, so master now searches at width 2, depth 3.
- **The opening is a weak dial.** Picked among the best five spots, the bot wins about 18%.

Until the new bot lands, Easy and Medium are master at one and two years, and Hard is
master. They are bots on the dev server only.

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

Three profiles of the new bot, calibrated by comparisons and by the owner playing them.
Years projected is the first dial to try. The owner plays again at this gate.

### Later

Lookahead across turns.

## Three-axis parity

- **Engine / backend:** the random streams (a save format change), the fast path for tried
  moves and the card sampler. No rule changes.
- **Frontend:** master stays the browser's bot until the new bot replaces it. Easy and
  Medium are in the TUNE panel's seat menu today. Then the pause between bot actions and a
  choice of Easy, Medium or Hard for players.
- **Simulation & AI:** the compare command, the decision record, the profile and the new
  bot. Replays and small comparisons prove each step; the slow checks stay out of CI.
