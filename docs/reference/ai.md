# Bot players

The bots are simulation policies for balance batches and browser development.
`slaver`, `civic` and `trader` are weight vectors over the shared
political scorer and master search. They are not separate implementations.
The [bot plan](../plans/outcome-driven-ai.md) holds the work still to do.

## Contract

`Policy.choose(view, commands, rng)` receives the acting seat's `PlayerView` and
engine-enumerated commands. Costs, yields, capacity, happiness, Ideas, Laws and
victory titles come from engine selectors. Each hypothetical action runs the engine's
rule code through `transitionForEval`: the command applied to a private copy of the
match, with no invariant check and nothing frozen. Execution uses the canonical
transition in the browser and sim.

The view hides the seed, game RNG, the draw order below next year's card, and rival
private Assembly cards. Bots see next year's card but do not use it yet. Setup Idea picks are public as they land. Choices are pure functions of the view,
commands and injected bot RNG, the acting seat's own stream. Placement and Idea ties use
that stream; ordinary search ties keep enumeration order. Bot randomness never changes the
game's card or die streams, nor another seat's bot stream. `?dev=bots` still uses `master` for every browser seat.

`choose` takes an optional fourth argument, a sink for one record of the choice
(`src/sim/decision.ts`). A record holds the seat, year and turn, the bot's name, the
part of the bot that answered (`by`) and the command chosen. On a seat's own turn it
also holds the position's score by its named parts, and where the turn's search ran,
the lines the search ended with and the parts of the first line's final position. The
parts add up to the score. Without a sink a bot works out none of this, and a sink
never changes what is chosen or what the seat's stream draws.

## Policies

- `random`: choose a move type uniformly, then a command within that type.
- `master`: the smart score (class, material, work-slot and luxury values) plus
  standing authored Laws (the political score) and the one-step expansion frontier,
  searched with a width 2, depth 3 beam within the current turn.
- `easy`, `medium`: master valuing a position by one and by two incomes ahead, not six.
  They are the difficulty levels until the new bot replaces master; master is the hard
  level. Against three masters on Archipelago, easy wins about 10% of games and medium
  about 16%, where an equal bot wins 25%
  ([dial sweep](../reports/simulation/2026-12-12-dial-sweep.md)). The TUNE panel's seat
  menu offers them.
- `slaver`, `civic`, `trader`: master with the following initial weights.

The stepping-stone bots `greedy`, `smart`, `beam`, `political` and `settler` measured
those parts one at a time and were removed on 2026-11-01. Older reports still name them.

### Profiles

Every number a bot plays by is in its profile, in `src/sim/profile.ts`, each with a
comment on what it does: the horizon, the beam, the weights below, the score's charges,
and the opening, Assembly, trade and Idea thresholds. The values this page quotes are
the default profile's. `master` is the default profile. `slaver`, `civic` and `trader`
are the default with their own weights and with the frontier term counted in the score
they play the Assembly by. Game rules are not in a profile: they stay in the ruleset.

A policy is named by a spec: a bot's name, or the name and the numbers to replace.

```text
master
master:look.years=2:search.width=2
slaver:weights.pops.slaves=5:trade.margin=2
```

Colons part the overrides, so a spec fits in `--seats`, which splits on commas. A path
is a number's place in the profile and a value is a number. An unknown name or path, or
a value that is no number, is an error that lists the paths. Reports name a policy by
its spec with the overrides in path order, and the same spec is the same bot.

Bots with different profiles can play in one game: a bot's profile is in force while it
chooses and no longer. A number stored in a profile stands alone. The charge for food
short now was sized for six years of forecast and does not move with `look.years`.
Where a seat reads every seat by the public score, and where an estimate is sized at a
default weight, the default profile's weights are used whatever the seat's own.

Slaver, civic and trader are frozen: they stay as sparring partners for comparisons and get
no new work. The [bot plan](../plans/outcome-driven-ai.md) builds one bot with no
personalities.

