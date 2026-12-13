---
status: proposed
phase: "post-v2"
updated: 2026-12-13
---

# Two to five seats

## Outcome

A table of two, three, four or five seats, chosen in the lobby, on the same board. Four stays
the default. Waits for the owner's review of this plan before any of it is built.

## Decided (owner, 2026-12-13)

- Two to five seats.
- The same board at every count: 36 land tiles and the Oracle. Crowding is part of the count.
- Luxury goods default to 2n − 1, capped at the seven goods that exist: 3 at two seats, 5 at
  three, 7 at four and five. The lobby's goods setting can still change it.
- Victory minimums stay as they are. A batch, on the owner's word, may tune them per count.
- The fifth seat's coin and glaze: options generated in the existing coins' style (asked
  before running image generation), the owner picks.

## How it would work

The seat count is a ruleset value, so a game's definition pins it and replays stay exact. A
four-seat game keeps today's definition hash: the value is absent from the built-in rulesets
and read as four, the same way the island limits are.

- **The seat list.** `PLAYER_IDS`, a module constant read in 32 engine, sim and client files,
  becomes the match's own list (`seatsOf(G)`); `PlayerId` widens to five ids. Every loop over
  seats (income, the year turn, projection, invariants, deals, trade, victory, the Assembly's
  power, bot observation) reads the match's list.
- **Order.** Setup snakes over n seats (1 … n, then n … 1); the turn and the year opener
  rotate over n.
- **State.** The state schema goes to 34 for the wider seat id; older saves and scripts are
  rejected as today.
- **Identity.** The identity table grows to five coins and five glazes; the lobby shows a seat
  row for each seat in play, the count picked as words ("Seats 2 3 4 5").

## Open questions

1. **Two seats in the Assembly.** Every vote is one against one or unanimous, so a proposal
   passes only when the other seat agrees (or on a tie, if `tiesPass` is on). Keep that, turn
   `tiesPass` on at two seats, or give the proposer the tie?
2. **The development deck at five seats** runs out sooner: keep its size, or add copies?
3. **Bot cost at five seats.** Master's search scores rival replies; one more rival makes each
   turn slower. If a browser turn passes about a second, cut the search at five or accept it?

## Order of work

1. Engine: the seat count in the ruleset, the match's seat list, setup and rotation over n;
   invariant and replay tests at two, three and five seats. No screen yet.
2. Bots and sim: `--seats N`, telemetry by count, bot timing at five.
3. The fifth coin and glaze, for the owner to pick.
4. Frontend at n seats: the lobby's seat rows, outliner, top bar rivals, View as, the
   chronicle's filters, trade partners, the sitting's rows, the Victory drawer and game over,
   each checked at five seats for fit with nothing moving.
5. Batches per count, on the owner's word only.

## Three-axis parity

- **Engine / backend:** seat count in the ruleset; every seat loop reads the match's list;
  setup and rotation over n; goods default by count; tests at 2, 3 and 5 seats.
- **Frontend:** the lobby's count and seat rows; every surface that lists seats laid out for
  two to five; the fifth coin and glaze on the map and in the shell.
- **Simulation & AI:** a sim flag per count; bots observe and plan for n rivals; timing at
  five; batches on the owner's word.
