# Hegemony — How to Play

Hegemony is a strategy game for two to five players, each building a Greek
city-state into the dominant power of an island. You gather resources, grow your
people, found colonies, upgrade them into cities, and raise buildings to
out-produce your rivals.

> This guide covers v2 through Step 21.

---

## The board

The board holds 37 hex tiles: by default islands with sea between them, or one landmass
(see [The map](#the-map)). A tile prints two things: its terrain and a number of **slots**. The land makes nothing by itself. A slave working the tile makes
1 of the terrain's resource:

- **Forest** → Wood
- **Mountain** → Stone
- **Plains** → Food, the only food grown on the island
- **Hill** → _nothing._ A hill's slots hold buildings, and slaves there sit idle. Your
  freemen and citizens live on a hill fed from your shared food.
- **Oracle** → a single sacred hole. It has no slots and **can never be settled** — a
  permanent gap that colony chains must route around.

Gold is **never** made by the land. It comes only from your freemen, events, and
trade.

**Slots are one pool, shared by buildings and working slaves.** Each open slot holds
one working slave; each building takes a slot. A seven-slot plains with no buildings
puts seven slaves to work for 7 food; raise one building and six can work. Slaves
beyond the open slots sit **idle** and make nothing. Only slaves take slots: freemen
and citizens need none.

Slots run from 2 to 7. The big tiles are the landmarks: the seven-slot **breadbasket**,
the six-slot **quarry**, the five-slot old-growth forests. So the map asks who lives
where: fill a big plains with slaves and export food, or build on it and import.

## The map

The island is drawn in 3D. Drag to pan, or rest the mouse at the window's edge to pan that
way; scroll or pinch to zoom toward the pointer. **0**, or a click on the compass at the top
left, returns to the opening view. Click the sea to give the map focus; then **Q** and **E**
turn it up to 15° either way, the arrow keys pan, and **+** and **−** zoom. The map stays
turned where you leave it, and the compass turns with it. The view tilts as you zoom in: flat
far out, 20° at the opening view, 45° close in.

The map has two zoom levels, and its look changes once between them. The opening view is the
**overview**: the towns, Ports, goods, fields, trees and rocks in 3D, and on every tile its
**badge** on its centre: its number of slots beside its resource's icon on a small dark chip (a
slot's icon where the land makes nothing). A settled tile is painted in its owner's colour, so
you can read at a glance who holds what. Only the capitals are named. One press of **+** goes
**close in**: the paint gives way to the land, and every settlement's name plate shows with its slots as pips and its
pops, the buildings, a figure for every pop, and the sea's life. Close in the badges fade, since
the trees, rocks and fields show the land's resource, except in Economy. The tile you hover or
select keeps its badge, and so does every tile a pick asks you to choose from; hold **Alt**
(Option on a Mac) to show them all. The **Plates** button beside the map modes changes the
badges: dark, ivory or the slots as dots, small or large, and fading or kept close in. On
a small screen, the labels under the badges wait until the hexes are drawn large enough to
hold them.

Keys **1** to **4** switch the map mode. Every mode draws the same 3D board, the land in its
own colours, and lays a light layer over it:

1. **Terrain** — the whole board, as above.
2. **Political** — each owned tile and its town tinted in its owner's colour, each realm's
   border, and each realm's name under its capital, with its Unrest tokens and their count
   when it holds any.
3. **Economy** — the fields, trees and rocks faded, and under each badge its slots as
   **output / free**: what its worked slots make a turn, and how many slots are neither built
   on nor worked. An open tile with 3 slots reads "0 / 3". Close in, where there is room, what
   each settlement makes and eats a turn, and its buildings.
4. **Trade** — each Port's good;
   ship routes and pops on the move; and under each capital its realm's **trade hint**: a red
   ↑ and the material it has to export, a green ↓ and the one it needs to import. Hover the
   hint for its
   numbers. The export is the wood, stone or food it makes most of beyond its needs a turn;
   the import is, of those it makes nothing of beyond its needs, the one it will hold least
   of once the turn's income lands. Both read only what the whole table can see.

Hover a tile for its tooltip; click it and the realm sheet shows it. Click the sea to return
to your realm. Each luxury good floats on a raft off the coast, its icon on the raft at every
zoom, with its holder's mark under it once held, and its name; click it to read it. When an action asks for a tile, the tiles it can
take are ringed and the rest dim; in Terrain, Political and Trade, each ringed settlement
shows its name at any zoom. With the keyboard, Tab onto the tiles, walk them with the arrow keys and press
Enter to pick one; the tile you are on wears an ochre ring edged in ink.

**The corner dock** sits at the bottom right. Its bottom row holds the four mode buttons and
End turn. Above them, across the dock, is the newest line of the **Chronicle**, the game's log:
press it to open the whole Chronicle upward, and press it again or Escape to close it.

## Resources

You keep track of five resources:

- **Wood, Stone, Gold, Food** — the material goods you spend to expand and build.
  There is no bank: trade with the other seats is how one becomes another (see Trade).
- **Influence** — a political currency earned by your citizens. It stabilizes the
  province (civic calm), pays for demotions on the social ladder, buys food through
  the Dole, buys riot insurance and your second National Idea, and funds Assembly
  draws, repeals and bought votes.

**No stock goes below zero.** A charge or a loss takes what you hold and no more.
Food is the one exception: income may take it below zero during your own turn (see
Happiness and food).

Happiness is not a resource. It is a **level** you read off the board each turn (see
Happiness and food): Temples and luxuries raise it, slaves and Unrest tokens lower it.

You begin each game with **8 wood, 4 stone, 4 gold, 12 food**, and 0 influence.

## National Ideas

After placement, the seats **draft** one Idea each, in turn, continuing the placement
snake (in the standard game: Damon, Nikos, Theron, Kyros). Every pick is public the
moment it is made and takes effect at once, and **an Idea belongs to one seat only**:
once taken, nobody else can pick or buy it. During your turn, **Civic → Ideas** buys a
second Idea for **6 influence**, from the Ideas no seat holds. You cannot replace an
Idea. The draft and the purchase lay the Ideas out as cards, each with its holder's mark
under it (tagged with the year if bought), and your realm page and rivals' tooltips list
them.

Fast starts choose the setup Idea automatically for every seat, including the human,
using the bots' scorer, deterministically for the game seed. This applies to URL quick
games (`?seed=N`), Fast Start mode (`?mode=fastStart`), dev rotation starts, scripted
preload, bot and Assembly shortcuts, and active dev tuning presets. They open on the
map, or at the requested Assembly, without the picker. Normal new games keep the
picker after placement. `?setup=manual` keeps manual placement and Idea choice even
with a seed or preset; `?setup=ideas` auto-places and opens the picker for review.

| Idea             | Rule                                                                                |
| ---------------- | ----------------------------------------------------------------------------------- |
| Good Harvest     | Your realm gains 2 food at each year's income.                                      |
| Public Dole      | Your Dole buys 1 food for 2 influence.                                              |
| Urban Planning   | Each of your cities has one extra work slot.                                        |
| Civic Tradition  | Your realm gains 2 influence at each year's income.                                 |
| Frontier Charter | You have one extra colony piece.                                                    |
| New Settlers     | When you take this Idea, add one slave or freeman to an owned settlement with room. |
| City Pioneers    | Upgrading a colony adds one freeman to that city if it has room.                    |
| Slave Colonies   | When you found a colony, add one slave there, as room allows.                       |
| Harbour Planning | Your Ports take no work slot.                                                       |
| Treasury Grant   | When you take this Idea, gain 4 gold.                                               |
| Assembly Brokers | You may buy a third vote at each Assembly.                                          |

City slots include the capital. Pop grants
reserve room for pops already travelling; founding Law grants come before Slave
Colonies. Grants bypass paid growth. Harbour Planning keeps the Port's price and
claim, and a Law limiting building counts still counts it. Whole-realm food and
influence survive year cards that zero class columns; a General Strike takes all
income. One-shot grants work on the later purchase too.

## Your people

Every settlement is populated by three kinds of pop. One pop, one output:

- **Slave** — makes 1 of the tile's resource when it holds an open slot, and eats
  nothing. Every two slaves in your realm, working, idle or on the move, take 1 from
  your happiness.
- **Freeman** — makes 1 gold, and eats 1 food.
- **Citizen** — makes 1 influence, holds a vote in the Assembly, and eats 1 food.

Each pop fills one unit of a settlement's population capacity. Citizens are never
grown: after setup, every citizen is a freeman promoted on the social ladder.

A settlement makes nothing on its own: all food comes from slaves on plains, and from
trade.

## Settlements

You hold three kinds of settlement:

- **Capital** — your first settlement. It holds up to 8 pops and builds on its
  tile's slots, like any city. You have exactly one.
- **City** — an upgraded colony. It holds up to 8 pops and builds on its tile's
  slots.
- **Colony** — a small outpost. It holds up to 4 pops and raises no buildings, so
  every slot on its tile is a work slot. The one exception is a **Port** on the coast,
  which takes one of those slots. A tile holds one settlement, except on the
  **Continental** board: there two colonies belonging to different players may share a
  single tile; they **split its slots**, and the colony founded first takes the odd one.

Every way to add a pop needs room, and there is no penalty for standing over the cap.
Laws can change capacity, slots and building permission. A cut blocks new additions;
existing pops and buildings stay, and committed transfers still arrive.

**Pieces.** You have **4 colony pieces and 3 city pieces**; the capital is its own
piece. Upgrading a colony hands its colony piece back. So once four colonies stand,
the only way to found another is to make one of them a city, and after three upgrades
your cities are all placed.

## Setting up

A table seats **two to five**, four by default, chosen in the lobby. Every count plays
the same board, so fewer seats leave more room and five crowd it. Turn order is seat
order: the snake below, the Idea draft and every year's round go around however many
seats there are, and the year's opener moves on one seat each year.

Players place a **metropolis** and a **founding colony**, in **snake order** —
metropolises go around the table one way (first player to last), founding colonies
come back the other way, so whoever picked last picks first in the second round:

1. Each player places their **metropolis** — their mother city — on an empty tile,
   never adjacent to another city, with **4 starting pops**: exactly **1 citizen**,
   and 3 more split between freemen and slaves as you choose.
2. In reverse order, each player places their **founding colony** (2 pops, freemen
   or slaves) — on a **coastal tile** (the great colonization: your settlers
   sail), or on a tile beside your metropolis. On the Archipelago the voyage reaches
   only coastal tiles within 3 hexes of a coastal metropolis; on the continental board
   it reaches any shore.

Then the game begins. Your metropolis is your only city at the start — your seat of
building and population; it carries no special bonuses, only its head start. The
founding colony is your second pole, waiting to be grown or upgraded into your
first daughter city. Cities may never stand side by side, so a colony beside any
city, your metropolis included, can never be upgraded: only one founded on the open
coast can become a city. (Some modes change the opening — _deathmatch_ places three
colonies.)

By default the board is the **Archipelago**: islands and groups of islands with sea
between them, drawn from the game seed, so each game has its own layout. In the lobby,
**Continental** deals one shuffled landmass instead, and **Fixed** the authored layout.

## Taking a turn

Play passes around the table. Victory is checked at the start of your own turn,
before income. On your turn:

1. **Income is collected automatically.** Every settlement adds what its pops make, and
   your freemen and citizens eat 1 food each. Eating can take your food **below
   zero**: nobody leaves yet, and you have this turn to buy the food back (see
   Happiness and food).
2. **Resolve your event card**, if one was drawn for you (see Events below) — you
   must do this before anything else.
3. **Take actions**, in any order you can afford. The **Costs** consult lists every
   price on one card, one icon per unit, at what it costs you now: a line a Law or
   an Idea has repriced is marked, and its tooltip gives the base price.
   - **Found a colony** — 4 wood, 1 food and a colony piece. Sends one pop out to
     settle a new tile; that pop moves free. The tile must **border one of your
     settlements** (colonies count, so your frontier chains outward tile by tile) —
     **or lie on the coast, if you already hold any coastal settlement**: a coastal
     power may sail to found colonies. On the Archipelago a sail reaches at most 3
     hexes from one of your coastal settlements, so you hop from island to island; on
     the continental board the sea connects every shore.
   - **Upgrade a colony into a city** — 3 wood, 3 stone and a city piece. The
     colony must not stand beside a city: cities are never adjacent. The city
     keeps the colony's pops and buildings, drives off any enemy colony sharing
     that tile, and hands the colony piece back.
   - **Grow a pop** — add one pop to a settlement that still has room: a slave
     costs 2 food and a freeman 3 food. Citizens cannot be grown. Each settlement
     can grow **up to three times a turn**, one pop each time.
   - **Move pops** (one move per turn) — shift pops between your own settlements
     for **1 food a pop**. The target must have room, and they arrive at the start
     of your next turn. **Pops on the move are still in your realm**: their slaves
     count against your happiness, and all of them count for Demos, Civic Elite and
     your votes. The same holds for the pop sent to found a colony.
   - **Build** — raise a building in a city or capital that has a free slot, or a
     Port in a coastal colony.
   - **Trade with the other seats** — offer goods on the Trade disc, to the table or
     to the seats you pick, as often as you like (see Trade).
   - **The Dole** (up to three a turn) — **3 influence buys 1 food** each time. A seat
     short of more food than that must trade for it or go hungry.
   - **Civic calm** (up to three a turn) — **Stabilize Province** for 2 influence, or
     stage **Bread & Circuses** for 2 gold. Each one: **+2 happiness this year**, so up
     to +6, expiring when the year turns. Mix the payments as you like.
   - **The social ladder** (up to three moves a turn) — promote a slave to freeman for
     **2 food**, or a freeman to citizen for **2 gold**. Demote one step for
     **1 influence**. Promotions and demotions share the three moves, and a free
     promotion still uses one. (A riot's concession demotes a citizen for free and
     uses none; see Happiness and food.)
   - **Buy a development card** (once per turn) — **2 gold** draws the top card, and
     you may **play one held card** a turn (see Development cards).
   - **Buy an Idea** (once per game) — your second National Idea for **6 influence**,
     through Civic → Ideas (see National Ideas).
4. **End your turn.** Two checks run before the turn passes, in this order.
   **Hunger:** if your food is below zero, one pop leaves per missing food and you
   choose which; holding End turn opens that card, and Go back returns you to your
   turn to buy food instead. **Happiness:** **−3 or below starts a riot**, **−6 or
   below a revolt**. Calm bought this turn counts. At either line, holding End turn
   opens a confirm first: it offers the fewest calm buys that would change what
   happens, with their price, and the plain choice to face it. At **+3 or higher**, calm left out, you draw
   a free development card instead (see Development cards).

A **year** is one turn for every seat. After all four have played, the next year
begins and its card is revealed: the card turns over mid-screen, with the year deck's
line under it. In an Assembly year its button convenes the Assembly. Closed, the
card waits as a disc in the alarms row, after any title alarms, until the year turns;
click it to read it again. **Next year's card** shows when you hover the year in the top
bar. The **first player moves on one seat** each year. The game lasts at
most **fourteen years**.

**The alarms row.** A row of discs hanging from the top bar lists what bears on your realm
now: a seat holding three titles, a rival one title short, each open trade offer, the year's card, your
happiness while it is below zero, hunger, a General Strike or Isonomia aimed at you, an
Assembly sitting next year, and a free luxury one of your settlements could claim with
a Port. Each disc's tooltip says what it is and how long it lasts.

**The turn notice.** When several people share one screen, a small card before each
seat's turn and each seat's Assembly proposal says to pass the screen and names whose it
is, then waits for Begin. Until then the screen stays with the last seat, so nobody reads
another's fate card or drawn Law. Public moments (the year card, the Idea draft, votes,
riots, the end of the game) have no notice, and a game of bots never shows it.

## No bank

There is no bank. No seat sells a material for gold or buys one with gold: trade with
the other seats (see Trade) is the only way to turn one stock into another, apart from
**the Dole**, where **3 influence buys 1 food**, three times a turn. Nothing anchors a price: a deal is
whatever two seats agree. A realm that grows more food than it eats sells it for the
wood it lacks.

## Trade

On your turn, once your event card is resolved, you may offer a trade to the other
seats. Press **Trade** on the realm sheet and fill the offer card: what you want on the
left, what you give on the right, each with − and + to set the number. Pick
seats at the top of the card to offer only to them; pick none and the offer goes to
the table. Every seat sees every offer.

- **What trades:** wood, stone, food, gold, influence, claimed luxury goods, pops of
  every class and held development cards, by count (see Development cards). Votes, Ideas,
  Laws, settlements, buildings and Unrest tokens never trade.
- **No gifts:** each side gives at least one thing, at any ratio. You give only what you
  hold, so a seat short of food gives no food, though it may take food.
- **Answers:** the offer waits as a disc on the alarms row, in your glaze. It shakes once
  as it lands, and its ring fills as seats answer. The card lists every seat it names,
  each with Decline, Counter and Accept. There is no clock.
- **First come, first served:** the first seat to accept trades at once, and the offer
  closes. Everything moves at once, and both sides are checked again at that moment: if
  goods you offered went in an earlier trade, the offer can no longer be accepted.
- **Counters:** a seat counters by changing the numbers on the card; a changed line shows
  what it was. You may take a counter or leave it. If another seat accepts first, the
  counter dies with the offer. You may withdraw the offer at any time.
- You may have several offers open and offer again after a refusal. Your open offers
  close when your turn ends.
- **Luxury goods** carry their +2 happiness to whoever holds them; the Port that claimed
  one stays where it stands. A good goes only to a seat with a Port beside it, so you may
  offer it only to such seats (the table counts every rival), and ask for one only with a
  Port of your own beside it.
- **Pops** leave at once and travel like a move. Each side picks its own settlements on
  the map, as it offers, accepts or counters: the one the pops it gives leave from, and
  the one that takes in the pops it gets, which needs room, counting pops already on
  their way. The popover names the other seat, with a handshake. From the trade on they
  belong
  to their new owner: their slaves count against its happiness, its titles and votes
  count them, and it feeds them. They arrive at the start of its next turn.
- **A thing pays once a year.** Pops traded after their giver's income this year have
  worked. If their new owner's turn comes later in the same year, they land after its
  income: they make nothing and eat nothing there until next year. Passing a pop round
  the table earns nothing extra.

A settled trade writes a line in the Chronicle and is toasted to every seat.

### Standing deals

Each side of the offer card has three rows: **Now**, **Every year** and **On loan**. A trade
with anything in the last two leaves a standing deal behind.

- **Every year:** wood, stone, food, gold or influence handed over now and again every year
  after. The trade itself is this year's exchange. From next year each seat settles at its own
  income, at the start of its own turn: it pays its line and takes what its partner has paid, and
  its income shows both, for example −2 food and +5 wood. A payment waits on the deal until its
  receiver's income, so nothing is taken that was not paid: in a year you play before your
  partner, their payment for that year reaches you at your next income. Your stocks never move
  on another seat's turn.
- **When the game ends,** every payment still waiting on a deal reaches its receiver before the
  titles are counted, so both sides of the last year count. A short payment nobody has
  answered counts as kept: its receiver takes what was paid.
- **On loan:** a luxury good lent, not sold. Its owner keeps it, and the Port beside it; the
  borrower needs no Port and counts the good's +2 happiness while the loan stands. A lent good
  is not sold, traded or lent again until it comes back. Pick **One turn** (back after the
  borrower's next turn, or after this one when the borrower made the deal on its own turn) or
  **Until ended**. If its owner loses the last Port beside it, the good goes back to the board
  and the deal ends at once: a seat that has paid this year when its partner has not gets that
  payment back at its next income.
- **Your deals** sit on the alarms row, one disc each, in the partner's glaze. The card shows
  what moves every year, the goods on loan and what your next income takes from the deal.
- **Ending:** either seat may end a deal on its own turn, or in the Assembly's preparation.
  The year runs out: a seat that has not settled this year still does, then the deal closes
  and lent goods go back. A payment still waiting is taken at its receiver's next income, and
  the deal's disc stays until then.
- **Short payments:** a seat that holds too little pays what it has. At your next income you
  answer: **Keep** takes what they paid and pays your side in full; **Cancel** ends the deal at
  once and you pay nothing more. A payment they made this year, which you have not matched,
  goes back to them at their next income; one from a year you paid your side is yours to take.
  Your turn does not end until you answer.

**Trading with bots.** A bot answers an offer at once: it accepts a deal that leaves it
better off and hands you no title, counters once with one unit more or less on one
line when that would do, and otherwise declines. On its own turn a bot short of food,
or of the materials for what it is saving toward, offers once to the seats that could
pay; in a sitting it offers once for the influence or votes it wants. When a bot's offer
names you, play waits for your answer.

Bots propose no standing deals and offer no cards, but they weigh yours. A bot reckons that
you may end a deal at your next turn, so it gives little at once for a promise, and it
refuses a deal that would only cost it from next year on. On its own turn it ends a deal
that has turned against it. Asked for held cards, it picks the ones it values least.

## Development cards

Once per turn, after your event card, pay **2 gold** on the Civic disc (**Buy a card**)
and draw the top card of the development deck. One deck of **40 cards** serves a
table of four; the deck scales with the seats, each card's copies by n/4, rounded and
never below one, so 26 cards at two seats, 33 at three and 49 at five (the counts below
are the four-seat deck's). When the deck runs out, the discards are shuffled into a new
pile. If every card is in a hand, none can be bought.

**Yields** (20 cards) resolve the moment they are drawn: everyone sees the card, you
take what it gives, and it goes to the discards. Your settlements are your capital,
cities and colonies; your pops are every slave, freeman and citizen, those on the move
included.

- **Foraging**, **Woodcutters**, **Quarry Gang** (5 each) — 1 food, wood or stone for
  each of your settlements.
- **Bountiful Harvest** (1) — 1 food for each pop. **Civic Feast** (1) — 1 influence
  for each pop.
- **Tunny Run**, **Timber Raft**, **Marble Block** (1 each) — 5 food, wood or stone.

**Held cards** go into your hand, face down. Everyone sees how many cards each seat
holds (the count on its disc), never which. On your turn, **Your hand** on the Civic
disc plays **one held card a turn**, never one you drew this turn. It resolves at once
and goes to the discards, face up, and the table is told what it did. There is no hand limit.

- **Caravan** (4) — 1 wood, stone or food for each of your settlements: one kind, chosen
  when you play it.
- **Settlers** (3) and **Captives** (1) — a freeman, or a slave, in one of your
  settlements with room.
- **Master Builder** (1) — your next building or colony upgrade this turn costs 2 less
  wood or stone: one kind, chosen when you play it.
- **Festival Day** (3) — clear one of your Unrest tokens. You need one to play it.

**Rival cards** (8) are held cards you play on a rival you pick. They cannot take what
the rival does not have.

- **Raiders** (4) — take up to 3 wood, stone, food or gold from the rival: one kind, and
  no more than they hold.
- **Agitators** (2) — the rival places an Unrest token.
- **Informer** (2) — the rival discards a held card, drawn at random. It needs a rival
  who holds one.

**Trading cards.** Held cards trade like anything else (see Trade): **Cards** on the
offer card, with − and +. An offer names how many cards, never which. The seat that
gives cards picks which, and may hand over other cards than the ones it talked about:
you pick yours as you send an offer or a counter, as you accept, or as you take a
counter. In hotseat the screen passes to the seat that picks, and comes back after.
Only the two seats see which cards moved; the table sees the count. A card you receive
goes to your hand and is never played on the turn you received it.

**The free card.** At the end of your own turn, at the riot check, a happiness level of
**+3 or higher** draws one card free. Calm bought this year does not count, the level is
read after hunger, and there is no food condition. A yield lands at once; a held card
goes to your hand and you can play it from your next turn. If the pile and the discards
are both empty, nothing is drawn. The other seats see a note under the compass.

**A good counts toward one free card a year.** If your luxury goods lifted you to +3, they
have counted for this year: lent or traded on, they still hold off a riot, but they count
nothing toward another seat's free card until the year turns. A realm at +3 without its
goods keeps them fresh. The hand, the trade drawer and the outliner say when a good has
counted.

**A riot's card.** When a riot's roll takes pops and you hold development cards, you
answer each pop in turn: **lose the pop**, or **discard a held card drawn at random**.
You choose before the card is drawn, so you never see which card would go. It counts as
a discard, not as your card for the turn. Buildings and stocks still go as the row says,
and a revolt still costs half your slaves: no card stops that. Your slaves stay, so a
level the slaves hold down riots again next turn: cards buy time, they do not fix the
level.

Bots buy a card when the average card is worth more to them than its 2 gold and the
purchases they save toward, play a card when it pays now, and aim rival cards at the
leader, as they vote in the Assembly. They count a free card a turn as part of what +3
is worth, and in a riot they give up a card when the average card in their hand is worth
less to them than the pop.

## Buildings

Buildings are raised in a city or capital. **One of each per settlement**: the way
to more gold is more freemen, not a second Marketplace. Every building takes one of
its tile's slots, and so one place where a slave could have worked.

Three buildings raise a class: every pop of that class in the settlement makes 2
instead of 1. The other three state one fact.

- **Marketplace** (3 wood, 2 gold) — freemen here make 2 gold.
- **Estate** (4 wood) — working slaves here make 2 of the tile's resource. It
  cannot stand on a hill. It takes a slot itself, so it pays only where at least
  two slaves still have slots to work.
- **Forum** (3 stone) — citizens here make 2 influence.
- **Temple** (3 stone) — +1 happiness while it stands.
- **Granary** (4 wood) — +2 food each turn.
- **Port** (4 gold, 2 stone) — claims one adjacent **luxury good** (below), and your
  goods count only while you have a Port beside them. It needs the coast and a good
  adjoining the tile, claimed or not. A colony may raise one; it is the only building a
  colony can hold.

## Luxury goods

Seven named goods — Tyrian Dye, Pearls, Coral, Glassware, Incense, Fine Linen,
Silphium — exist. A table gets **2n − 1 of them for n seats**, at most the seven: 3 at
two seats, 5 at three, all 7 at four and five (the lobby can set another number). They sit
moored off the coast, each at a point shared by **two** coastal
tiles. A **Port** raised in a settlement on either tile claims the good; **the first
Port wins**. Each good is unique: one copy, one owner.

**A good needs a Port.** It counts only while you have a Port beside it, in one of your
settlements on either of its two tiles. A second Port beside the same good is a backup:
the good stays yours while either stands. A Port elsewhere on the map does not help.

- **Losing the last Port.** When every Port you have beside a good is destroyed, by a
  riot's fire, by a rival's city driving off the colony that held it, or anything else,
  the good goes back to the board unclaimed, and the Chronicle says so.
- **Claiming it again.** The next Port **built** beside a released good claims it, and
  that may be yours, rebuilt. A Port already standing beside it does not take it.
- **Beside a claimed good.** You may build a Port beside a good someone holds. It claims
  nothing: it is your backup if the good is yours, or your way to take it in trade if it
  is a rival's.
- A settlement still holds one Port.

Every good you hold adds **+2 to your happiness** for as long as you hold it, and
there is no limit on how many count. The riot and revolt lines and the **Beloved of
the People** laurel both read it.

The intended play: every two slaves take 1 from your happiness, and a luxury gives 2
back. Luxuries buy the right to expand ugly.

## Happiness and food

Happiness is a **level**. Nothing is saved up or paid in: you count it off the board,
and if the board does not change, neither does the level. A level of −3 this turn is
−3 next turn.

- **+1** for every **Temple**.
- **+2** for every **luxury good** you hold.
- **−1** for every **two slaves** in your realm, those on the move included; an odd
  slave costs nothing.
- **−1** for every **Unrest token** on your realm.
- **+2** for each **civic calm** you bought this year.

**Unrest tokens** are the one part that stays from turn to turn. Cards and
Directives place them: any happiness loss a card names places one token, whatever
its size, and any gain clears one (Festival clears them all). You cannot buy a token
off. A riot or a revolt clears all of them.

Civic Pride adds one flat +1 happiness line. Manumission counts each slave twice
in the existing slave term; its extra charge is a separate Law line. Neither
stores happiness.

**Hunger** is separate from happiness, and calm cannot buy it off. Your freemen and
citizens eat at income, and that is the one thing that takes your food **below zero**.
A food figure in red is a shortfall, not a debt you carry: you have the rest of that
turn to cover it with the Dole, a trade or anything else that gives food. While you
are short you cannot pay a food cost. The hunger alarm and End turn show how many pops
would leave, with the Dole's price and a reminder that a trade can buy the food too.

If you end your turn still short, **one pop leaves for each missing food** and your food
returns to zero, before the riot check. **You choose which freemen or citizens leave**,
and from which settlements; the card opens with the cheapest loss chosen (freemen
before citizens, each from the settlement holding the most), so one click confirms it,
and Go back returns you to your turn. Slaves eat nothing and never leave for hunger.
Under Grain Levy freemen also eat nothing and cannot leave for hunger.

Nothing else takes food below zero: a sacked granary or a bad card stops at empty, and
while you are short such a loss takes nothing more.

At the end of your own turn, before it passes, a level of **−3 or lower is a
riot**. You have the turn to buy calm, build a Temple, or change your pops first.
Your Unrest tokens clear, and the turn waits for insurance and the roll:

| Roll | Outcome                                                                              |
| ---: | ------------------------------------------------------------------------------------ |
|    1 | The mob torches the works — lose 1 pop **and** a building (no building? lose 2 pops) |
|    2 | Revolt spreads — lose 2 pops                                                         |
|    3 | Blood in the streets — lose 1 pop                                                    |
|    4 | Granary sacked — lose 3 food                                                         |
|    5 | Bribe demanded — lose 3 gold (lose 1 pop if you can't pay in full)                   |
|    6 | The mob disperses — no loss                                                          |

Before rolling you may **declare insurance** — each option once per riot, each
adding **+1 to your roll**: a **bread dole** (4 food), a **concession** (demote
one citizen, free), or **patronage** (3 influence). Declare all three and a riot can
cost you a pop only through the bribe, when you cannot pay its 3 gold in full. The
riot sheet strikes the rows each declaration puts out of reach; after the roll a card
lists what the riot cost, and the other seats see it as a note under the compass.

Pops lost to a riot are **slaves first**, then freemen, then citizens, each from the
settlement holding the most of them. If you hold development cards, you may give up a
held card, drawn at random, in place of each pop (see Development cards).

**At −6 or lower it is a revolt instead.** Nothing is rolled: **half your slaves
leave**, rounded down, and your Unrest tokens clear. With no slaves it costs only the
tokens. Slaves on the move count toward the half, and those who leave are taken from
your settlements. The turn then passes, and a card shows where each slave left from.

Because a riot spends the tokens that caused it, a riot from tokens does not come
back. A level held down by slaves does: it riots every turn until you free or lose
slaves, raise Temples, or claim luxuries. Calm bought this turn covers its end-of-turn
check, then expires when the year turns, including for the last seat.

## Years and events

The **year deck** is fourteen cards, shuffled once from the game seed. Reveal one
as each year opens. **Next year's card is public:** once placement and the Idea draft
finish, Year 1's card is revealed and Year 2's shows; at each later year the shown card
takes effect and the next one shows. Nothing is shown past the final year, and the rest of
the pile stays hidden. A card that zeroes a term lasts for that year. Plague and Festival
act once, when their year opens, not when they show. A game longer than the deck shuffles
the spent cards back in as the pile runs out, a year early, so the next card can show; the
card in play joins the following shuffle. The bots do not plan for the shown card yet.

| Card         | Copies | Effect                                                       |
| ------------ | -----: | ------------------------------------------------------------ |
| Drought      |      2 | Plains slaves make no food, including the Estate's raise.    |
| Wildfire     |      2 | Forest slaves make no wood, including the Estate's raise.    |
| Silent Mines |      1 | Mountain slaves make no stone, including the Estate's raise. |
| Piracy       |      2 | Freemen make no gold, including the Marketplace's raise.     |
| Ostracism    |      2 | Citizens make no influence, including the Forum's raise.     |
| Blockade     |      1 | Luxuries give no happiness.                                  |
| Plague       |      2 | Everyone places an Unrest token.                             |
| Festival     |      2 | Everyone clears all their Unrest tokens.                     |

Free pops still eat during Piracy and Ostracism, except freemen under Grain Levy.
Laws change the columns before the year card. Drought still stops plains food under
Land Reform; Wildfire and Silent Mines stop only wood and stone, so food made on
forests or mountains survives. Granary and Sacred Fields food, and Civic Pride
upkeep, are separate terms. Income forecasts use this year's card while your income is
still owed; after collection they show printed income, without next year's card.

**Player events** are drawn at each income and resolved before normal actions.
The deck has twelve kinds and forty copies; it reshuffles its discards when empty.
Losses stop at zero. There are no coupons, effect choices or per-pop payouts.

| Card              | Copies | Effect                                             |
| ----------------- | -----: | -------------------------------------------------- |
| Good Stores       |      4 | Gain 2 food.                                       |
| Timber            |      4 | Gain 2 wood.                                       |
| Shipment          |      4 | Gain 2 stone.                                      |
| Profit            |      4 | Gain 2 gold.                                       |
| Patronage         |      4 | Gain 2 influence.                                  |
| Free Settlers     |      3 | Gain one freeman in an owned settlement with room. |
| Captured Laborers |      3 | Gain one slave in an owned settlement with room.   |
| Rats              |      3 | Lose 2 food.                                       |
| Bandits           |      3 | Lose 2 gold.                                       |
| Fire              |      3 | Lose 2 wood.                                       |
| Local Unrest      |      3 | Place one Unrest token.                            |
| Public Calm       |      2 | Clear one Unrest token; zero stays zero.           |

A pop card offers a pop: pick a settlement with room for it, or **Decline**. A declined
card goes to the bottom of the player deck and gives nothing. The Chronicle names it, so
the table knows the deck's last card. If all your settlements are full, the card is
discarded without a reward. The card does not use the settlement's normal growth
allowance; it never grants a citizen. Twelve of the forty copies are harmful.

The top bar shows the year and the cards left; the year's card is a disc in the alarms
row. The **Codex** consult has the year deck, player deck, dice tables and base costs.

**Reading a card.** Year cards, fates, Laws, Directives and National Ideas all print the
same way. The band is the deck's colour: black for the year, ochre for fates, stone for
Laws, clay for Directives, olive for Ideas. The four corners say which deck it comes from
(top left; a year card shows the year's numeral), who it reaches (top right: you, a rival
you pick, or every realm), when it acts (bottom left: at once, or at the sitting by vote)
and how long it lasts (bottom right: once, this year, next turn, till the next sitting,
until repealed, or for good). Hover a corner for its word. The black panel shows the
effect in icons, then says it in words; a Law's cost sits under a **but**. Smaller cards,
such as the standing Laws and the Idea draft, keep the words in their tooltip.

How many cards are left is never on the card. A drawn card lands with its **deck line**
under it: the year deck's shows the cards left and how many of each kind remain, since
every year card is turned face up; the fates' shows the count, with each kind on hover;
an Assembly draw's shows its politician's cards left and what the draw cost.

## The Assembly

The Assembly meets in Years **2, 4, 6, 8, 10, 12 and 14**. Normal play pauses.
Each player secretly chooses: pass, pay **2 influence** to draw one card from a
politician and propose it, or pay **3 influence** to propose an eligible repeal.
You may discard the draw and pass; there is no second draw. Only player proposals
reach the ballot, so a sitting has zero to four items.

Reveal the proposals. The repeals are voted first, then the Laws and Directives, each in
turn order. Each seat casts **one vote
plus one per citizen**, citizens on the move included. During your vote you may buy
at most **two votes per sitting**, for **2 gold or 2 influence each**, in any mix.
They count on every remaining ballot. A simple majority passes; a tie fails.

A drawn card, sealed or discarded, and a sealed repeal stay with their seat until the
ballot is read; everyone sees only who has sealed. On screen the sitting is a sheet
over the map. Each seat proposes in turn order after its turn notice, the
ballot is read out, and each vote shows what your votes would make the tally and
whether the seats after you can still turn it. Every item ends on its result, and
the sitting ends on a recap of the verdicts, the standing Laws and Voice. Minimise
the sheet to read the map, your realm or the consult pages; nothing can be done
until you return to it.

**Trade in the preparation.** Until every seat is Ready, any seat may make and answer
offers, as on a turn. A seat that has sealed or passed presses **Ready** when it is done;
a Ready seat makes no new offers but still answers, and settles its own. When the last
seat is Ready, open offers close and the ballots begin; nothing trades from then until
the recap. A citizen traded in the preparation votes for its new owner. On screen each
seat seals behind its own notice, then the sheet is shared: it has an Offer button that
first asks which seat offers, and a Ready button for each seat. The sheet sits below the
alarms row, which stays bright above it, so open offers are answered there.

At most **four Laws** stand. A new Law at the cap replaces the oldest automatically.
A Law survives its own sitting and the following one: a Law passed in Year 2 can
first leave in Year 6. This protects it from repeal, replacement and The Stele Is
Broken. At most **one price Law** stands; a new one replaces the previous price
Law as well as the oldest if the cap requires it. The price Laws are Sacred Fields,
Manumission, Tenant Rights, Festival Calendar, Public Works, Colonial Charter and
Harbour Dues. A Law already standing cannot be proposed again.

**A blocked Law is kept.** A Law is blocked when it would replace a protected Law. You
may still propose it. It is checked again at its turn on the ballot, after the repeals:
if a repeal freed the room, it is voted; if it is still blocked, by a protected Law or
by an earlier item on the same ballot, it is not voted and you keep the card. Everyone
sees a kept card. At the next sitting you may propose it as your one proposal, with no
draw, or draw a new card instead. If you draw, repeal or pass, the kept card goes to its
politician's discards. A repeal strikes only a Law past its tenure, so today a Law blocked
when drawn is always kept for the next sitting. On screen the kept card shows on your
seat and in your next sitting, with **Propose it** and **Draw a new card**. A repeal whose
Law an earlier repeal struck has no effect, even if it wins a majority.

Laws apply to every realm. Cities include capitals. Capacity, slot and piece cuts
leave existing holdings standing and block further additions. Each passing
resolution pays its author a small prize: **2 food** from Demosthenes, **2 stone**
from Perdiccas, **2 wood** from Kleistophenes, or **2 gold** from Stratokles.
Repeals and failed proposals pay nothing. Politician power and patrons are records,
with no bonus. **Voice** counts only authored Laws still standing; Directives add none.
The **Agora** consult shows, at any time, when the house sits next, the standing Laws,
each politician's Laws and monuments by seat, and Voice.

| Politician    | Law               | Standing rule                                                                                                                    |
| ------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Demosthenes   | Land Reform       | Working slaves make food on any terrain, including hills. No new Estates; existing ones keep working.                            |
| Demosthenes   | Sacred Fields     | Temples also make 2 food; a Temple costs 6 stone.                                                                                |
| Demosthenes   | Manumission       | Slave promotion is free; slaves count twice for unrest, rounded after counting.                                                  |
| Demosthenes   | Tenant Rights     | Grow a slave for 2 gold or a freeman for 3 gold.                                                                                 |
| Demosthenes   | Grain Levy        | Freemen eat no food; Marketplaces do nothing.                                                                                    |
| Demosthenes   | Festival Calendar | Calm costs 2 food or 2 influence.                                                                                                |
| Perdiccas     | Public Works      | Estates and Granaries cost 3 wood; Marketplaces cost 2 wood and 2 gold. Colonies hold 3 pops. Other building prices stay.        |
| Perdiccas     | Guild Charter     | The capital may grow twice as often (six a turn); other cities keep three, colonies never grow.                                  |
| Perdiccas     | Rural Messengers  | Colony citizens make 2 influence; colony freemen make no gold, but still eat. City citizens and Forums are unchanged.            |
| Perdiccas     | Civic Pride       | Flat +1 happiness per realm; each city pays 1 gold a year, as far as the realm's gold goes.                                      |
| Perdiccas     | Master Builders   | Cities gain one slot; one colony piece fewer may be placed (three, or four with Frontier Charter). Existing extra colonies stay. |
| Kleistophenes | Homestead Act     | Colonies may hold one building, including a Port; cities lose one slot.                                                          |
| Kleistophenes | Colonial Charter  | Found for 1 food and a pop; upgrade for 6 stone. Pieces and placement rules still apply.                                         |
| Kleistophenes | Frontier Spirit   | Founding adds a free slave to the new colony, with no Unrest token; colonies hold 3 pops.                                        |
| Kleistophenes | Harbour Dues      | Ports cost 2 stone; Marketplaces cost 3 wood and 4 gold. A Port still needs a coast and a good beside it.                        |
| Kleistophenes | Rural Bloc        | +1 vote per colony, −1 per city; at least one base vote.                                                                         |

Stratokles offers six one-time **Directives**. Choose one rival before sealing the
proposal; the target is revealed before voting. They consume no Law slot and leave
a permanent record. Their cards return to the discard pile for later reuse.

| Directive           | Effect on the chosen rival                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| Grain Riot          | Lose 3 food, stopping at zero.                                                                               |
| The Streets Burn    | Place one Unrest token.                                                                                      |
| General Strike      | Skip the next income collection.                                                                             |
| The Mob Rises       | Lose one pop from the largest settlement: slaves first, then freemen, then citizens; ties use holding order. |
| The Stele Is Broken | Remove their newest authored Law only if its minimum tenure has ended. No older fallback.                    |
| Isonomia            | One base vote at the next sitting, then expires. Bought votes still count.                                   |

## Winning — the victory race

Six **victory cards** sit face-up from the first turn. Each belongs to the sole
leader who meets its minimum. A tie or a lead below the minimum holds nothing.

| Card                  | Condition                              | Minimum |
| --------------------- | -------------------------------------- | ------: |
| Polis Builder         | most cities standing                   |       3 |
| Demos                 | most total pops                        |      14 |
| Civic Elite           | most citizens                          |       5 |
| Treasurer             | largest gold stock                     |      30 |
| Beloved of the People | highest happiness level, calm excluded |       4 |
| Voice of the Assembly | most standing Laws authored            |       2 |

No card can be held at the start of the game — every minimum sits above anything
your setup and first turn can produce. Holding a card is an achievement, never a
starting condition. (With one starting city, Polis Builder takes two colony
upgrades — the race to your third city is the long game.)

**Hold any 3 cards at the start of your own turn and you win on the spot.** The
check happens at your turn start, so the table always gets one full round to see
you sitting at three and break a card off you. Every change of holder is announced
to all seats, and while a seat holds three, a loud **threshold** disc leads everyone's
alarms row: its panel lists each card that seat holds, the nearest challenger and how
far short of a tie they are, since a tie takes a card from everyone. A quieter laurel
disc names any rival one card short of that.

The **year deck is the game's clock**. After the fourteenth year's last turn,
**most victory cards held** wins. Ties break on the **realm count**: 3 for each city
(the capital included), 2 for each colony, 1 for each building and 1 for each luxury
good you own, lent out or not. Then total pops, then seat order. The final tablet names
the tiebreak that decided it. The
final year card still counts. Track the race in the **Victory** consult; the top bar
shows the year and cards remaining.

## Development bots

`?dev=bots` runs the shared master policy in all browser seats. On the dev server, the
**TUNE** panel makes any seat a person or a bot of a chosen personality, so one person
can play against bots; the screen stays on the people, and bot seats get no turn
notice. Headless sims can seat `slaver`, `civic` and `trader` by name: they favour
slaves and Estates, citizens and the Assembly, or freemen and coastal trade. They use
the same legal commands, search Idea purchases, and trade and play cards as above. A
bot proposes no trade with a card, a yearly line or a loan in it, but it answers yours. See
the [simulation reference](docs/reference/simulation.md) for mixed and rotated batches.