| Weight                | Master | Slaver | Civic | Trader |
| --------------------- | -----: | -----: | ----: | -----: |
| Slave                 |    1.2 |    4.5 |   1.2 |    1.2 |
| Freeman               |      2 |    1.5 |     2 |      4 |
| Citizen               |      3 |    1.5 |   4.5 |    1.5 |
| Food                  |    0.4 |    0.4 |   0.4 |    0.4 |
| Wood                  |    0.6 |      1 |   0.5 |    0.5 |
| Stone                 |   0.85 |      1 |   1.2 |    0.7 |
| Gold                  |      1 |    0.8 |     1 |    1.8 |
| City                  |      6 |      8 |     6 |      6 |
| Colony                |      3 |      4 |     3 |      3 |
| Standing happiness    |      6 |      4 |     8 |      6 |
| Influence             |      2 |      2 |     3 |    1.5 |
| Claimed luxury        |      6 |      6 |     6 |      9 |
| Standing authored Law |      8 |      4 |    16 |      4 |
| Frontier              |      2 |      2 |     2 |      2 |

Population, city and colony weights are multiplied by 10. Projected materials
and latent work are multiplied by 10/8. Influence, happiness, luxury and Law
weights apply directly; every held victory card is worth 120 for all personalities.
Pops on the move count in the population sum. The standing-level cap is the
Beloved minimum plus two. A starved pop costs every build the same; a riot and a
revolt are charged at the build's own weights.

A slave with no slot to work carries half the slave weight. It is still a head for
Demos and the tiebreak and can be moved or promoted, but it makes nothing and
costs the level like any other. At the full weight an idle slave was worth as much
as a working one, so filling an open slot with it paid nothing: with the move's 1
food it scored below leaving both as they were. A slave on the move is read where
it is going: it works there if a slot is open.

A claimed good's +2 is priced by the level weight, point for point with a Temple.
The luxury weight is what comes on top: 6 a good, so a good is worth 18 where two
Temples are worth 12. It pays for what the level term cannot see: a good keeps
its worth past the level cap, where Beloved is decided, and a good claimed is one
no rival can claim. The weight was 36 until Step 18, sized against v1's Port price.

The slaver values slaves, Estates' real production, yielding slots and expansion.
The civic values citizens, Forums' influence, Temples and standing Laws toward
Voice. The trader values freemen, Marketplaces' gold, Ports and luxuries. Buildings
have no personality bonus: their changes to income, slots and happiness carry
the value. Each build trades with the other seats and plays development cards by rule
(see Trade and Development cards).

## Search and forecasts

All optional economic actions enter search, including the Dole, calm and Ideas, and
unit bank buys and sells where a ruleset keeps the bank. Trade does not: an offer is
composed and its answers are other seats', so it is played by rule. Development cards
do not either: a draw is unseen, so they are played by rule too. A seat has one move a turn, so the engine
offers a few bundles for each pair of settlements: one pop of a class, all of a
class, everyone, and as many slaves as the target has slots open. The last is the
one that puts two of four idle slaves to work. A riot on the table has its own
handler, below; search never evaluates the live riot roll.

No searched action reads the game's RNG. Equal positions at the same depth are
expanded once. Scores are shared across depths within one decision, keyed by the
economic fields that can change during that search. Logs and the last roll display do not distinguish
positions. When the only optional first move already improves the score, return
it immediately: deeper search cannot change that first move. A costly first move
still gets the full search to find a later payoff. Width, depth, odds and tie order
stay unchanged.

A decision also keeps what its states share. Where each seat may found a colony is
read once for each layout of settlements, since most moves a search tries move no
settlement. A forecast reads what a turn end sets off once for each count of Unrest
tokens and calm, and what a riot takes once, until it changes the pops, the Laws or a
Blockade. The purchases a seat lists at one price share the score of the state that
holds that price. None of this outlives the decision or changes a score.

