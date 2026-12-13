# Headless Simulation & Testing Toolkit

The game engine (`src/game`) is pure and deterministic, so it can be driven
entirely from the terminal — no browser, no React. This toolkit is the primary
instrument for testing rules and simulating balance scenarios.

Simulation intensity is risk-based. Gameplay PRs require deterministic examples,
invariants, replay and policy behavior when applicable; they do **not** require an
arbitrary fixed number of full games. Use broader matched batches when changing
probabilities, balance values, policy evaluation, multi-system interactions, or when
making a balance claim. Record the seeds, definition/version, policies, turns, and
known policy limits with every campaign.

```bash
npm run sim -- <command> [args] [--file path]
```

All commands operate on a JSON save file (default `.sim/game.json`, gitignored).
`--file` targets a different save so several games can run side by side.

**See also:** [simulation reports](../reports/simulation/) for the balance check and its
script, and the [AI reference](ai.md) for how the bots work.

## Quick start

```bash
npm run sim -- new --seed 42        # new game, auto-setup, lands in gameplay
npm run sim -- show                 # full state: players, resources, settlements
npm run sim -- legal                # numbered list of every legal move
npm run sim -- move index 3         # apply move #3 from that list
npm run sim -- end-turn
npm run sim -- auto --turns 24      # let bots play six years
npm run sim -- batch --games 50 --turns 56 --policy master   # balance report
npm run sim -- compare --a master --b random --jobs 4        # is bot A stronger than bot B
```

## Commands

### `new` — start a game

```bash
npm run sim -- new --seed 42 [--mode standard|fastStart|deathmatch]
                  [--ruleset-patch patch.json]
                  [--manual-setup | --opening policy|random|fixed]
                  [--policy master|slaver|civic|trader] [--seats N | --seats p0,p1,…]
                  [--board continental|archipelago|scenario] [--bot-seed N] [--file path]
```

- `--seats N` plays a table of two to five seats on the same board (four by default);
  `--seats p0,p1,…` names a policy per seat, and its length is the count. The count goes
  into the ruleset patch with its goods (2n − 1, at most seven), so saves, scripts and
  reports pin it; a four-seat game adds nothing to the patch. `new`, `auto` and `batch`
  take it; `auto` refuses a count that is not the save's, and `compare` plays four seats only.

- `--policy` and each `--seats` entry take a bot's name, or a spec that replaces some of
  its numbers: `master:look.years=2:search.width=2` (see `auto`, Policies).

- `--seed` drives **everything**: deck shuffles, random placements, table rolls. Same seed → same game, always. Omitting it picks (and prints) one.
- Openings: `policy` (default) places capitals and founding colonies with the
  shared placement evaluator — the same brain the bots play with, so a reload
  or a batch starts from a sane opening; `random` draws uniformly among legal
  placements (the chaos baseline); `fixed` replays the scripted UI opening
  (`TEST_OPENING_SETUP`); `--manual-setup` stops in `setupCapital` so
  placements are made by hand (`move place-capital …`). `batch` takes
  `--opening policy|random` too, and records it in the report's `meta`.
- `--ruleset-patch` deep-merges a JSON file onto the mode's ruleset — the fast
  path for balance experiments. Example patch:

  ```json
  {
    "actionCosts": { "foundColony": { "wood": 15, "food": 2 } },
    "economy": { "unrest": { "riotThreshold": -4 } }
  }
  ```

### `show` / `log` / `legal` / `preview` — inspect

```bash
npm run sim -- show [--json] [--player 2]
npm run sim -- log [--tail 30]
npm run sim -- legal [--json]
npm run sim -- preview                          # income projection, itemized
npm run sim -- preview build 0,0 granary        # before/after economics
npm run sim -- preview found -2,1 0,0 slaves
npm run sim -- preview upgrade -2,1
npm run sim -- preview pops 0,0 -2,1 citizens=1
npm run sim -- preview --index 4                # preview the Nth legal move
```

`legal` lists moves in deterministic order with indices for `move index <N>`.
While a player event is pending, resolving it is the _only_ legal move — the
engine blocks everything else, including ending the turn.

### `move` / `end-turn` — act

```bash
npm run sim -- move build <tile> <building>       # marketplace|estate|forum|temple|granary|port
npm run sim -- move found <tile> <srcTile> <pop>  # pop: citizens|freemen|slaves (or c|f|s)
npm run sim -- move upgrade <tile>
npm run sim -- move grow <tile> <pop>
npm run sim -- move pops <src> <dst> <popSpec>    # popSpec: citizens=1,slaves=2 (or c=1,s=2)
npm run sim -- move dole                          # 3 influence for 1 food
npm run sim -- move place-capital <tile> <popSpec>
npm run sim -- move place-colony <tile> <popSpec>
npm run sim -- move resolve [targetTile]          # decline a pop card with move index (see legal)
npm run sim -- move buy-card                      # 2 gold for a development card; play one with move index
npm run sim -- move riot-pop <pop|card>           # a rolled riot's pop: lose it, or a random held card
npm run sim -- move index <N>
npm run sim -- end-turn
```

Tile ids are axial `q,r` coordinates: `0,0`, `-2,1`, `3,-1`. Rejected moves
exit non-zero and print the engine's reasons. Every applied move is appended
to the save's `history`, and new log lines are echoed (income collected,
events drawn, pops arriving).

Income is **automatic** — it is collected at the start of every turn, so there
is no `collect` command. Each collection also draws a player event card, which
must be resolved (`move resolve`) before anything else.

### `auto` — bot play

```bash
npm run sim -- auto [--turns 40] [--policy random|master|slaver|civic|trader]
                    [--seats p0,p1,p2,p3] [--bot-seed N] [--record script.json] [--quiet]
                    [--decisions decisions.jsonl]
```

Plays N player-turns (n seats → n turns per year) from the current save.
Works from any phase — bots will finish a manual setup too. Policies:

