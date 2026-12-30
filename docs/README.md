# Hegemony documentation

Start here. The player guide is [rules.md](../rules.md) at the repository root.

- [Roadmap](roadmap.md) — the owner's paths and the binding contracts.
- [Questions](questions.md) — the only place for open owner questions.
- [`plans/`](plans/) — work not yet shipped, one plan per path.
- [`reference/`](reference/) — how the game and its tooling work today.
- [`reports/`](reports/) — sim comparison baselines.
- [`lemme/`](../lemme/SKILL.md) — the pre-launch work map, one file per item. Open it with `lemme open`.

## Plans

| Plan                                             | Status    | Path                                                              |
| ------------------------------------------------ | --------- | ----------------------------------------------------------------- |
| [Improving the bots](plans/outcome-driven-ai.md) | `active`  | Bots: one new bot that plays to win beside master                 |
| [Development deck](plans/development-deck.md)    | `ready`   | Second pass at the deck and the card system                       |
| [3D map, second pass](plans/map-second-pass.md)  | `active`  | Built; the owner's calls on it are open                           |
| [Game settings](plans/game-settings.md)          | `blocked` | Mostly in the lobby; the rest after card balance                  |
| [Seat count](plans/seat-count.md)                | `active`  | Built; deck numbers, fifth seat's art and batches await the owner |

Every file in `docs/plans/` must appear in this table. A plan has frontmatter (`status`:
proposed, ready, active or blocked; `phase`; `updated`) and a `## Three-axis parity` section
with `Engine / backend`, `Frontend` and `Simulation & AI` lines.

## The rule for shipped work

When work ships, its lasting facts go into [rules.md](../rules.md) (player rules) or the
matching `reference/` file (engine, bots, UI, tooling), and its plan is deleted. No dated
logs, no shipped lists, no archive: git history keeps the past. A report is deleted once
nothing compares against it.

## Owner questions

A question in [questions.md](questions.md) has context, options, a recommendation and an empty
`Answer:`. Once answered, fold the result into the plan or reference it affects and delete the
question in the same change.

Run `npm run docs:check` before submitting doc changes. It checks plan metadata, this table,
question format, root layout and that every local link resolves.