Forecast at most six incomes, bounded by the years remaining. This year's card
applies only to a seat that has not collected; later incomes use printed values.
The projection checks the current turn end, with calm and the current year card
still active, even when no future incomes remain. Every projected turn end, the current
one included, settles engine hunger first (one pop per missing food, freemen first), so a
bot sees a shortfall in its own turn and can buy food. Pops on the move arrive before
the first forecast income. Until then the current check reads them as the engine does:
their slaves count for the level and hunger cannot take them. It runs deterministic
revolts, runs a riot at its table's expected loss, and recalculates income after pop
losses or the year's card expires. Otherwise it reuses income through the horizon;
stocks and tokens do not change printed yields. It assumes no future card or token
changes.

On a later forecast turn the seat buys the food it is short of before anyone
leaves: by the Dole, or from the bank where a ruleset keeps one, through the engine's
own commands on the forecast's copy, the cheaper first by its own weights. Only what
it cannot pay for starves. The influence leaves the forecast stocks, so a realm fed by
the Dole is seen to hold less. Before this every eater beyond what the land grew
starved in the forecast whatever the seat held, and no build grew past its food
line. Two turns are left out. The current turn is not bought for: that food the
seat has to buy itself, now, by the Dole or a trade. And setup buys no food: it picks
land for fourteen years and the forecast sees six, so a starting store and six years
of income would make any site look fed. The forecast does not trade: what a deal is
worth is weighed before it is offered (see Trade). It buys as if the Dole had no
per-turn cap: planning within the cap of three is left for the
[bot work](../plans/outcome-driven-ai.md). In play a bot never takes a fourth Dole, since it picks from the legal moves.

On a later forecast turn the seat also buys calm when its level stands at the riot
or the revolt line and one calm moves it off: once a year, through the engine's calm on
the forecast's copy, the cheaper payment first by its own weights, from the forecast
stocks and after the food. Before this a slave past the standing level read as a
riot in every year of the forecast whatever the seat held, so no realm kept more
slaves than its Temples and goods covered: four masters bought calm 0.35 times a
seat-game with 2 influence in hand on 80% of their turns. The same two turns are
left out: this turn's calm is the seat's to buy, and setup buys none.

The master and the three personalities also count what a seat is saving toward. At
each choice the seat lists every building, upgrade and colony a full store could buy,
with what each would add to its score where it holds the price and no more. A state
is then worth the best of those still open, for the share of the forecast left once
its stocks and their income reach the price: the next year at the soonest, so buying
is always worth more than holding the price, and never where the realm is short of a
material it makes none of. Before this a stock was worth its flat weight whatever it
could buy, and the search plans inside one turn, so nothing made wood worth cutting
toward a Granary four years off. Four masters cut 0.2 wood a turn, sold two fifths of
their stone to the bank and stood at four settlements from year 2. The other policies
are left as they were, so the earlier comparisons between them still hold.

Past the six-year horizon the forecast follows only the food and what pays for it, to
the game's last year: the closing income each year, the shortfall bought the same way,
and a pop gone for each food the stocks cannot pay for. It reports them as
`starvedAfterHorizon`, each counted by the share of its remaining incomes that the pop
misses, and the score charges them at the starved-pop weight. So a seat does not grow
an eater its gold feeds for six years and loses in the seventh, and it still feeds the
pops it has for as long as it can pay.

A realm that buys its food each year also keeps one year's purchases in hand
(`leanYearValue`). Drought stops the plains' food and Piracy the freemen's gold; in
such a year the income that pays for the shortfall does not come. Each food of the
standing shortfall that the seat's food, gold and influence could not cover is charged
as a pop lost, weighted by the share of those cards in the year deck. A realm its own
land feeds is charged nothing.
Influence uses projected income too, so a Forum pays back
through its actual citizen column; Civic Tradition needs no duplicate future bonus.

