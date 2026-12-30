# Runtime architecture contract

Hegemony is one React/Vite application around a deterministic TypeScript engine. The
repository remains a single package until a server runtime exists, but its runtime boundaries
are already explicit and mechanically enforced.

## Pure engine

Production code under `src/game/` owns rules, state, legal options, transitions, projections,
versions, and invariants. It cannot import React, browser globals, client/dev adapters,
simulation code, Node APIs, or persistence/server frameworks. New matches receive an injected
seed; the engine never creates ambient entropy.

Each match pins one immutable `GameDefinition` containing the exact ruleset and content
identity. Stable entity IDs, schema versions, definition hashes, and the original seed travel
with save and replay recipes.

A match seats two to five (`ruleset.seats`, four when absent). Every loop over seats, in the
engine, the bots, the sim and the client, reads the match's own list (`seatsOf`, from
`src/game/seats.ts`), never a fixed one; a record keyed by seat holds only the match's seats,
and an invariant checks the players are exactly those. A four-seat state is byte for byte what
it was before the count existed, so the state schema did not move.

## One command boundary

Browser, simulator, and replay consumers submit intent-only `GameCommand` values through
`transition(definition, state, actor, command)`. Costs, eligibility, random outcomes, and
effective effects are derived inside the engine. A successful transition publishes a new state
and typed events; a rejection leaves the input byte-identical.

A bot's search tries moves it will not make through `transitionForEval(state, actor, command)`.
It runs the same rule code on a private mutable copy of the match (`copyForEval`) and skips the
invariant check, freezing and events, so its result is for scoring only and is never published.
The copy shares what no rule edits in place: the definition, the ruleset, cards and log lines.

Actor eligibility is workflow-aware rather than synonymous with `currentPlayer`, allowing the
Assembly and future trade negotiation to admit multiple seats safely. `projectForPlayer` and
`projectForSpectator` redact private cards, deck order, every RNG stream, and private decisions before
state reaches a consumer. AI policies receive the same fair player observation vocabulary.

## The lobby

Before a match, the lobby (`src/lobby/`) seats the table and sets the game: how many seats (two
to five, four by default), who plays each seat
(a person at the screen, a bot of a level, or someone online), each seat's name, coin and glaze,
the board and seed, and the rules: start, length (Open included), victory cards to win, luxury
goods and their placement, base income, and each board's own (the Archipelago's two word presets, islands and spread, each binding
the generator's limits and the sea reach to numbers measured on generated boards;
Continental's colonies per tile and leapfrog). `rulesetPatch` is the one place those choices
become rules, read by the lobby's board and by match creation. The island limits live in the ruleset's
optional `archipelago` field, absent in every built-in ruleset, so default games, saves and
scripts keep their definition hashes. The seat count is the same kind of field, `seats`, read as
four when absent and patched in only at another count. The table holds exactly that many seats; a
smaller count drops the last seats (never an online member's), a larger one adds bots in the free
coins and glazes, and the goods follow the count (`defaultGoods`, 2n − 1 up to seven) unless the
table chose its own. The turn timer is a table setting, not a rule: the engine
never sees it. When a person's turn runs out, the client ends it through the sim's forced end
(`forceEndTurn`), which answers a pending choice with its first legal option, so the timeout is
ordinary commands and replays like any turn. It has the engine's shape: one pure
`reduceLobby(state, actor, command)` that checks the actor's right to each change, so the game
server can run it unchanged and broadcast the result. The host sets the rules and the host's own
seats; an online member joins an open seat, dresses only that seat and marks it ready; a changed
rule clears every ready mark. `matchRecipe` turns the lobby into what match creation takes. Names
go into the engine state; coin, glaze and blazon are presentation, seated once per match in the
client's identity table (`seatTheTable`). The browser runs the reducer locally and keeps the host's
last table per browser; online seats wait for the server.

## Integrity and compatibility

Post-transition invariants cover settlement indexes, population and transfers, card zones,
Assembly state, Idea ownership, stable definition identity, and compatibility versions. Saves and scripts
distinguish unsupported historical versions from deterministic replay divergence. Supported
recipes replay byte-for-byte. State schema 33 and command schema 12 are current. Older saves and scripts are
rejected. Assembly proposals name no replacement; a vote purchase names gold or
influence. Idea commands name the Idea and New Settlers' optional pop/settlement choice. A hunger
choice names one settlement and class per pop that leaves. House items and vetoes are gone. Event resolution takes only an optional
settlement target, or a decline for a pop card; buying a development card takes nothing, its cost read from the
ruleset, and playing one names the card and only the choice it asks for. A trade names a number of
cards on each side, and the giving seat's places name the cards it picks.

## Mechanical gates

- ESLint enforces engine imports, runtime globals, hook correctness, and a zero-warning ratchet.
- Behavioral parity tests exhaustively prove browser command construction and byte-identical
  browser, simulator, replay, and direct-engine execution.
- Knip rejects unused files, exports, types, dependencies, and unlisted binaries.
- Prettier gates source and living documentation; `docs/reports/` keeps its own formatting.
- CI runs typecheck, documentation checks, lint, formatting, dead-code analysis, the bounded
  Vitest suite once, and the production build. It runs no browser: `src/journeys.test.tsx`
  plays whole journeys through the app without the map, and whoever changes a screen checks
  it in a real one.
