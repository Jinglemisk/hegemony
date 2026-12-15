<div align="center">

# HEGEMONY

### Build a city-state. Command its people. Become the hegemon.

A turn-based strategy game of ancient Greece, for two to five rivals around one sea.

</div>

![A late game in Year IX: four realms share the islands, with the player's stocks along the top and the outliner on the right](docs/reference/assets/readme/board.webp)

You start with one city, one colony and twelve food. Fourteen years later, somebody rules
the sea. In between you settle islands, feed a population that may not love you, bargain
for everything you can't make, and stand up in the Assembly to change the rules for
everyone.

**There is no bank, no combat and no safe lead.** Whatever you lack, a rival has. The
moment you are about to win, the table gets one round to stop you.

---

## A new sea every game

![Three tiles of one realm seen close in: a walled capital among wheat, a hill colony and a mountain city](docs/reference/assets/readme/close-in.webp)

The board is a living 3D map, dealt fresh from a seed. From above it reads like a board
game: every tile shows what it yields and who holds it. Zoom in and the badges give way to
wheat, cypress and rock, walled towns, and a small figure for every one of your people.

<table>
  <tr>
    <td width="33%"><img src="docs/reference/assets/readme/continental.webp" alt="The Continental board: one landmass, its tiles in the colours of four realms"></td>
    <td width="33%"><img src="docs/reference/assets/readme/map-political.webp" alt="The Political map mode, each realm's land in its colour under its ruler's name"></td>
    <td width="33%"><img src="docs/reference/assets/readme/map-economy.webp" alt="The Economy map mode, with output and free slots under every tile"></td>
  </tr>
  <tr>
    <td align="center"><b>Continental</b><br>One landmass, neighbours on all sides</td>
    <td align="center"><b>Political</b><br>Who holds what</td>
    <td align="center"><b>Economy</b><br>What the land makes, and what it could</td>
  </tr>
</table>

## Your people are your economy

![The settlement panel of Sikyon: seven people, a Forum, three worked fields, and what each class makes and eats](docs/reference/assets/readme/settlement.webp)

Land makes nothing until someone works it. **Slaves** bring in wood, stone and food.
**Freemen** earn gold. **Citizens** earn influence and carry your votes. Free people eat,
and slaves wear down your realm's happiness, so you are always trading one problem for the other.

Grow them, promote them, ship them to a new shore. Raise a Marketplace, an Estate or a
Temple, and lose a field to make room for it.

## The Assembly decides

![The Assembly rises: two proposals carried, two kept for next time, and three Laws standing](docs/reference/assets/readme/assembly.webp)

Every second year play stops and the house sits. Draw a card from one of four politicians,
seal your proposal in secret, then argue it to a vote. A Law that passes binds every realm,
yours included: free your slaves, tax the cities, feed the freemen for nothing. Only four
can stand at once, and in time the house can strike yours down.

![A vote in progress on The Streets Burn, four votes to one, with two more votes for sale](docs/reference/assets/readme/vote.webp)

Votes are public. They are also for sale.

## Fate turns a card

![Five cards from five decks: Plague, Shipment, Foraging, Sacred Fields and The Streets Burn](docs/reference/assets/readme/cards.webp)

A year card falls on the whole table: drought, piracy, plague, a festival. You see next
year's coming, and so does everyone else. A fate card falls on you alone. Development cards
pay out on the spot or wait in your hand, and some of them are meant for a rival.

## Choose what your city believes

![The eleven National Ideas laid out as painted cards, some already taken by rivals](docs/reference/assets/readme/ideas.webp)

Each realm drafts a National Idea before the first turn and may buy one more. Each Idea
belongs to one seat only. If you wanted Harbour Planning, you should have picked first.

## Everything has a price

![A trade offer to Kyros: wood now for stone, and food every year for influence every year](docs/reference/assets/readme/trade.webp)

Trade wood, gold, people, pearls or a card from your hand, at whatever price two players
will agree to. Offer it to the table or to one rival. Sign a deal that pays every year, lend
a luxury good for a favour, and find out what your partner does when the granary is empty.

## Keep them content, or else

![The riot sheet: six outcomes for one die, and three ways to buy a better roll](docs/reference/assets/readme/riot.webp)

Temples and luxuries lift the mood. Slaves and bad years sour it. Let it fall far enough
and the agora fills with angry voices. You can hand out bread, humble a citizen or call in
favours before the die is rolled. Let it fall further and half your slaves walk away.

## Three titles and it's yours

![The Victory drawer in Year IX: six titles, with every realm's standing in each](docs/reference/assets/readme/victory.webp)

Most cities. Most people. Most citizens. The deepest treasury. The happiest realm. The
loudest voice in the Assembly. Hold any three when your turn begins and you win on the spot,
but the whole table sees you reach three, and has one round to break you.

## Set the table

![The lobby: seats, coins and glazes on the left, the dealt islands in 3D with their yields in the middle, the rules on the right](docs/reference/assets/readme/lobby.webp)

Fill the seats with friends at one screen, with bots, or both. Pick names, coins and
colours, shape the islands, set the length from a short six years to an open-ended race,
and deal again until you like the sea in front of you.

---

<div align="center">

### What's in the box

|       **37**       |       **6**        |     **11**     |       **22**        |      **40**       |           **7**            |     **6**      |
| :----------------: | :----------------: | :------------: | :-----------------: | :---------------: | :------------------------: | :------------: |
| tiles on the board | buildings to raise | National Ideas | Laws and Directives | development cards | luxury goods to fight over | titles to hold |

**Playable today** on one screen, against people or bots.
**On the way:** sharper bots, and play over the network.

<img src="docs/reference/assets/readme-hero.png" width="640" alt="Painted key art: Greek statesmen gathered around the board">

</div>

---

## Play it

You need Node.js 22 or newer and a desktop browser with WebGL.

```bash
npm install
npm run dev
```

Open the address it prints, seat the table and begin. New to the game? Read
[how to play](rules.md), or open the Codex from the in-game menu.

<sub>Built with React, TypeScript and three.js over a deterministic rules engine. Working on
it: [docs](docs/README.md) · [architecture](docs/reference/architecture.md) ·
[simulation](docs/reference/simulation.md) · [roadmap](docs/roadmap.md)</sub>