Every search bot also forecasts the next sitting (`lawRisks`). A Law can be
repealed at any sitting after the one that follows its own, so a realm a Law feeds has
to be ready before that sitting. For each standing Law the next sitting may strike, the
seat asks what the Assembly handler would do: whether any seat, itself included, would
file the repeal (the one it values most, past the repeal threshold, with the influence
for the speech by then: what it holds and a year's income for each year until the
sitting) and whether the house would carry it, every seat voting by the handler's rule
and the seats other than this one buying votes, for the side they favour, where the
outcome moves them enough. A
seat that will move a repeal readies for it too: on seed 1000's mixed table the civic
moved Grain Levy's repeal and was four food short the year it fell. The seat's own bought
votes are left out: they are its answer at the sitting, and counting them would let it
spend that gold now. A repeal that carries whatever is bought counts as certain, one
that falls whatever is bought as nothing, and one the bought votes decide as even.
Every seat is read by the public political score, as personalities are hidden.

The seat then scores each state in both futures: the forecast runs again with the Law
gone from the sitting's year on, and the score moves toward that forecast by the chance
the Law falls. With no Law at risk the score is computed exactly as before, to the last
bit, so seeded games and the comparisons between policies are unchanged until a
forecast fires. Each Law at risk adds one forecast to every state scored, and the
forecast itself scores every seat once with each exposed Law struck: seed 1000's mixed
table took a quarter longer with it when it was added. The engine says what losing the Law costs, so no Law is named: Grain
Levy's freemen eat again, a price Law's Dole or calm costs its old price. A realm that
would go short without the Law buys or keeps the food it needs, and one that would not
does nothing. Before this the trader grew freemen Grain Levy fed, kept its income in
gold, which buys no food without a bank, and starved when the Law fell: about 370 of
the 857 pops it lost to hunger on the 2026-10-26 balance check's mixed table. The
forecast does not adapt in the future without the Law: a realm that could only stay fed
by demoting its freemen is seen to lose them. A Law pushed out by a fifth Law or by a
new price Law is not forecast, and neither is a seat buying votes to defend a Law.

Engine queries reuse what frozen content and a frozen ruleset decide: the effects of
a set of standing Laws and Ideas, the ruleset those Laws leave, a settlement's income
lines without their wording, the land and shore of a board. Each is kept by the value
of what it was read from, so a copy made for a hypothetical finds it as a published
state does. A tile's position is remembered and checked against its id on every read.
Mutable content and rulesets, as in a test, are read afresh. Definition checks unwrap
unchanged draft aliases before hashing. These caches remove repeated work from tried
moves and forecasts without changing rules or saved state.

A projected lost pop costs 60, above every personality's population weight.
There is no food reserve. Hunger is settled at turn end, so a seat that income
leaves short buys food on that turn at the same price: food held ahead of the
shortfall buys no safety, and the forecast buys the same food in the year it is
needed, so buying it early scores nothing. Each food a seat is short of now also
costs 434, on top of the pop the forecast sees leave. The forecast counts pops lost
and not when. So a seat whose gold could not feed everyone through the forecast
let pops go while it could still pay. At the old charge of 14, with 20 gold and
six short, it bought four food and kept 12 gold for the others; with no charge,
with 4 gold and three short, it bought wood. The charge outweighs the most one
food bought now can cost the rest of the score. The forecast buys each year's food
until the stocks run out, and the pop fed now eats in every later year, so the food
he eats and the price paid now can each be one more pop lost the year the stocks
run out: a pop a year, 360. The lean-year charge moves twice, for the mouth fed and
the cover spent: at most 60, for the civic's citizens. The dearest price is the
civic's Dole, 9. At 74, which counted one pop and the Dole, three citizens one food
short with 30 influence were fed only until the store ran out and then all three
left, so every build ended its turn and let one go. A seat that can pay now feeds
its pops first. From zero food its search can
reach the slave that would feed them; from six short it cannot. A short seat also
funds the Colonists' Voyage: its 2 gold bring 1.5 food on average. There is no
hard-coded order between the Dole, a trade and the Voyage.
Latent slave slots count only where population room remains, including transfers
already committed to that settlement.