- `random` — uniform by move type, then within type (keeps big move families
  from dominating; turns always self-terminate).
- `master` — the cumulative bot and the strongest single policy for whole-game runs.
  - **Score.** Pops are weighted BY TIER (a citizen is worth far more than a slave),
    materials by role, and each open work slot as the slave who could work it. So it
    climbs the social ladder, raises the class buildings, and keeps plains slots for
    the slaves that feed it. Dole moves (and bank moves, where a ruleset keeps the
    bank) enter search; each food the seat is short of now has a price, so it buys what
    it lacks and holds none ahead. Its forecast buys the food later years lack by the
    Dole, so a seat that can pay for imports grows past what its land feeds. On top
    sit its standing authored Laws and a frontier term: the total yield of the tiles
    it could legally found a colony on _next_, so it prefers placements that OPEN
    expansion.
  - **Search.** A within-turn **beam search** (width 2, depth 3), so it values the
    within-turn sequences one-ply misses (build-then-promote chains). It does not
    search through `endTurn`, so the six-turn income projection is state evaluation,
    not income-to-future-action planning. Development cards are played by rule,
    outside the search (see docs/reference/ai.md). A riot on the table has one shared
    handler: it buys the insurance that saves more than it costs and then rolls, and
    answers each pop the roll takes with a card or the pop. Deterministic, so
    record→replay is too.
  - **Assembly.** Every search policy shares its Assembly handler: draw and propose
    useful cards, support coalitions, block a winning rival, and buy affordable
    pivotal votes. It evaluates real engine enactment on clones and reads unordered
    public card composition. Directives score each legal rival target. Assemblies
    convene in Years 2, 4, 6, 8, 10, 12 and 14; `--turns 56` lets the year deck finish.
  - A plan across turns, general opponent replies and multi-hop route planning remain
    future work.
- `easy`, `medium` — master valuing a position by one and by two incomes ahead: the
  difficulty levels, with master as hard (see the AI reference).
- `slaver`, `civic`, `trader` — the master search and shared political scorer with
  different weights. Those weights apply to placement, Idea picks and purchases,
  economic moves and Assembly choices. See the [weight table](ai.md).
- `name:path=value:path=value` — a named bot with some of its numbers replaced, as in
  `master:look.years=2:search.width=2` or `--seats "master:look.years=2,master,master,master"`.
  The numbers and their paths are the bot's [profile](ai.md#profiles). A wrong name or
  path fails with the list of paths. Reports, `perPolicy` cuts and the CSV's `policy`
  column carry the spec with its overrides in path order.

The stepping-stone bots `greedy`, `smart`, `beam`, `political` and `settler` are gone;
master keeps each one's score term or search.

