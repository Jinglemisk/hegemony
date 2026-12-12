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
  Vitest suite once, production build, and one deterministic Chromium smoke journey.