Calm enters search at its engine price. The owner ruling of 2026-10-03 puts riots
and revolts at turn end, so calm bought after income protects the current check.
It expires at the year boundary and never counts for Beloved. Bots weigh calm,
Temples and ladder changes against the visible turn-end risk.

A riot is charged what the riot table is expected to take, read from the engine's
table through its own row lookup: every face at equal odds. The pops are charged at the weight of the class
the table takes next (slaves first), a burned building at what the seat would pay
to raise it again, and the food and gold at what the realm could hand over. With
no building to burn or under 3 gold the table takes a pop more often, and the
charge follows. For the default weights a riot that takes slaves costs about 10,
and 30 or more for the slaver; it was a flat 50. The pops also leave the forecast
board once the expected losses add up to a whole one, so a level that six slaves
hold at −3, in a realm that cannot pay for calm, riots twice and then stands at −2
with five. Before, it rioted at
every check to the horizon: 350. A revolt is run as the engine runs it and charged
the slaves it sends away. A level one step above the riot line is charged a fifth
of a riot at each later turn end, a level two steps above half that: the chance
that a token card or a lost good pushes it over. The current check charges only
an actual riot or revolt.

So calm is bought where it avoids a riot inside the forecast: in the last year, in
a Blockade year, and in any year by a seat that can go on paying for it, which then
grows the slaves calm makes room for. A realm with nothing to buy calm again faces
the riot that six slaves bring every year, unless it weighs a slave heavily: calm
would only move it a year.

At the riot table a bot buys the insurance that leaves it best off and rolls when
none pays, the concession included. The forecast charges the pending riot at the
insurance bought so far, so an option is worth the loss it saves at the seat's
weights, less its price. The rule used to buy the bread dole and patronage
whenever it could pay and never the concession. No bot concedes its last citizen.
Once the die is cast, a bot holding development cards answers each pop the row takes:
it gives up a card when the average card in its hand, as the hand counts it, is worth
less than the pop at its weight for that class. The card goes at random, so the bot
never weighs the card that would go. The last answer passes the committed turn. The
forecast still charges a riot's pops at the pop's weight: it does not yet price a card
standing in.

## Event pops

A pop card's answers are legal resolutions: each settlement with room, and the decline.
A bot scores each with its scorer, one ply, and keeps the best; nothing else is added.
So it declines a slave that puts it on the riot line with nothing left to buy calm, and a
freeman its food cannot feed, and it takes a pop that pays. A declined card goes to the
deck's bottom, which no score reads.

## Hunger

When it ends a turn short of food, a bot weighs each legal split of the loss
between freemen and citizens (each pop from the settlement holding the most) with
its scorer. Ties keep the freemen-first default, which enumeration lists first.

## The last citizen

No bot gives up its last citizen while it has another choice. Search does not
weigh the demotion of a realm's only citizen, nor a hunger split that takes every
citizen, and the riot handler does not weigh the concession that would demote it.
The scorer prices a citizen by its pop weight and influence income and
not by its vote, so the trader, which weights a freeman higher, demoted its setup
citizen in 39 of 40 games and then played without influence, a second Idea or a
second vote. A value for the vote is Step 19's.

## Setup, Ideas and the Assembly

