# The dial sweep

Date: 2026-12-11 to 2026-12-12. Code: `feat/sim-compare` at `b68f1df` (#212). The seven
comparisons ran one after the other on the efficiency cores (`taskpolicy -b`), four workers.
Each took 18 to 63 minutes, but one sat through a night with the lid closed.

## Question

Which of master's numbers make it weaker when turned down, and by how much? The answer picks
the dials for the difficulty settings: one fair bot with plain limits.

Archipelago is the principal board. Its figures lead here and Continental's are a side note.

## Data

Every comparison seats one changed master (A) against three unchanged masters, in each seat in
turn, on the same seeds on both boards. An equal bot wins 25%. A comparison stops when it can
call A stronger or weaker by 8 points or more, or call no gap that large, and otherwise at 200
games.

| Name             | A is master with                         | Master's own value |
| ---------------- | ---------------------------------------- | ------------------ |
| `years-1`        | `look.years=1`                           | 6                  |
| `years-2`        | `look.years=2`                           | 6                  |
| `years-3`        | `look.years=3`                           | 6                  |
| `search-quarter` | `search.width=1`, `search.depth=3`       | width 3, depth 4   |
| `search-half`    | `search.width=2`, `search.depth=3`       | width 3, depth 4   |
| `opening-best-5` | `opening.amongBest=5`                    | 1                  |
| `opening-best-2` | `opening.amongBest=2`                    | 1                  |

- `look.years` is how many incomes ahead the bot values a position.
- `search.width` and `search.depth` size the search that plans one turn's moves.
- `opening.amongBest` picks the opening settlement at random among that many best spots.

```bash
taskpolicy -b node --import tsx src/sim/cli.ts compare --a "master:look.years=1" --b master --games 200 --board both --seed 1000 --jobs 4 --report <name>.json
```

The seven reports are in the [folder](2026-12-12-dial-sweep/), one `<name>.json` each.
Intervals are 95% Wilson intervals over games.

## Summary

- **Forecast length is the difficulty dial.** At one or two years ahead the bot wins about 10%
  of games and both comparisons stopped early as weaker. At three years it is level on
  Archipelago.
- **Search size is not a dial.** A quarter or a half of the search wins as often as the whole
  one.
- **The opening is a dial on Archipelago only.** Picked among the best five spots, A wins 15%
  there and 27% on Continental.

## Every comparison

| Name             | Verdict       | Archipelago                  | Continental     | Both            | Final titles, A against a B seat |
| ---------------- | ------------- | ---------------------------- | --------------- | --------------- | -------------------------------- |
| `years-1`        | weaker        | 3 of 28, 10.7% (3.7–27.2%)   | 2 of 28, 7.1%   | 5 of 56, 8.9%   | 0.57 against 0.82                |
| `years-2`        | weaker        | 5 of 32, 15.6% (6.9–31.8%)   | 2 of 32, 6.3%   | 7 of 64, 10.9%  | 0.66 against 0.78                |
| `years-3`        | undecided     | 25 of 100, 25.0% (17.5–34.3%) | 15 of 100, 15.0% | 40 of 200, 20.0% | 0.69 against 0.75               |
| `search-quarter` | undecided     | 26 of 100, 26.0% (18.4–35.4%) | 29 of 100, 29.0% | 55 of 200, 27.5% | 0.80 against 0.73               |
| `search-half`    | no difference | 19 of 92, 20.7% (13.6–30.0%) | 25 of 92, 27.2% | 44 of 184, 23.9% | 0.78 against 0.76               |
| `opening-best-5` | undecided     | 15 of 100, 15.0% (9.3–23.3%) | 27 of 100, 27.0% | 42 of 200, 21.0% | 0.65 against 0.78               |
| `opening-best-2` | undecided     | 31 of 100, 31.0% (22.8–40.6%) | 25 of 100, 25.0% | 56 of 200, 28.0% | 0.83 against 0.70               |

The verdict is the pooled one, over both boards. "Undecided" means the 200-game cap came first.

## What the results say

**Forecast length.** The two short forecasts were called weaker on both boards together, so
their Archipelago samples are 28 and 32 games and the intervals reach 25%. Three years is level
with six on Archipelago (25 of 100) and weaker on Continental (15 of 100). The Archipelago-only
runs below settle the short forecasts on the principal board.

**Search size.** No comparison found the smaller search weaker. `search-half`'s Archipelago
figure, 20.7%, sits below `search-quarter`'s 26.0%, which a real effect of search size would not
produce; it reads as chance. See the next section for why the search matters so little.

**Opening.** Among the best five is a handicap on Archipelago, where the interval ends below
25%. Among the best two came out above 25% on Archipelago. Either that is chance, or master's
first choice of opening spot there is not its best. A second run on fresh seeds is below.

## Why search size matters so little

Three saved Archipelago games of four masters (seeds 1000 to 1002) were replayed. At every
position where master's turn search decided, other search sizes were asked what they would play.
Where one disagreed, both turns were played out and scored with master's own score.

```bash
node --import tsx docs/reports/simulation/2026-12-12-dial-sweep/tools/search-agreement.mts <save.json> ...
```

- **The search decides little.** Of 1,483 commands, 557 went through the search: 409 moves and
  148 turn ends, which is 2.8 moves a turn and about 34 a seat a game. Assembly votes, made by
  rule, are another 470.
- **A smaller search plays nearly the same.** The table counts positions where a search size
  picks a different move, and how its turn then ends by master's score. A move is worth 129
  points on average.

| Search           | Picks a different move | Turn ends worse | Same | Better | Points lost each time |
| ---------------- | ---------------------- | --------------- | ---- | ------ | --------------------- |
| Width 1, depth 1 | 96 of 557 (17%)        | 78              | 11   | 7      | 17.0                  |
| Width 1, depth 3 | 71 of 557 (13%)        | 51              | 11   | 9      | 9.5                   |
| Width 2, depth 3 | 38 of 557 (7%)         | 23              | 7    | 8      | 3.9                   |
| Width 6, depth 6 | 53 of 557 (10%)        | 13              | 5    | 35     | −9.8                  |

So a quarter-size search changes about four of a seat's moves a game, each for a loss under a
tenth of a move's worth. The search plans inside one turn, and the score it climbs is set by the
forecast, which is where the strength is. A larger search does find turns the score likes better;
whether those win games is the question for the width 6, depth 6 run below. Continental's three
games give the same shares.

## Still open

Queued on Archipelago only, 200 games at most each: the three forecast lengths, a one-move
search (width 1, depth 1), a double search (width 6, depth 6), and both opening settings on fresh
seeds (from 2000). Their results are added here when they finish.