Every search policy answers the offers that name its seat, and the master family
offers on its turn and in a sitting (see [AI](ai.md#trade)). The runner routes by who
may act: a seat an open offer names answers before the turn goes on, and an answer
does not count toward the turn's 30 actions. `--seats` gives each seat its own
answers.

The economic policies project up to six remaining incomes one step at a time through the
canonical active-effect descriptors. Pops on the move arrive before the first of them.
Each step burns suppressed
collections, settles hunger at the projected turn end, and recalculates authoritative
income after projected pop loss. Hunger draws no dice: the projection applies the engine's freemen-first default
(freemen before citizens, from the fullest settlement), the same choice the hunger
card opens with, and never reads or advances future game RNG. At the table the
hungry seat chooses; bots score the legal splits (see [AI](ai.md#hunger)).
Before anyone leaves, a later step buys the missing food through the engine's Dole
(and bank, where a ruleset keeps one) on the projected copy, and the stocks fall by
what was paid. The current turn and setup are not bought for. A projected riot is
charged the riot table's expected loss at the seat's weights, and the pops it is
expected to take leave the projected board once they add up to a whole one.

How the bots work, their limitations, and the path to CPU opponents with
difficulty settings: **docs/reference/ai.md**.

Bot decisions use their own PRNG streams, one per seat (persisted on the save as
`botRngState`), never the game's dice or decks. Changing one seat's policy never changes
which cards come up, nor the random numbers the other seats draw. `--bot-seed N` seeds every
seat's stream; without it they come from the game seed.

`--decisions path.jsonl` appends one JSON object a line for each choice a bot makes, in
order. `new` takes the flag too and starts the file with the opening's choices; `auto`
adds to it. A move the action cap forces is no bot's choice and has no line. The game
plays the same moves with the flag as without. A line holds:

- `seat`, `year`, `turn`: who chose, and when.
- `bot`: the policy's name, a spec included.
- `by`: the part of the bot that answered. One of `offer`, `assembly`, `setup`, `deal`,
  `riot`, `hunger`, `event`, `counter`, `card`, `trade`, `search`, `end`, `random`.
- `chosen`: the command.
- `standing`: on a seat's own turn, the position's `score` and its `terms`, the named
  parts that add up to it.
- `candidates`: where the turn's search ran, the lines it ended with as `moves` and
  `score`. The best line leads when one beat the position; the lines of the last depth
  follow, best first. Under `search` the command is the first move of the first line.
- `best`: the `score` and `terms` of the first line's final position.

### `batch` — balance simulation

```bash
npm run sim -- batch --games 50 [--turns 56] [--policy random|master|slaver|civic|trader]
                     [--mode …] [--board continental|archipelago|scenario] [--ruleset-patch p.json]
                     [--tune-preset low-number-core-v1] [--tune-patch p.json]
                     [--seats p0,p1,p2,p3] [--rotate] [--seed 1000] [--jobs N]
                     [--without-ideas all|id,id] [--restore id,id]
                     [--report .sim/report.json] [--csv .sim/turns.csv]
```

The default batch cap plays the whole year deck, one player-turn a seat a year: **56
player-turns** for fourteen years and four seats, 70 at five. Shorter caps are for partial
experiments. Endings record `finalYear` and `winningTitles` (the titles held by a race
winner). Telemetry includes the opening player-turn and excludes a terminal victory
check with no income. For a full-game gate:

```bash
npm run sim -- batch --games 40 --turns 56 --policy master --seed 1000
```

The balance check plays 60 games on a four-master table (`--games 60`) and 160 on the
mixed table (`--games 40 --rotate`); see [the balance check](#the-balance-check). `--games`
counts base seeds;
rotation multiplies the actual games by four and records that total in `meta.games`.
Rotation is cyclic, not all 24 permutations. Repeating a personality in two seats
counts two finished seat-games per game; `results.perPolicy[name].winRate` uses that denominator.
A neutral `master` fourth seat gives each personality equal exposure.

A rotation that repeats a seating already played is the same game again, so it is
skipped: four identical seats play each seed once, and `a,b,a,b` plays it twice.
`meta.rotations` records the seatings played per seed (1 without `--rotate`), and the
batch prints a line when fewer than four differ.

Uniform and mixed examples:

```bash
example_out=$(mktemp -d)
npm run sim -- new --seed 42 --policy slaver --file "$example_out/slaver.json"
npm run sim -- auto --turns 56 --policy slaver --file "$example_out/slaver.json"
npm run sim -- new --seed 42 --seats slaver,civic,trader,master --file "$example_out/mixed.json"
npm run sim -- auto --turns 56 --seats slaver,civic,trader,master --file "$example_out/mixed.json"
```

Seat choices are command-line options, not new save fields: repeat them on `auto`.
Random openings stay uniform; policy openings use each seat's personality, and
fixed openings keep their scripted placements but score Ideas by seat. `?dev=bots&seed=42`
runs `master` in every browser seat.

Income and the player draw are recorded at turn start, including on Year 14's last
turn. Each hunger choice counts as one hunger turn: it is made when a seat ends its
turn short of food. Riots and revolts are checked at the acting player's turn end, after hunger and
before the handoff, year boundary, Assembly or final tally. A riot roll records
its original player and year even when resolution opens the next turn. The next
income/draw is counted once when that turn opens. A year-card reveal is counted
even when the opener wins before collecting.

Runs `--games` self-contained games (game _i_ uses seed `base+i`), aggregates,
and writes a JSON report plus optional per-turn CSV (one row per
game/turn/player — pivot-table ready). Each game is gathered by itself and the
games are added up in game order, so every figure in the report is built from the
whole batch's game rows, turn snapshots and counts.

Each CSV row is one seat at the start of one player-turn, after the acting seat's
income and before it acts. After a game's turns come four more rows, one a seat, with
`final` set to 1: the state the game ended on. In a finished game no turn row shows
it, since the last turn's effects land after its snapshot. The later
columns sit at the end: `policy` (the
seat's personality that game), `actingSeat`, `winner` (the game's winner, empty for a
capped game), `final`, `belovedHolder` (the seat holding Beloved, empty for none; the
same on all four rows) and `activeLuxuries`.

- `--board` — `continental` (default: seeded random terrain, as in the live game), `archipelago` (the same deck laid as 6 to 9 islands in 3 or 4 groups by a seeded generator, drawn from
  the game seed) or `scenario` (the authored fixed board; `new --opening fixed` falls back to
  it). The old names `shuffled` and `classic` are rejected. Recorded in the report and in saves/scripts.
- Island hopping is the ruleset value `placement.seaReach`, set with `--ruleset-patch`. A
  colony that does not border one of the seat's settlements must lie on a coastal tile
  within that many hexes of one of the seat's coastal settlements, in play and for the
  founding colony at setup (the capital is then the only one, so an inland capital's colony
  must border it). `null`, the ruleset's default, is any shore to any shore. No rule reads
  the board's name; instead the board brings its own patch. `--board archipelago` applies
  `{"placement":{"seaReach":3}}` under `--ruleset-patch`, so a patch that sets
  `seaReach` keeps its own: `4` for hop 4, `null` for any shore. Scenario brings no patch.
  The report's `meta.rulesetPatch` and the save record the applied patch.
- Shared tiles are the ruleset value `placement.maxColoniesPerTile`: 1 by default, a tile
  holds one settlement. `--board continental` applies `{"placement":{"maxColoniesPerTile":2}}`,
  so two rivals' colonies may share a tile and split its slots. A patch that sets the value keeps its own.
- `--years N|open` — the game's length (`victory.years`, 14 by default), folded into the
  ruleset patch. A game longer than the 14-card year deck reshuffles it; `open` plays until
  the race is won, with a safety stop at year 40. `batch`'s default `--turns` follows it.
- `--tune-preset low-number-core-v1` — resolves the shared development preset before
  the batch. Unknown IDs fail. `meta` records the ID and stable full-content hash.
- `--tune-patch` — a dev tune-panel override map (the panel's "Copy patch" output):
  A/Bs building content (costs and effect sizes) and ruleset
  scalars in one run. It applies after the preset; the manual patch and its separate
  hash land in `meta`.
- `--seats p0,p1,p2,p3` — a policy per seat for mixed-policy tables. `--rotate` runs
  each seed through its distinct cyclic seat rotations (four for four different
  seats), cancelling first-player advantage.
- `--without-ideas all|id,id` — takes those National Ideas out of the batch's content.
  With `all` the setup draft is skipped and nothing is bought in play. A partial list
  must leave an Idea for every seat. `meta.withoutIdeas` records the list, and the
  definition ID changes with the content.
- `--restore id,id` — plays the content an agency-package change replaced, for the
  [comparison batches](#comparison-batches) that turn each change off one at a time.
  `manumission` counts each slave three times for unrest again; `capital-works` puts
  Capital Works back among the Ideas, and the report gives it a row once a seat holds
  it; `forum-rites` deals Forum Rites in Rural Messengers' place, every citizen making
  2 influence. `meta.restored` records
  the list, and the definition ID changes with the content. No screen offers it, and
  each id goes once its comparison is read.
- `--jobs N` — plays the games on N worker processes and still writes one report and
  one CSV. The default is 1: every game runs in the command's own process. N is capped
  at the machine's cores less one (the help text gives the number) and at the number
  of games. A free worker takes the next game, so a slow core plays fewer. A game
  depends only on its seed and seating and keeps the index it has in a serial run, so
  the report and the CSV are the same for any N; `meta` does not record N. Progress
  lines count the seeds finished and name the one that finished last, which with
  workers is not always seed order. If a worker stops early the batch stops and writes
  no report.

The report contains:

- `meta.tuningPresetId` / `meta.resolvedContentHash` — the named preset and stable
  fingerprint of the complete effective content package; manual tune metadata remains
  separate
- `meta.seats` — the seats every game played; every cut is over that many seats, and
  `perSeat` lists only them
- `meta.definition` — the exact ruleset/content versions, hashes, and combined definition
  identity used by every game in the batch
- `meta.rotations` — seatings played per seed: 1 without `--rotate`, otherwise the
  distinct cyclic rotations. `meta.seatPolicies` is the base seating only; with
  rotation every per-seat figure mixes personalities, and the summary says so

**Cuts.** Every per-seat and per-personality figure has one shape, a cut:
`{ total, perSeat, perPolicy }`, the same figure over the table, over each seat and over
each personality, whichever seat it sat in. A count is `{ count, perGame }`, where
`perGame` is per game for the total and per seat-game for a seat or a personality. Each
fact is counted once, where the engine records it: commands, buildings and draws from
the reach counts, revolts and authored passes from the engine's counters, Assembly
spending from the stock change.

- `perGame` — one row a game: seed, `termination` (victoryRace|deckExhausted|turnCap),
  `winner` (null for turn-capped games), `leaderAtCap`, `decidedBy`, `winningTitles`,
  `voiceHolder`, `assembliesHeld`, `yearCards` in the order they turned, the game's own
  counts (`voiceTransfers`, `prizesGranted`, `actionCapHits`, `forcedResolutions`), the
  seat→policy map for mixed runs, and `seats[seat]`: everything the seat did that game,
  counted once as it played, and where it stood at the end (final cards and titles, pops
  lost, luxuries, gold, Ideas). `leaderAtCap` is the first seat of the engine's own
  age-end tally, so pops on the move count in its tiebreak. `decidedBy` is `race` (the
  title race), or at the deck's end `titles`, `realm`, `pops` or `seat`, the first
  key that separated the top two seats; null for a capped game
- `terminations` — how games ended (the win rate's denominator context)
- `results` (cut) — finished and capped seat-games, wins and `winRate` (finished games
  only), cap leads and `capLeaderRate`, `winsDecidedBy`, `finalCards` percentiles over
  finished seat-games and zero-filled `finalTitles`. `results.perSeat` is the
  first-player check
- `perYear` — victory-card/pops/food/happiness/gold percentiles (mean, p10, median, p90)
  pooled across games and seats, `influence` as a cut of percentiles, and unrest-tier
  and active-effect shares. Each row is every game's last snapshot of that year: the
  start of the year's last turn, when its seat has collected and not yet acted, so one
  seat in four carries an unspent income, which is why the balance check reads each
  seat after its own turn from the CSV. The Assembly sits in even years only, so
  the steps alternate
- `riots` (cut) — `riots` resolved and `revolts`, `turnShare` (the group's own turns
  that ended on the riot table) and `byYear` rows of `riots`, `revolts` and
  `playerTurns`, so a report can cut the late game. A revolt rolls nothing, so it is not
  in `riots`. The CSV carries the level as `happiness` and the `unrestTokens` count per
  row
- `hunger` (cut) — `hungerTurns` (turns that ended short of food), `popsLost`, and the
  mean idle slaves and their share of all slaves. Which class left at the hunger picks
  is in `reach` as `hunger:freemen` and `hunger:citizens`, one count per pop. The CSV
  carries `slaves`, `idleSlaves` and the running `popsLostToHunger` per row
- `foodPurchases` (cut) — `turnsBegunShort` (turns the acting seat began with food below
  zero, after income) and the food bought in two states: `coveringShortfall` while the
  stock is below zero, `buyingAhead` at zero or above. Each has `bankBuys` (only where a
  ruleset keeps the bank), `doles`, the `food` gained and the `gold` and `influence` paid
- `beloved` (cut) — the balance check's luxury rule, by the holder's personality: `turnsHeld` and
  how often the holder was the luxury leader, both ways of counting a tie.
  `soleLuxuryLeader` needs more active goods than every other seat;
  `luxuryLeaderOrTied` needs at least one good and no seat with more. Goods are counted
  in a Blockade year too, when they add nothing
- `influenceSpent` (cut) — influence paid by sink: `dole`, `ideas`, `calm`, `votes`
  (bought votes), `patronage` (riot insurance), `draws` (the Assembly draw, the price of
  proposing), `repeals` and `demotions`. Each amount is what the seat's stock fell by at
  the purchase, so a price changed by an Idea or a Law is counted as paid
- `trade` (cut) — player trade. Offers and the trades they settled belong to the
  offering seat, answers to the answering seat, units to whichever side moved them.
  `offers` by how they closed: `settled` (accepted, or a counter taken; a settled offer
  is a trade), `withdrawn`, or `closed` with the window (the turn or the preparation
  ended with it open). `settledInSitting`; `answers` by kind (accept, counter, decline);
  `given` and `received` by unit (wood, stone, food, gold, influence, goods, and pops by
  class); `titleChanges` (trades after which a title changed holder); `prices`, what one
  unit of a material fetched where one side was that material alone and the other one
  other stock, by material and then that stock, priced by the seat that sold it; and
  `exports`, the headline: per material, the games in which a seat of the group was the
  one whose land made the most of it (or the least), by its income summed over the
  game's snapshots, and the units that seat sent out a game, given less received. Trade
  works when the most-making seat's figure is positive and the least-making seat's
  negative. The summary prints the trade section only when the batch had offers
- `forced` — action-cap hits and forced resolutions (events, hunger picks and riots).
  The cap counts a seat's actions up to its `endTurn`; the hunger pick and riot choices
  that follow are the seat's own and are not counted, and neither is an answer to
  another seat's offer
- `movesByType` — zero-filled total and per-game counts for every typed legal move;
  this universal table makes missing or unexercised action paths visible
- `activeEffects` — zero-filled observations, per-player-turn counts, and player-turn
  prevalence for every canonical active-effect kind (suppression, hunger, the year
  card, Laws, Ideas, and pending Directives). The shares are over every seat in every
  snapshot, not over acting seats. `hunger` is the food warning (food income or stock
  below zero), not a hunger turn: the summary prints it as "food warning", and hunger
  turns are in `hunger`
- `nationalIdeas[id]` (cut) — setup picks, in-play purchases, finished holder
  seat-games, wins and holder win rate per Idea, including zeroes. Capped games count
  acquisitions but never holder wins. A personality drafts the same Idea most games, so
  read `perPolicy` beside the pooled rate
- `reach` (cut) — zero-filled use counts for every command, building, player card, year
  card, development card (`devDraw:` drawn, `devPlay:` played), Law and Directive
  (proposed and passed), Idea (setup and bought), calm
  payment, bank trade per material, ladder rung, growth, bought vote, riot insurance and
  politician draw, with per-seat-game rates. A hunger pick adds one count per pop sent
  away, by class. The summary prints every item under 0.2 a game as "Low reach". A zero
  is a bot that cannot see the move, a weak move, or a move that does nothing
- `classes` (cut) — slave, freeman and citizen percentiles over every turn snapshot of
  the group's seats
- `drawSwings` — each resolved player card's immediate change in resources, pops and
  Unrest tokens, against that seat's projected income at the draw (`ratio`). That
  income is the next one printed, with food upkeep counted as a gain. `collected` is
  what the seat's stock changed by at this turn's income, under this year's card;
  `collectedMagnitude` sums its gains only; `collectedRatio` is the card's resource
  change over it. Both are empty for a game's opening turn when the setup was not
  observed
- `drawSwingSummary` (cut) — `draws` and those `discarded` for no room;
  `resourceCards` with the percentiles of their `collectedRatio`; `popCards` and
  `popsMoved`; `tokenCards` and `tokensMoved`; and `unchanged` (a loss with nothing to
  take, or no token to clear). Pop and token cards are counted in their own units.
  `eventPops` gives each pop card's pops placed and cards declined, read off the reach
  counts `playerResolve:` and `playerDecline:`. A declined card is no draw swing
- `devCards` (cut) — development cards bought and played, the gold paid for them, and
  each card drawn and each held card played, a game for the table and a seat-game for a
  seat or a personality, read off the reach counts. Happiness and the hand:
  `drawnFree` (free cards drawn), `turnsAtFreeLevel` (the seat's own turns that ended at
  the free card's level, counted with the rule off too), `lostToRiots` (held cards a riot
  took in place of a pop) and `popsSaved` (the pop each of those kept, by class), and
  `traded` (held cards given in trade, by card, to the seat that gave them). Slaves
  held are the `classes` cut
- `buildings`, `upgrades`, `currencyVerbs` (bank, Dole, calm, ladder, cards, riot)
  and `events` (draws by the twelve player-card kinds and eight year-card kinds) are
  read off the reach counts
- `luxuries` — goods claimed and active a game, their mean standing happiness per seat,
  and the end-of-game gold distribution
- `ports` (cut) — the Port rule: Ports `lost` by cause (`riot`, `displaced` by a rival's
  city, `other`), `goodsReleased` back to the board, and who claimed a released good next:
  its former holder (`reclaimed`) or a rival (`rivalsClaimed`)
- `assembly` — `seats` (cut): Laws proposed, authored passes split into Laws and
  Directives, authored Laws standing at the end, votes bought and their gold, Voice
  claims and table-turns held, repeals filed, passed and failed, and passed Directives
  aimed at the seat, and kept Laws: `blockedDraws` (draws blocked when drawn), `lawsKept`,
  `keptLawsPassed` (kept Laws that passed when proposed again) and `lostDrawInfluence`
  (influence paid for draws whose card reached no vote: set aside, or kept and then let go
  or held at the end). Beside it: sittings `held`, `prizesGranted`, `voiceTransfers`,
  `voiceHoldersAtEnd`, `voiceHolderWins`, the authored-pass lead margin and leader
  share, `lawsRemoved` (passed less still standing), the influence spent on votes,
  draws and repeals, and a per-verb breakdown. CSV snapshots include standing
  authorship and whether each seat holds Voice

The balance check's rules read these fields:

- Riots after year 7: `riots.total.byYear` rows for years 8 to 14, `riots` over
  `playerTurns`; `riots.perPolicy` for whose riots they are. Revolts sit beside them.
- Influence: `perYear[].influence.total.median` for years 10 to 14,
  `perYear[].influence.perPolicy` for the build behind it, and `influenceSpent` for
  where it goes.
- Win rates: `results.perPolicy[name].winRate`, with `winsDecidedBy` for how many are
  tiebreak wins.
- Beloved and luxuries: `beloved.total`, under either reading of a tie.
- Draws: `drawSwingSummary`.
- Length and endings: `terminations`, and `perGame[].finalYear`, `turnsPlayed` and
  `decidedBy`.
- Trade: `trade.total.exports`, and the trade commands in `reach`.

The summary prints each of these. The balance check's script,
`docs/reports/simulation/2026-10-26-balance-check/tools/check.mjs`, reads them from a report
and its CSV, adds the runaway-leader rules, and prints each rule with a 95% interval over
seeds and a verdict.

**Economy switches.** Three ruleset values turn player trade's economy on piece by
piece, so the same seeds can play the game before it beside the game after it:
`trade.enabled` (offers and the Assembly's Ready step), `economy.bank.enabled` (the
bank's buy and sell, off by default; no screen offers it) and `economy.baseIncome` (what
each settlement makes on its own, by resource, all 0 by default; `{"economy":{"baseIncome":{"food":1}}}`
is trade PR 2's base food). The economy before trade is
`{"economy":{"bank":{"enabled":true}},"trade":{"enabled":false}}`, passed with
`--ruleset-patch`.

**Deck switches.** Two ruleset values turn the deck's happiness rules off one at a
time, for the comparisons that measure each: `devCards.freeCard` (a free card at a
standing level of `devCards.freeCardLevel`, 3, or higher) and `devCards.riotCard` (a
held card in place of a riot's pop). Both are on by default and no screen offers them;
`{"devCards":{"freeCard":false}}` under `--ruleset-patch` turns the free card off.

**Event switch.** `events.optionalPops`, on by default, lets a seat decline Free Settlers
or Captured Laborers to the bottom of the player deck. `{"events":{"optionalPops":false}}`
under `--ruleset-patch` makes the pop forced again, as before the agency package. No
screen offers it.

**Assembly switch.** `assembly.keptLaws`, on by default, votes the repeals first and lets
a seat seal a blocked Law, which it keeps if the Law is still blocked at its turn.
`{"assembly":{"keptLaws":false}}` under `--ruleset-patch` restores seat order and today's
blocked Laws, as before the agency package. No screen offers it.

**Port switch.** `economy.luxury.needsPort`, on by default, counts a good only while its
holder has a Port beside it, releases it when the last one falls, lets a Port stand beside a
claimed good, and offers a good only to a seat with a Port beside it.
`{"economy":{"luxury":{"needsPort":false}}}` under `--ruleset-patch` keeps a good its
holder's for the game, as before the agency package. No screen offers it.

**Turn caps.** `turnCaps` holds how many times a seat may use the Dole, calm, the ladder
and growing in its turn: 3 each by default, growing per settlement, and Guild Charter
doubles the capital's and closes the colonies'. Null is no cap.
`{"turnCaps":{"dole":null,"calm":1,"ladder":1,"grow":1}}` under `--ruleset-patch` restores
the limits from before the agency package: the Dole unlimited, one calm, one ladder move
and one growth a settlement, and Guild Charter's capital twice. The TUNE panel edits the
caps as numbers.

**Content switches.** The agency package's Law and Idea changes are content, which
`--ruleset-patch` and `--tune-patch` do not reach, so `--restore` turns them off:
`--restore manumission,capital-works,forum-rites` plays all three as they were before the
package.

Identical inputs produce byte-identical reports (minus `meta.generatedAt`), and
the same CSV, whatever `--jobs` is. Compare two patches by running two batches with
the same `--seed` and diffing the reports.

### The balance check

Bot games judged against fixed rules. Each batch runs on the efficiency cores:

```bash
taskpolicy -b node --import tsx src/sim/cli.ts batch --turns 56 --seed 1000 --jobs 4 <table> --report <out>.json --csv <out>.csv
node docs/reports/simulation/2026-10-26-balance-check/tools/check.mjs <report> [<report> ...]
```

`check.mjs` prints each rule's limit, the measured value, a 95% interval and a verdict.

| Table                  | `<table>`                                                                    | Games | Judges                      |
| ---------------------- | ---------------------------------------------------------------------------- | ----- | --------------------------- |
| Four masters, no Ideas | `--board continental --games 60 --policy master --without-ideas all`         | 60    | Runaway leader, level rules |
| Four masters, no Ideas | `--board archipelago --games 60 --policy master --without-ideas all`         | 60    | The same                    |
| Mixed, rotated         | `--board continental --games 40 --seats slaver,civic,trader,master --rotate` | 160   | Win rates, level rules      |

| Rule                           | Limit                                                                                                             | Tables       |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------- | ------------ |
| Riots stay rare                | The riot table is reached on at most 10% of turns from year 8                                                     | All          |
| Influence plateaus             | Median stock grows at most 5 a year, years 10 to 14                                                               | All          |
| Luxuries do not decide Beloved | Beloved's holder is the sole luxury leader in at most 60% of the turns it is held                                 | All          |
| No runaway leader              | The year-5 income leader wins at most 40%; at year 10 the leader holds at most 2.5× the laggard's pops and income | Masters only |
| Every build viable             | Each personality wins 20–45%, a benchmark; one whose whole interval is over 45%, with no bug to explain it, fails | Mixed        |
| Recorded only                  | Hunger, draw swings, game length and the share of games won by the race                                           | All          |

- Year-5 income and year-10 pops and income are read after each seat's own turn that year.
  Income is gross: wood, stone, gold, and food when positive. The laggard counts as at least 1;
  a game with a tied year-5 income lead is left out.
- Intervals are bootstraps over seeds, since a seed's rotations share a board. A verdict whose
  interval crosses its limit is marked "within noise".
- The year-10 stock ratio is retired: realms spend what they earn, so it reads an empty store.
  `check.mjs` still prints it and does not yet compute the pops and income ratios.

### Comparison batches

They measure the agency package and the development deck, each batch on the owner's word.
The baseline is `main` at `d6ebecd`, run from its own checkout; Ventures exists only there, so
the deck-against-Ventures batch is that baseline against today. `d6ebecd` lets rivals share a
tile on every board: add `{"placement":{"maxColoniesPerTile":2}}` on the Archipelago to keep
that difference apart.

**Design.** 40 seeds × four rotations (`--games 40 --seats slaver,civic,trader,master --rotate`,
one `--seed` throughout): 160 mixed games a board, on the Archipelago and Continental, Ideas on,
plus equal-master runs on the same seeds for the leader rule. Keep seeds and seatings paired and
read `perGame[].yearCards`: an extra die roll shifts later rolls, but no deck. Judge with the balance check
above; an interval across a line is neither a pass nor a fail.

Today's default is the full package. Each switch turns one change off against it (JSON goes in
a `--ruleset-patch` file):

| Change                          | Switch                                                                                   | The batch must show                                                                  |
| ------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Optional pops                   | `{"events":{"optionalPops":false}}`                                                      | Who declines; declined slaves that would cross an unrest line; accepted freemen fed  |
| Manumission                     | `--restore manumission`; also with `{"turnCaps":{"ladder":1}}`                           | Proposals and passes, losses on passing, turns to recover                            |
| Rural Messengers, Capital Works | `--restore forum-rites`, `--restore capital-works`                                       | Forum value, where citizens sit, Ideas picked, influence spent                       |
| Assembly order, kept Laws       | `{"assembly":{"keptLaws":false}}`                                                        | Draws blocked when drawn, kept Laws passed, repeals carried, influence on dead draws |
| Port rule                       | `{"economy":{"luxury":{"needsPort":false}}}`                                             | Ports lost by cause, released goods and who claims them, riots after a loss          |
| Calm cap                        | `{"turnCaps":{"calm":1}}`                                                                | Riots and revolts avoided, gold and influence on calm                                |
| Ladder cap                      | `{"turnCaps":{"ladder":1}}`                                                              | Pops moved up or down a turn, slaves held                                            |
| Growing cap                     | `{"turnCaps":{"grow":1}}`                                                                | Pops grown a year, hunger losses, game length, the year-5 leader                     |
| Dole cap                        | `{"turnCaps":{"dole":null}}`                                                             | Food from the Dole, hunger losses, food traded                                       |
| Free card, riot's card          | `{"devCards":{"freeCard":false}}`, `{"devCards":{"riotCard":false}}`, apart and together | The free card's reach by build, year and size; pops saved; rival-card targets        |
| Year forecast                   | None: the full package against `d6ebecd`, once bots read the forecast                    | Whether a warning changes reserves, building or trade and cuts lasting losses        |
| Boards                          | Continental against Archipelago on the same seeds                                        | Hunger, food traded, Ports, wins by seat and personality, race against clock endings |
| Combined                        | The full package against `d6ebecd`                                                       | Both benchmarks, scarcity kept, no build favoured                                    |

Each comparison gets a dated report in [`reports/simulation/`](../reports/simulation/). Once they
are read, delete `--restore` (`src/sim/restore.ts`) and the `capital` scope of the `extraSlots`
effect, which only the restored Capital Works uses.

### `compare`: which bot is stronger

```bash
npm run sim -- compare --a <policy> --b <policy> [--games 200] [--board continental|archipelago|both]
                       [--seed 1000] [--margin 0.08] [--jobs N] [--mode …] [--ruleset-patch p.json]
                       [--years N] [--report path.json]
```

It answers one question: is bot A stronger than bot B? `batch` reports on balance and gives
no verdict. `compare` gives one, and stops as soon as it has it.

**Format.** One against three: A takes one seat and B the other three. Every seed is played
four times, with A in each seat in turn, so seat order cancels. `--board both` plays every
seed on both boards, eight games a seed. Each game is a whole game, as `batch` plays it by
default, and its winner is the engine's. If A plays like B, A wins a quarter of the games.
A game with no winner counts as not won by A.

**Stopping.** After each seed, in seed order, two sequential probability ratio tests read
A's wins: one asks whether A wins 25% plus the margin, the other 25% less the margin, each
against 25% and each wrong at most 5% of the time either way. The run stops when one test
finds its gap or both rule theirs out, and at `--games` if neither happens first.

**Margin.** `--margin` is the gap in win rate the tests look for. The default, 0.08, sets
33% and 17% against 25%, and can tell apart about 8 points of win rate in 200 games. Half
the margin needs about four times the games.

| Verdict         | Meaning                                                        |
| --------------- | -------------------------------------------------------------- |
| `stronger`      | A wins more than a quarter of its games against B              |
| `weaker`        | A wins less than a quarter                                     |
| `no-difference` | Both tests settled on a quarter: no gap as large as the margin |
| `undecided`     | The cap was reached first; raise `--games` or the margin       |

- `--games` is the most games to count. It is rounded down to whole seeds, and the command
  says so.
- The same bot on both sides makes the four seatings one game, so each seed is played once
  and counted for all four seats. A wins exactly a quarter, and the verdict is
  `no-difference` or `undecided`. This is the check on the command itself.
- `--jobs N` plays the games on worker processes, as in `batch`. Seeds are counted in seed
  order and games that finish past the stopping seed are dropped, so the report is the same
  for any N.
- A run that stops early has stopped on a streak, so its win rate overstates the gap. Read
  the verdict first.

The printed summary gives the verdict, the win rate and the time taken. `--report` writes:

- `meta`: both bots, `sameBot`, `baseSeed`, `margin`, `mode`, the cap in whole seeds, and
  for each board its `turns`, `rulesetPatch` and `definition`
- `verdict` and `stoppedEarly`
- `tests`: the two thresholds, and for `stronger` and `weaker` the rate tested (`p1`), the
  log likelihood ratio (`llr`), the hypothesis accepted and the games counted by then
- `totals`: `games`, `wins`, `noWinner`, `winRate`, `wilson95` (a 95% interval taking every
  game as independent) and `bySeed` (A's mean wins a seed, its standard error and the 95%
  interval they give, since a seed's games share a board and a deck)
- `perBoard` and `perSeat`: the same figures for each board and for each seat A sat in
- `titles`: A's mean final titles against the mean of B's three seats
- `perGame`: one row a game, with `seed`, `board`, `aSeat`, `winner`, `aWon`, `decidedBy`
  and each seat's final `titles`
- `timing`: seconds a game and for the run. These change from run to run. Everything else
  is byte-identical for the same inputs, minus `meta.generatedAt`.

A full comparison on the efficiency cores:

```bash
taskpolicy -b node --import tsx src/sim/cli.ts compare --a master --b random --jobs 4 --report .sim/compare.json
```

### `baseline`: does master still play the same

```bash
npm run sim -- baseline [--jobs N]     # check
npm run sim -- baseline --write        # store again
```

Master is what every new bot is measured against, so its play is frozen. `baseline` plays
twelve whole games (seeds 1000 to 1002, Continental and Archipelago, four masters and the
slaver, civic, trader, master table) and compares a hash of each game's commands and final
state with `src/sim/masterBaseline.json`. It prints `same` or `CHANGED` for each game and
exits non-zero when any changed.

Run it by hand before a PR that touches the bots or the engine; it takes about two minutes
on one core and is not part of CI. A change that claims to alter no move must leave all
twelve as they are. A change meant to alter master's play, or a rule change, stores them
again with `--write` and says so in the PR, since every comparison made against the old
master stops being comparable.

### `replay` — regression net

```bash
npm run sim -- auto --turns 24 --record .sim/script.json
npm run sim -- replay --script .sim/script.json [--out .sim/game.json]
```

A script is a save minus its state: seed, mode, patch, and every move.
Replaying rebuilds the game from scratch and asserts every move still applies —
if a recorded game stops replaying cleanly, a rules change moved under it.
Replays are byte-identical to the original run.

## Save file format

```jsonc
{
  "version": 3,
  "engineVersion": "0.1.0",
  "stateSchemaVersion": 33,
  "commandSchemaVersion": 12,
  "seed": 42, // game seed: decks, board draws, table rolls
  "mode": "standard",
  "rulesetPatch": null, // deep-merged over the mode's ruleset
  "definition": {
    "identity": {/* ruleset/content versions, hashes, and combined id */},
    "ruleset": {/* exact immutable rules package */},
    "content": {/* exact immutable content package */},
  },
  "opening": "random",
  "boardLayout": "scenario",
  "botRngState": { "0": 123, "1": 456, "2": 789, "3": 12 }, // where each seat's bot stream is parked
  "history": [{ "player": "0", "command": { "type": "endTurn" } }],
  "state": {/* full HegemonyState — plain JSON */},
}
```

The save is a _recipe_: replaying `history` from its pinned definition and seed
reproduces `state` byte-for-byte. Saves double as shareable bug reports and
balance scenarios. Loading re-hashes the definition and rejects tampering, unsupported
schema versions, or a recipe/state mismatch. The state schema is 33 and the command
schema 12 (`src/game/version.ts`); older recipes are rejected. The save and script
container format is v3.

**Phase 3.6 architecture:** definition pinning, the canonical atomic transition, workflow
actors/projections, stable settlement and transfer IDs, versioned recipes, legacy migration,
and post-transition invariants are implemented. Browser, simulation, and replay submit
intent-only `GameCommand` values; policies receive the acting seat's redacted `PlayerView`.
Replay errors distinguish unsupported history from deterministic command divergence, while
authoritative saves and replay proofs run exact card-zone conservation. Import, parity,
dead-code, formatting, bounded-test, and browser-smoke enforcement is now shipped; see the
[runtime architecture contract](architecture.md).

## Writing tests and scenarios

- `src/game/legalMoves.ts` — `enumerateLegalCommands` / `enumerateLegalOptions` /
  `transition` / `describeCommand`. Import directly (deliberately not in the `rules.ts` barrel).
- `src/game/testing/scenario.ts` — chainable mid-game state builder for tests:

  ```ts
  const G = scenario({ seed: 7, mode: "fastStart" })
    .stackPlayerEvent("player-free-settlers") // rig the next draw (before .opening()!)
    .opening() // scripted 4-player opening → gameplay
    .withResources("0", "wealthy")
    .withSettlement("2", "0,0", "city", { citizens: 2, freemen: 1, slaves: 0 })
    .withHappiness("2", -2) // places the Unrest tokens that bring the level to −2
    .build();
  ```

- `src/sim/runner.ts` — `runGame`/`runTurns`/`playTurn` with hooks
  (`onGameStart`, `onMove`, `onTurnEnd`) for programmatic experiments.

## Determinism notes

- Pass an explicit `--seed`; only the unseeded default uses `Math.random`.
- The game's chance (`state.rng`) is several mulberry32 streams: `dice` for die rolls
  and chance picks (a building destroyed, a held card discarded at random), and one for
  each deck that reshuffles: `years`, `playerEvents`, `devCards` and each politician.
  A draw from one never moves another, so an extra die roll cannot change what a later
  reshuffle deals. The setup shuffles (board, opening decks) run on one chain from the
  seed, and `dice` carries on from it; each deck stream starts from the seed mixed with
  its own constant.
- Bot RNG (`botRngState`) is one more stream per seat, from the bot seed and the seat.
  The runner hands a policy the acting seat's stream, also when that seat answers an
  offer or votes on another seat's turn.
- Every stream is persisted, so any command sequence is reproducible.
- The engine ends games for real: the victory race (hold enough cards at your
  turn start) or deck exhaustion set `phase: "gameOver"` with a `gameOverReason`.
  The `--turns` cap is only a ceiling for truncated experiments — a turn-capped
  game is recorded as `termination: "turnCap"` and is NOT counted as a win.
- `batch` trims each game's log to 200 entries without changing entity IDs or rules
  outcomes. `auto` and manual play never trim, so saves stay byte-replayable.