Policy openings use each seat's own personality for placements and its pick in
the open Idea draft, scoring only the Ideas still untaken; purchases likewise
search only untaken Ideas. Fixed openings fix placement only; Ideas still use the seat's scorer.
Random openings choose uniformly. New games without a named policy retain the
neutral placement/Idea scorer. Ordinary purchases enter the seat's normal search.
Immediate grants and permanent income use real transitions/projections. Future
pieces, founding grants, upgrade grants, Dole savings and extra votes use the
Step 9 opportunity estimates, scaled by the relevant personality weights. Future
slave grants also pay their standing-level cost, doubled under Manumission.
Frontier Charter reads the colony limit Master Builders leaves. City Pioneers
counts only colonies the engine would let upgrade: none beside a city. Public
Dole's saving is one Dole a year for each of the realm's first two mouths,
whatever its food income, so a holder is never paid for being short.

Placement adds 6 for a colony that could still be upgraded, scaled by the city
weight. A founding colony beside a city can never become one, so between
comparable sites the open coast wins. A capital is chosen from the three tiles
that rank best on their most even pop split. The founding colony is scored on
every split of every tile: ranked on the even split alone, a tile worth two
slaves fell out of the top three, and the colony went beside a city on a worse
score.

`opening.amongBest` sets how well a bot picks its opening. At 1, the default, a
placement takes the best tile. Above 1 the capital and the founding colony each go on a
tile drawn, with the seat's own stream, from that many of the best tiles, each at its
best pop split. The capital's shortlist is then at least that long. Tiles level at the
cut keep enumeration order. Idea picks are not drawn.

A placement is scored where it lands, before the setup turn moves on. In a game
without Ideas the last placement's transition also opens year 1: the year's card,
the seat's first income and the gameplay forecast, which buys food and follows hunger
to the last year. Scored there, seat 0's colony saw a stone site starve in year 7
that no other seat's forecast reached, and seat 0 took a second plains in 37 of 40
master games while the other seats took stone or wood.

The frontier term is nothing for a seat with no colony piece left. An upgrade
frees a piece and brings it back.

All non-random policies use one Assembly handler. It scores real enactments and
repeals, draws against unordered public composition, supports modest private
costs to form coalitions, blocks a rival's winning title, and buys only affordable
pivotal votes, and only on the side the item's worth to it favours: it lets a rival's
Law through at a small cost and pays nothing to carry it. The acting personality weights both its own and rival score changes;
coalition prediction assumes that same public scoring lens for uncast votes.
A ballot item is worth the seat's own gain minus the best rival gain, plus what
the leading rival loses. Without that last term a Directive was worth only its
prize, since an untouched rival's zero gain hid the target's loss, and no bot drew
from Stratokles even to stop a winning Voice. An untouched leader adds nothing, so
the seat's own gain counts once.
Mixed tables route every Assembly action to its actual seat, including when a
sitting spans one opener's player-turn.

A Law blocked now is worth what it would do enacted at the next sitting, on a copy of
the board in that year, if the block lifts by then: the Law it would replace, the cap's
oldest or the price Law, is past its tenure. If the block still stands then, it is
worth 0. A seat seals it, to be kept, when that worth beats discarding it, and a deck's
blocked cards count at that worth. A kept Law costs no draw. The seat proposes it when it
is worth more than the speech it could pay for instead, or than nothing; otherwise it
draws, repeals or passes and the card goes to the discards. Kept Laws are out of every
deck's pool.

Harbour Planning credits a saved slot at the ordinary projected material value for an
owned unclaimed Port site; if the site has no building slot left, use half a
luxury's weight for opening that claim instead. Count at most one prospective
site per distinct claimable good, keeping the most valuable sites. Existing Ports
use their real slot value. Treasury Grant matters when gold can fund a move or
take Treasurer; Assembly Brokers values future third-vote opportunities at the
personality's politics weight. No Idea receives a fixed selection quota. Step 11
should distinguish missing opportunity from weak or dominated content when reading
unused Ideas.

## Trade

Bots trade by rule, with the score they play by: their weights, what they save toward,
and the food and calm the forecast buys. A deal is weighed on the match as it would
stand after it, which the engine builds (`tradeForEval`). A bot takes a deal worth
more than a margin to it (about one food) that leaves its partner holding no title it
lacked (`titleChanges`); a deal that would hand a rival Treasurer is refused whatever
it pays.

- **Answering.** A seat an offer names answers at once: accept; else counter once with
  one unit more for it or less from it on one stock line, if that pays; else decline.
  Out of turn a seat has no legal purchases, so what it saves toward is listed from a
  view of its own turn.
- **Its own offers.** It takes a counter that pays, and withdraws an offer every seat
  has answered, so the disc leaves the alarms row.
- **Offering on its turn.** Before its search it lists what it lacks (the food it is
  short of now and the materials its two best purchases need) and what it holds beyond
  the purchase it saves toward, and tries 1 for 1, 2 for 1 and 1 for 2, and gold at 1
  a unit. A deal worth something by itself is searched with the beam; the one whose
  best turn beats the best turn without it by the margin goes to every rival that could
  pay and gains no title from it. The search takes the Dole, so a deal worse than the
  Dole's food never wins. A bot offers stocks only, never pops or goods; it answers any
  offer, pops, goods, cards and standing deals included.
- **Offering in a sitting.** A seat short of the influence for the draw or repeal it
  wants, or of the gold or influence for the votes its own proposal needs, offers for
  it in the preparation, then presses Ready.
- **Pacing.** One offer a turn and one a sitting, read off the engine's count
  (`offersMade`), so a bot never repeats a declined offer in the same window.
- **Cards.** A bot proposes no trade with a held card in it, and answers one. Asked for
  cards it gives those it values least, at what its hand counts them at. A card it would
  receive counts as an unseen one, so the answer never depends on which card it is. A
  hand's cards wait a year, so a bot that looks one year ahead counts its hand for
  nothing; a trade counts it over two years, or Easy would give its cards away.
- **Deals.** A bot proposes no standing deal, and answers one. See below.

### Standing deals

`tradeForEval` leaves the deal a trade would make, and the forecast plays it out year by
year (`dealForecast.ts`): the engine's own settlement, in the table's order of play, with
loans going back and deals running out when they should. The forecast's own year stands
still, so without this a deal made this year never settled in it and one running out never
closed. Paying a line leaves less for the Dole and for calm, so a promise that starves the
realm shows as pops lost.

- **What the partner can pay** is what the table sees: its stocks and its printed income,
  unspent. The first payment that falls short, on either side, ends the deal in the
  forecast, as the seat across would cancel.
- **The partner may leave.** Either seat may end a deal for nothing, so the score moves
  three quarters of the way (`trade.partnerEnds`) to the future where the partner ends it
  at its next turn, when that future is worse. So a bot pays at once at most about a third
  of what a promise would be worth kept. When the future is better it does not count: a
  partner keeps a deal that costs the bot. A partner that already has a deal with the bot
  running out this year is taken to end the next one too; otherwise a person could sell
  one promise many times in a turn.
- **Loans.** A standing loan moves the good's level and luxury weight to the borrower for
  as long as the forecast sees it stand. A one-turn loan, or one on a deal running out,
  moves neither: it counts only at the turn ends it covers, where it can hold off a riot
  or draw a free card. So a bot rents a good for a turn only when that turn needs it.
- **Titles.** The title guard reads the loan and the first exchange, and the next year's
  exchange as well, so gold paid each year does not walk a partner into Treasurer.
- **No deal it would leave.** A bot refuses a deal it would be better off ending at its next
  turn, however much is paid at once. Nothing on the state records what was paid for a
  promise, so once paid it would see only the cost and end the deal.
- **Ending.** Before anything else on its turn, a bot ends a deal when that is worth the trade margin over
  keeping it, or when the deal is what gives its partner a title. Taking a deal needs it to
  be no worse than ending, and ending it needs the margin, so a deal just taken is not
  dropped for a point's drift.
- **Short payments.** A bot keeps the deal or cancels it, whichever scores higher.

The runner routes by who may act, as a server will: a seat an open offer names answers
before the turn goes on, a bot before any person, and an answer does not count toward
the turn's 30 actions. The browser plays the bot seats the same way and stops where a
person must act: their turn, an offer naming them, or the sitting's recap.

## Development cards

Cards are played by rule, outside the search ([deck plan](../plans/development-deck.md),
Bots). A card in the hand is worth what playing it gives at the seat's weights: a
yield or a Caravan its stock, Settlers or Captives a pop, Master Builder the 2 it saves,
Festival Day a point of the level, Raiders the 3 it takes, Agitators and an Informer
nothing. A held card waits a turn at least, so the hand counts each card a year of the
forecast less. An unseen card, in the deck or a rival's hand, is the average of the
cards it could be. Every seat's score counts its hand this way.

- **Buying:** once the turn's search would end the turn, a seat buys when the deck's
  average beats what its 2 gold is worth on its own score, the purchase it saves
  toward included.
- **Playing:** first in its turn, a seat plays the card that pays most now: its own
  cards on its own score, which counts the card it gives up, and rival cards by the
  Assembly's competitive delta, so they find the leader. Master Builder is played on
  wood or stone, whichever gives the turn's best line, when that line beats the best
  line without it.
- **The free card:** the forecast reads the engine's free-card rule at each turn end it
  checks, this turn's included, and the score adds an unseen card's worth for each one
  drawn. So a level of +3 or higher is worth a card a turn, and a seat weighs a slave
  against it.
- **A riot's card:** see the riot table, above.

## Limits and validation

Search cannot plan a sequence across turns, model general rival replies, or plan
multi-hop routes. Saving is a value on the stocks and not a plan: a seat that makes
none of a material asks for it in trade but does not save toward buying it, and does
not found a forest colony in order to cut wood later. Bots model no rival when they
price a deal, and bargain no further than one counter. A counter moves a one-off stock and
never a yearly line. A bot does not see that a good it lends for a turn may count toward
the borrower's free card and so not toward its own that year, nor that a rival card it sells
may be played on it. It cannot take a payment now for a yearly cost, since it would end the
deal. Easy looks one year ahead, so it weighs a standing loan against one year of its price. The forecast buys food and calm and loses pops to riots, and
nothing else: it does not grow slaves or raise a building in a later year. The
risk of standing near the riot line and future Idea opportunities are heuristics.
Card values are the deck plan's material values at the seat's weights, not a forecast
of when a card is best played. Focused tests cover build preferences, food rescue,
bank-to-Port sequences in the economy before trade, wood for food between two bots, a
refused deal worth less than none, a refused deal that hands Treasurer, yearly deals, loans
and cards taken, refused, kept and ended, cards bought,
played and aimed at the leader, title decisions, Idea picks/purchases, private-information invariance, seat
routing and telemetry denominators.

**Seat counts.** Every bot reads the match's own seats, so a table of two to five plays
with no change to the search: rivals are whoever else sits there, and a deal offered to
every rival is the table at any count. Per-turn compute barely moves with the count. A
bot's turn, timed as the browser plays it (one `playTurn`, two Archipelago games a count
and level, on a performance core, 2026-12-13), took in median and worst:

| Seats | Easy        | Medium      | Hard (master) |
| ----- | ----------- | ----------- | ------------- |
| 2     | 32 / 147 ms | 24 / 174 ms | 73 / 370 ms   |
| 3     | 61 / 294    | 61 / 256    | 237 / 923     |
| 4     | 121 / 1,596 | 86 / 474    | 137 / 1,552   |
| 5     | 70 / 463    | 66 / 382    | 99 / 610      |

The spread between counts is noise of a few games; what grows with the count is the
number of bot turns between a person's turns, not the cost of each.

Use the rotated [simulation commands](simulation.md) for full-game evidence.
Record seeds, definitions, policies and opening type before interpreting balance.
