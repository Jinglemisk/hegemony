import { getNationalIdeas } from "../../../game/ideas";
/* This is the Codex's rules CONTENT module (a chapter registry), not a hot-reloadable
   component file — it deliberately exports data (RULEBOOK) alongside the small inline
   render helpers, so Fast Refresh's one-kind-of-export rule doesn't apply. */
/* eslint-disable react-refresh/only-export-components */
import type { ReactNode } from "react";
import {
  getDevCards,
  getPlayerEventCards,
  getRiotTable,
  getResolutionCards,
  getYearCards,
} from "../../../game/content";
import {
  getAddPopsEffect,
  getBuilding,
  getBuildings,
  getLuxuryGoods,
  getTerrainDeck,
} from "../../../game/rules";
import { POLITICIANS, isHappinessLaw, isPriceLaw } from "../../../game/assembly";
import { DEFAULT_RULESET } from "../../../game/ruleset";
import { VICTORY_CARDS } from "../../../game/victory";
import { lastYear } from "../../../game/year";
import type {
  BuildingDefinition,
  EventCard,
  HegemonyState,
  PopType,
  Resource,
  SettlementKind,
  Terrain,
} from "../../../game/types";
import {
  presentBuildingEffects,
  presentLawEffect,
  presentUnrestOutcome,
  tieRule,
} from "../../../ui/effects";
import {
  RESOURCE_LABELS,
  formatPopLabel,
  formatResourceCost,
  formatSignedNumber,
  listed,
  numberWord,
} from "../../../ui/formatters";
import { RESOURCE_ORDER, resourceCssVars } from "../../../ui/resourceVisuals";
import { AnnotatedText, Prose } from "../../AnnotatedText";
import { EffectLine } from "../../EffectLine";
import { ResourceIcon } from "../../Sprites";
import { eventCardArtUrl } from "../events";
import { capitalize } from "../helpers";
import { EventTableRows } from "../modals/EventTableRows";

/**
 * The rulebook — the whole of Hegemony's rules, as chapters in the order you learn
 * the game, not a scatter of reference articles. It is the Codex's narrative head.
 *
 * The one law (same as the rest of the Codex): every NUMBER is sourced — capacities,
 * costs, thresholds, minimums all read from `G.ruleset` or the content tables at
 * render time, so a ruleset patch (a mode, a tune-panel override) rewrites the
 * rulebook for free and it can never quote a value the engine doesn't use. Only the
 * prose that explains the SHAPE of a rule is hand-written, and it holds no numbers.
 */

export type RuleChapter = {
  id: string;
  /** Chapter title — its contents button and the open chapter's heading. */
  title: string;
  /** Its raster on the Codex contents page. */
  icon: string;
  /** One-line "what this chapter is", for the search dropdown. */
  blurb: string;
  /** Extra search terms beyond the title/sub-headings (rule nouns a player might type). */
  keywords: string[];
  /** Jumpable sub-headings inside the chapter (the jump strip + deep search hits). */
  entries: Array<{ id: string; label: string }>;
  Body: (props: { G: HegemonyState }) => ReactNode;
};

const anchor = (chapter: string, sub: string) => `codex-${chapter}-${sub}`;

/** A per-turn cap as the Codex says it; null is no cap. */
const times = (cap: number | null) =>
  cap === null ? "as often as you can pay" : `up to ${cap} ${cap === 1 ? "time" : "times"}`;

// ── shared render helpers ────────────────────────────────────────────────────
//
// Every sentence in the rulebook is annotated HERE, at these three seams, not line
// by line: an entry's own markup (flavour, roster rows), each Note and each DefRow.
// `Prose` leaves components whole, so the seams never annotate one string twice.

/** A titled sub-section inside a chapter — the jump-strip destinations anchor here.
 *  The heading is a name and is never annotated. */
function Entry({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <article className="compendiumEntry" id={id}>
      <h3>{title}</h3>
      <Prose>{children}</Prose>
    </article>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="compendiumNote">
      <Prose>{children}</Prose>
    </p>
  );
}

/** A defined-term row: a label and its sourced value/description. A label passed as
 *  markup draws its own icon (the resource rows), so only a plain-string label is
 *  annotated — never both. */
function DefRow({ term, children }: { term: ReactNode; children: ReactNode }) {
  return (
    <li className="ruleDefRow">
      <span className="ruleDefTerm">
        {typeof term === "string" ? <AnnotatedText text={term} /> : term}
      </span>
      <span className="ruleDefBody">
        <Prose>{children}</Prose>
      </span>
    </li>
  );
}

function DefList({ children }: { children: ReactNode }) {
  return <ul className="ruleDefList">{children}</ul>;
}

/** Format one pop's income line straight from the ruleset's popIncome rule. */
function popIncomeText(G: HegemonyState, pop: PopType): string {
  const rule = G.ruleset.popIncome[pop];
  const parts: string[] = [];
  for (const resource of RESOURCE_ORDER) {
    const amount = rule.flat[resource];
    if (amount) {
      parts.push(`${amount > 0 ? "+" : ""}${amount} ${RESOURCE_LABELS[resource]}`);
    }
  }
  if (rule.primaryResource) {
    parts.push(`+${rule.primaryResource} of the tile's resource for each one on an open slot`);
  }
  return parts.join(" · ") || "no income";
}

/** A building's roster line. Its effect list cannot say two things: the Port's effect
 *  is its claim, and a building that needs a yield never stands on a hill. */
function buildingRuleText(building: BuildingDefinition): string {
  if (building.id === "port") {
    return "Claims one adjacent luxury good, and keeps it; needs the coast";
  }
  const text = presentBuildingEffects(building.effects).text;
  return building.needsYield ? `${text}; not on a hill` : text;
}

/** Aggregate the terrain deck into per-kind ranges — count and slot spread. */
function terrainSummary(G: HegemonyState) {
  const byKind = new Map<Terrain, { count: number; resource: Resource | null; slots: number[] }>();
  for (const tile of getTerrainDeck(G.definition.content)) {
    const existing = byKind.get(tile.terrain) ?? {
      count: 0,
      resource: tile.resource ? tile.resource.type : null,
      slots: [] as number[],
    };
    existing.count += 1;
    existing.slots.push(tile.slots);
    byKind.set(tile.terrain, existing);
  }
  const range = (values: number[]) => {
    if (values.length === 0) return "—";
    const min = Math.min(...values);
    const max = Math.max(...values);
    return min === max ? `${min}` : `${min}–${max}`;
  };
  const order: Terrain[] = ["forest", "mountain", "plains", "hill", "oracle"];
  return order
    .filter((kind) => byKind.has(kind))
    .map((kind) => {
      const data = byKind.get(kind)!;
      return {
        kind,
        count: data.count,
        resource: data.resource,
        slots: range(data.slots),
      };
    });
}

// ── the chapters ─────────────────────────────────────────────────────────────

const victory: RuleChapter = {
  id: "victory",
  title: "How to Win",
  icon: "victory/laurel",
  blurb: "The victory race — the public titles and how to hold them.",
  keywords: ["win", "victory", "titles", "cards", "minimum", "race", "endgame", "lead"],
  entries: [
    { id: anchor("victory", "race"), label: "The race" },
    { id: anchor("victory", "cards"), label: "The titles" },
  ],
  Body: ({ G }) => {
    const { victory } = G.ruleset;
    // The deck itself, not a copy of it. This table used to hand-name the cards —
    // "The Great Polis", "The Populous", "The Treasury" — while the game awarded
    // Polis Builder, Demos and Treasurer, so the rulebook did not name the cards
    // the rules deal out. Names, descriptions and the count all come from the
    // authored deck now, and the minimums from the ruleset beside it.
    return (
      <div className="compendiumStack">
        <Entry id={anchor("victory", "race")} title="The race">
          <Note>
            There are {numberWord(VICTORY_CARDS.length)} public titles, each awarded to the sole
            leader in one measure. Hold <strong>{victory.cardsToWin}</strong> of them at the{" "}
            <em>start of your own turn</em> and you win at once. A tie awards nothing, and every
            title can be taken back: each reads what stands on the board now.
          </Note>
          <Note>
            {victory.years === null ? (
              <>
                This game is open: it has no last year, and only the race ends it, with a stop after
                Year <strong>{lastYear(G)}</strong>. If that year passes before anyone holds{" "}
                {victory.cardsToWin}, the player holding the most titles wins.
              </>
            ) : (
              <>
                The game runs <strong>{lastYear(G)}</strong> years (see Years). If the last one
                passes before anyone holds {victory.cardsToWin}, the player holding the most titles
                wins.
              </>
            )}{" "}
            A tie is broken by the realm count: {victory.tiebreak.city} for each city, the capital
            included, {victory.tiebreak.colony} for each colony, {victory.tiebreak.building} for
            each building and {victory.tiebreak.good} for each luxury good you own, lent out or not.
            Then population, then seat order.
          </Note>
        </Entry>
        <Entry id={anchor("victory", "cards")} title="The titles & their minimums">
          <Note>
            A title can only be held once its measure passes a floor — set so nothing is winnable at
            setup or on turn one.
          </Note>
          <DefList>
            {VICTORY_CARDS.map((card) => (
              <DefRow key={card.id} term={card.name}>
                {card.description}, minimum <strong>{victory.minimums[card.metric]}</strong>.
              </DefRow>
            ))}
          </DefList>
        </Entry>
      </div>
    );
  },
};

const board: RuleChapter = {
  id: "board",
  title: "The Board",
  icon: "terrain/plains",
  blurb: "The island's terrain — what each kind yields and how much it can hold.",
  keywords: [
    "terrain",
    "tile",
    "hex",
    "forest",
    "mountain",
    "plains",
    "hill",
    "oracle",
    "slots",
    "yield",
    "coast",
    "island",
  ],
  entries: [
    { id: anchor("board", "terrain"), label: "Terrain" },
    { id: anchor("board", "special"), label: "Hills & the oracle" },
  ],
  Body: ({ G }) => (
    <div className="compendiumStack">
      <Entry id={anchor("board", "terrain")} title="Terrain">
        <Note>
          The island is a field of hexes ringed by sea. A land tile prints its terrain and a number
          of <em>slots</em>, nothing else. The slots are one pool: each building takes one, and each
          open slot holds one working slave, who makes {G.ruleset.popIncome.slaves.primaryResource}{" "}
          of the terrain's resource. Slaves beyond the open slots sit idle.{" "}
          {G.ruleset.placement.maxColoniesPerTile > 1
            ? "Two rivals' colonies may share a tile and split its slots; the colony founded first takes the odd one."
            : "A tile holds one settlement."}
        </Note>
        {/* The terrain leads with its own icon; the resource's rides in the yield
            beside it, so neither word wears the other's picture. */}
        <ul className="compendiumCostList">
          {terrainSummary(G).map((row) => (
            <li className="compendiumCostRow" key={row.kind}>
              <span className="compendiumCostLabel">
                {capitalize(row.kind)} <em className="ruleDim">×{row.count}</em>
              </span>
              <span className="compendiumCostValue">
                {row.resource
                  ? `slaves make ${RESOURCE_LABELS[row.resource]}`
                  : "slaves make nothing"}
              </span>
              <span className="compendiumCostNote">
                {row.slots === "0" ? "unsettleable" : `${row.slots} slots`}
              </span>
            </li>
          ))}
        </ul>
      </Entry>
      <Entry id={anchor("board", "special")} title="Hills & the oracle">
        <Note>
          <strong>Hills</strong> have no resource: their slots hold buildings and their slaves make
          nothing, so a hill city is freemen, citizens and buildings fed from elsewhere.
        </Note>
        <Note>
          The single <strong>oracle</strong> tile is sacred ground: it can never be settled, by
          founding, upgrade, or any event.
        </Note>
      </Entry>
    </div>
  ),
};

const resources: RuleChapter = {
  id: "resources",
  title: "Resources",
  icon: "resources/stockpile",
  blurb: "The five resources: four goods and influence.",
  keywords: [
    "wood",
    "stone",
    "gold",
    "food",
    "influence",
    "happiness",
    "material",
    "stockpile",
    "economy",
  ],
  entries: [{ id: anchor("resources", "six"), label: "The five" }],
  Body: ({ G }) => (
    <div className="compendiumStack">
      <Entry id={anchor("resources", "six")} title="The five">
        <Note>
          Four are drawn from land and pops: wood, stone, food and gold. The fifth, influence, is
          civic weight. Gold comes from pops, trade and events, never from a tile. No stock goes
          below zero, except food during your own turn: a charge takes what you hold and no more.
          Happiness is not a stock: it is a level read off the board (see Happiness &amp; Unrest).
        </Note>
        <DefList>
          {RESOURCE_ORDER.map((resource) => (
            <DefRow
              key={resource}
              term={
                <span style={resourceCssVars(resource)} className="ruleResTerm">
                  <ResourceIcon resource={resource} /> {RESOURCE_LABELS[resource]}
                </span>
              }
            >
              {resource === "wood" || resource === "stone"
                ? "A building material, worked from the land by slaves."
                : resource === "food"
                  ? `${G.ruleset.economy.baseIncome.food ? `Every settlement grows ${G.ruleset.economy.baseIncome.food} of its own at income, and slaves on plains grow more.` : "Slaves on plains grow it."} It feeds freemen and citizens; end your turn short and one pop leaves for each missing food.`
                  : resource === "gold"
                    ? "Earned by freemen and events, and the stock Treasurer counts."
                    : `Civic weight: spent on demotions, calm, the Dole, riot insurance and ${G.ruleset.ideas.purchases === 1 ? "a second Idea" : "more Ideas"}; its great sink is the Assembly.`}
            </DefRow>
          ))}
        </DefList>
      </Entry>
    </div>
  ),
};

const population: RuleChapter = {
  id: "population",
  title: "Population",
  icon: "pops/crowd",
  blurb: "Citizens, freemen and slaves — what each earns, eats and needs.",
  keywords: [
    "pops",
    "citizens",
    "freemen",
    "slaves",
    "population",
    "income",
    "upkeep",
    "capacity",
    "class",
  ],
  entries: [
    { id: anchor("population", "classes"), label: "The three classes" },
    { id: anchor("population", "capacity"), label: "Capacity" },
  ],
  Body: ({ G }) => (
    <div className="compendiumStack">
      <Entry id={anchor("population", "classes")} title="The three classes">
        <Note>
          Every settlement is worked by three kinds of pop. Each earns and eats a fixed amount every
          income, straight from the ruleset:
        </Note>
        <DefList>
          {(["citizens", "freemen", "slaves"] as PopType[]).map((pop) => (
            <DefRow key={pop} term={capitalize(formatPopLabel(pop, 2))}>
              {popIncomeText(G, pop)}
            </DefRow>
          ))}
        </DefList>
        <Note>
          One pop, one output. A slave on an open slot makes the tile's resource and eats nothing; a
          freeman makes gold and eats {-(G.ruleset.popIncome.freemen.flat.food ?? 0)} food, a
          citizen makes influence and eats {-(G.ruleset.popIncome.citizens.flat.food ?? 0)} food.
          Citizens are never grown: every citizen after setup is a promoted freeman.
        </Note>
      </Entry>
      <Entry id={anchor("population", "capacity")} title="Capacity">
        <Note>
          A settlement holds only so many pops (see Settlements), and no building raises the cap.
          Every way to add a pop needs room: growing, moving, a pop card, the Voyage's settlers, and
          an Idea or Law grant. Growing, moving and Idea or Law grants count pops already on their
          way. There is no penalty for standing over the cap: a Law that cuts capacity only blocks
          new pops.
        </Note>
      </Entry>
    </div>
  ),
};

const settlements: RuleChapter = {
  id: "settlements",
  title: "Settlements",
  icon: "settlements/city",
  blurb: "Capitals, cities and colonies — capacities and what each can do.",
  keywords: [
    "capital",
    "city",
    "colony",
    "found",
    "upgrade",
    "settlement",
    "capacity",
    "build",
    "metropolis",
  ],
  entries: [
    { id: anchor("settlements", "kinds"), label: "The three kinds" },
    { id: anchor("settlements", "expansion"), label: "Founding & upgrading" },
  ],
  Body: ({ G }) => (
    <div className="compendiumStack">
      <Entry id={anchor("settlements", "kinds")} title="The three kinds">
        <ul className="compendiumCostList">
          {(["capital", "city", "colony"] as SettlementKind[]).map((kind) => {
            const rule = G.ruleset.settlements[kind];
            return (
              <li className="compendiumCostRow" key={kind}>
                <span className="compendiumCostLabel">{capitalize(kind)}</span>
                <span className="compendiumCostValue">{rule.popCapacity} pop cap</span>
                <span className="compendiumCostNote">
                  {rule.canBuildBuildings
                    ? "builds on its tile's slots"
                    : "no buildings but a Port on the coast"}
                </span>
              </li>
            );
          })}
        </ul>
        <Note>
          You begin with a capital (a metropolis of {G.ruleset.placementPopCounts.capital} pops,{" "}
          {G.ruleset.placementCitizens.capital} of them a citizen) and one founding colony. Only
          cities and the capital may raise buildings; in a colony every slot is a work slot, and the
          one thing it may raise is a Port on the coast.
        </Note>
        <Note>
          Your pieces are {G.ruleset.pieces.colonies} colonies and {G.ruleset.pieces.cities} cities;
          the capital is its own piece. Upgrading a colony hands its piece back, so once every
          colony piece stands the way to expand again is to make one of them a city.
        </Note>
      </Entry>
      <Entry id={anchor("settlements", "expansion")} title="Founding & upgrading">
        <DefList>
          <DefRow term="Found a colony">
            <strong>Base cost:</strong> {formatResourceCost(G.ruleset.actionCosts.foundColony)} and
            a colony piece — beside an owned settlement, or on any coastal tile if you hold a coast
            (sailing, not teleporting). The pop you send moves free.
          </DefRow>
          <DefRow term="Upgrade colony → city">
            <strong>Base cost:</strong>{" "}
            {formatResourceCost(G.ruleset.actionCosts.upgradeColonyToCity)} and a city piece — lifts
            the pop cap, unlocks building, and returns the colony piece. Cities never stand side by
            side, and the new city drives off a rival colony on its tile.
          </DefRow>
        </DefList>
      </Entry>
    </div>
  ),
};

const turn: RuleChapter = {
  id: "turn",
  title: "The Turn",
  icon: "market/income",
  blurb: "Income, then your actions, then end — and the per-turn limits.",
  keywords: [
    "turn",
    "income",
    "actions",
    "end turn",
    "phase",
    "order",
    "verbs",
    "grow",
    "move",
    "build",
    "calm",
    "card",
  ],
  entries: [
    { id: anchor("turn", "flow"), label: "The flow" },
    { id: anchor("turn", "throttles"), label: "Per-turn limits" },
  ],
  Body: ({ G }) => (
    <div className="compendiumStack">
      <Entry id={anchor("turn", "flow")} title="The flow">
        <Note>
          A turn resolves in order: your pops on the move <strong>arrive</strong>, then{" "}
          <strong>victory</strong>, then <strong>income</strong> (every settlement earns and eats),
          your drawn <strong>event</strong>, your
          <strong> actions</strong>, then <strong>End Turn</strong>. Hunger, then riots and revolts,
          are checked when you end your turn, before it passes.
        </Note>
        <Note>
          The verbs are Grow, People (promote, demote, move), Expand (found, upgrade), Build, Civic
          (calm, the Dole, Ideas, development cards) and Trade (offers to the other seats). Anything
          that targets the map — founding, growing, moving, promoting — is a click on the board
          itself.
        </Note>
      </Entry>
      <Entry id={anchor("turn", "throttles")} title="Per-turn limits">
        <Note>
          Some actions are limited so a turn can&rsquo;t do everything at once, one unit a use: the
          Dole {times(G.ruleset.turnCaps.dole)}, civic calm {times(G.ruleset.turnCaps.calm)}, the
          ladder {times(G.ruleset.turnCaps.ladder)} (promotions and demotions together) and growing{" "}
          {times(G.ruleset.turnCaps.grow)} in each settlement. A turn also has one pop move, and one
          development card bought and one played.{" "}
          {G.ruleset.ideas.purchases === 1
            ? "An Idea can be bought once per game."
            : `${G.ruleset.ideas.purchases} Ideas can be bought per game.`}{" "}
          Founding, upgrading and building are limited by what you can pay and by your pieces.
        </Note>
      </Entry>
    </div>
  ),
};

const ladder: RuleChapter = {
  id: "ladder",
  title: "Growing & the Ladder",
  icon: "pops/promote",
  blurb: "Grow new pops, promote or demote them, and move them between settlements.",
  keywords: ["grow", "promote", "demote", "ladder", "class", "move", "slave", "freeman", "citizen"],
  entries: [
    { id: anchor("ladder", "grow"), label: "Growing" },
    { id: anchor("ladder", "ladder"), label: "The ladder" },
    { id: anchor("ladder", "move"), label: "Moving" },
  ],
  Body: ({ G }) => {
    const promotes = Object.entries(G.ruleset.ladder.promoteCosts) as Array<
      [PopType, Partial<typeof G.ruleset.growPopCosts.slaves>]
    >;
    const demotes = Object.entries(G.ruleset.ladder.demoteCosts) as Array<
      [PopType, Partial<typeof G.ruleset.growPopCosts.slaves>]
    >;
    return (
      <div className="compendiumStack">
        <Entry id={anchor("ladder", "grow")} title="Growing">
          <Note>
            Grow adds one new pop to a settlement with room, {times(G.ruleset.turnCaps.grow)} per
            settlement a turn. Guild Charter doubles the capital&rsquo;s and stops the
            colonies&rsquo;. These are base costs; the action picker shows the effective cost under
            standing Laws.
          </Note>
          <DefList>
            {(
              Object.entries(G.ruleset.growPopCosts) as Array<
                [PopType, Partial<typeof G.ruleset.growPopCosts.slaves>]
              >
            ).map(([pop, cost]) => (
              <DefRow key={pop} term={capitalize(formatPopLabel(pop, 1))}>
                {formatResourceCost(cost)}
              </DefRow>
            ))}
          </DefList>
        </Entry>
        <Entry id={anchor("ladder", "ladder")} title="The ladder">
          <Note>
            Promote a pop up a class, or demote it down, {times(G.ruleset.turnCaps.ladder)} a turn
            in all: promotions and demotions share the limit, and a free promotion still counts.
            Promotion buys civic standing; demotion frees labour. The list below shows base costs;
            the picker shows each effective cost.
          </Note>
          <DefList>
            {promotes.map(([pop, cost]) => (
              <DefRow key={`p-${pop}`} term={`Promote ${formatPopLabel(pop, 1)}`}>
                {formatResourceCost(cost)}
              </DefRow>
            ))}
            {demotes.map(([pop, cost]) => (
              <DefRow key={`d-${pop}`} term={`Demote ${formatPopLabel(pop, 1)}`}>
                {formatResourceCost(cost)}
              </DefRow>
            ))}
          </DefList>
        </Entry>
        <Entry id={anchor("ladder", "move")} title="Moving">
          <Note>
            One move per turn carries pops between two of your settlements for{" "}
            {formatResourceCost(G.ruleset.movePopCost)} a pop. The target must have room, and they
            arrive at the start of your next turn. Pops on the move are still in your realm: their
            slaves count against your happiness, and all of them count for your titles and your
            votes.
          </Note>
        </Entry>
      </div>
    );
  },
};

const buildings: RuleChapter = {
  id: "buildings",
  title: "Buildings",
  icon: "buildings/build",
  blurb: "The building roster: costs and effects, one of each per settlement.",
  keywords: [
    "building",
    "buildings",
    "marketplace",
    "temple",
    "estate",
    "granary",
    "forum",
    "port",
    "cost",
  ],
  entries: [{ id: anchor("buildings", "roster"), label: "The roster" }],
  Body: ({ G }) => (
    <div className="compendiumStack">
      <Entry id={anchor("buildings", "roster")} title="The roster">
        <Note>
          Cities and the capital raise buildings into their slots, one of each per settlement. Each
          building takes a slot a slave could work. A colony raises nothing but a Port on the coast.
          Roster prices below are base costs; build controls show effective costs.
        </Note>
        <ul className="compendiumCostList">
          {getBuildings(G.definition.content).map((building) => (
            <li className="compendiumCostRow" key={building.id}>
              <span className="compendiumCostLabel">{building.name}</span>
              <span className="compendiumCostValue">
                Base cost: {formatResourceCost(building.cost)}
              </span>
              <span className="compendiumCostNote">{buildingRuleText(building)}</span>
            </li>
          ))}
        </ul>
      </Entry>
    </div>
  ),
};

const luxuries: RuleChapter = {
  id: "luxuries",
  title: "Luxury Goods",
  icon: "resources/luxury",
  blurb: "Seven coastal goods, claimed by Ports, that raise your happiness.",
  keywords: [
    "luxury",
    "luxuries",
    "port",
    "coastal",
    "coast",
    "claim",
    "mooring",
    "effective",
    "dye",
    "pearls",
    "coral",
    "glassware",
    "incense",
    "linen",
    "silphium",
  ],
  entries: [
    { id: anchor("luxuries", "claim"), label: "The Port & the claim" },
    { id: anchor("luxuries", "offset"), label: "The standing offset" },
    { id: anchor("luxuries", "roster"), label: "The seven goods" },
  ],
  Body: ({ G }) => {
    const lux = G.ruleset.economy.luxury;
    const port = getBuilding(G.definition.content, "port");

    return (
      <div className="compendiumStack">
        <Entry id={anchor("luxuries", "claim")} title="The Port & the claim">
          <Note>
            Each good sits off the shared vertex of two coastal tiles. A Port
            {port ? <> (base cost {formatResourceCost(port.cost)})</> : null} raised in a settlement
            on either tile claims it — a colony may raise one too. The first Port wins. A good
            counts only while its holder has a Port beside it, and a second one is a backup. Lose
            every such Port, to a riot's fire or a rival's city, and the good goes back to the board
            unclaimed: the next Port built beside it claims it, yours included, and one already
            standing does not. A Port needs the coast and a good adjacent, claimed or not; beside a
            rival's good it lets you take that good in trade.
          </Note>
        </Entry>
        <Entry id={anchor("luxuries", "offset")} title="The standing offset">
          <Note>
            Every good you hold adds +{lux.happinessPerGood} to your happiness for as long as you
            hold it, and there is no limit on how many count. The riot and revolt lines and the
            Beloved of the People laurel both read it. A Blockade year counts none of them.
          </Note>
        </Entry>
        <Entry id={anchor("luxuries", "roster")} title="The seven goods">
          <ul className="compendiumCostList">
            {getLuxuryGoods(G.definition.content).map((good) => (
              <li className="compendiumCostRow" key={good.id}>
                <span className="compendiumCostLabel">{good.name}</span>
                <span className="compendiumCostNote">{good.flavour}</span>
              </li>
            ))}
          </ul>
        </Entry>
      </div>
    );
  },
};

const unrest: RuleChapter = {
  id: "unrest",
  title: "Happiness & Unrest",
  icon: "unrest/riot",
  blurb: "What happiness is made of, the calm you can buy, and the riot table.",
  keywords: [
    "happiness",
    "unrest",
    "riot",
    "revolt",
    "starve",
    "food",
    "shortage",
    "calm",
    "insurance",
    "stabilize",
    "bread",
  ],
  entries: [
    { id: anchor("unrest", "pressure"), label: "The level" },
    { id: anchor("unrest", "calm"), label: "Buying calm" },
    { id: anchor("unrest", "riot"), label: "The riot table" },
  ],
  Body: ({ G }) => {
    const u = G.ruleset.economy.unrest;
    const calm = G.ruleset.civicCalm;
    const content = G.definition.content;
    // The level's terms named from the content: the buildings that state happiness, the
    // Laws that add a line of their own, and the year cards that clear every token.
    const buildingTerms = getBuildings(content).flatMap((building) =>
      building.effects.flatMap((effect) =>
        effect.type === "happiness"
          ? [`${formatSignedNumber(effect.amount)} for every ${building.name}`]
          : [],
      ),
    );
    const happinessLaws = getResolutionCards(content)
      .filter(isHappinessLaw)
      .map((card) => card.name)
      .sort();
    const clearAll = getYearCards(content)
      .filter((card) => card.effect.type === "unrestTokens" && card.effect.change === "clearAll")
      .map((card) => card.name);
    return (
      <div className="compendiumStack">
        <Entry id={anchor("unrest", "pressure")} title="The level">
          <Note>
            Happiness is a level you read off the board, and nothing is saved up. Count{" "}
            {listed([
              ...buildingTerms,
              `+${G.ruleset.economy.luxury.happinessPerGood} for every luxury`,
            ])}
            , then take 1 for every {G.ruleset.economy.slavesPerUnhappiness} slaves in your realm,
            those on the move included, and 1 for every Unrest token. Calm bought this year adds +
            {calm.happiness}, and a standing Law can add a line of its own (
            {happinessLaws.join(", ")}). If nothing on the board changes, the level is the same next
            turn.
          </Note>
          <Note>
            Unrest tokens are the one part that stays. Cards and Directives place them: a happiness
            loss of any size places one token, and a gain clears one ({listed(clearAll)} clears them
            all). They cannot be bought off. A riot or a revolt clears them all.
          </Note>
          <Note>
            Hunger is separate. Your freemen and citizens eat at income, which can take your food
            below zero. You have that turn to buy the food back. If you end the turn short, one pop
            leaves per missing food and food returns to zero, before the riot check. You choose
            which freemen or citizens leave; freemen are picked first unless you change it.
          </Note>
        </Entry>
        <Entry id={anchor("unrest", "calm")} title="Buying calm">
          <Note>
            Civic calm can be bought {times(G.ruleset.turnCaps.calm)} a turn, either payment, each
            worth +{calm.happiness} happiness this year. It expires when the year turns and does not
            count toward Beloved of the People. These are base costs; the payment picker shows
            effective costs:
          </Note>
          <DefList>
            <DefRow term="Stabilize Province">
              {`${calm.influenceCost} ${RESOURCE_LABELS.influence}`}
            </DefRow>
            <DefRow term="Bread & Circuses">{`${calm.goldCost} ${RESOURCE_LABELS.gold}`}</DefRow>
          </DefList>
        </Entry>
        <Entry id={anchor("unrest", "riot")} title="The riot table">
          <Note>
            At a level of {u.riotThreshold} or below when you end your turn, your Unrest tokens
            clear and a riot rolls before the turn passes. Declare insurance first (each once, +1 to
            the roll); the concession demotes a citizen. Pop losses take slaves first, then freemen,
            then citizens
            {G.ruleset.devCards.riotCard
              ? ", and for each one you may discard a held development card, drawn at random, instead"
              : ""}
            . At {u.revoltThreshold} or below it is a revolt instead:{" "}
            {presentUnrestOutcome(G.ruleset, "revolt").share.toLowerCase()} your slaves leave,
            rounded down, your tokens clear, and nothing is rolled.
          </Note>
          <p className="compendiumFlavor">{getRiotTable(G.definition.content).flavor}</p>
          <EventTableRows table={getRiotTable(G.definition.content)} result={null} />
        </Entry>
      </div>
    );
  },
};

const years: RuleChapter = {
  id: "years",
  title: "Years & Cards",
  icon: "events/die",
  blurb: "The year deck that is the clock, and the player deck.",
  keywords: ["year", "clock", "deck", "event", "year card", "player deck", "draw", "drought"],
  entries: [
    { id: anchor("years", "clock"), label: "The clock" },
    { id: anchor("years", "decks"), label: "The decks" },
  ],
  Body: ({ G }) => {
    const yearCards = getYearCards(G.definition.content);

    return (
      <div className="compendiumStack">
        <Entry id={anchor("years", "clock")} title="The clock">
          <Note>
            A year is one turn for every seat. As each year opens, the top card of the year deck is
            turned up and stands for that year. The card under it shows as next year&rsquo;s and
            acts only when its year opens; the rest stay hidden, and nothing shows past the last
            year. The seat that plays first moves on one place each year.
          </Note>
          <Note>
            {G.ruleset.victory.years === null
              ? `This game is open, stopping after Year ${lastYear(G)}`
              : `The game runs ${lastYear(G)} years`}{" "}
            and the deck holds {countCopies(yearCards)} cards; a longer game shuffles the spent
            cards back in a year early, so next year&rsquo;s card can show. After the last year the
            age ends.
          </Note>
        </Entry>
        <Entry id={anchor("years", "decks")} title="The decks">
          <Note>
            Most year cards strike out one term for every realm for the whole year, a class
            building's raise included.{" "}
            {listed(
              yearCards
                .filter((card) => card.effect.type === "unrestTokens")
                .map((card) => card.name),
            )}{" "}
            act once, on everyone, when they are turned up. The <strong>player deck</strong> (
            {countCopies(getPlayerEventCards(G.definition.content))} cards) deals you a private card
            each income.
          </Note>
          <Note>
            {listed(
              getPlayerEventCards(G.definition.content)
                .filter((card) => getAddPopsEffect(card.effects))
                .map((card) => card.name),
            )}{" "}
            {G.ruleset.events.optionalPops
              ? "offer a pop: take it in a settlement with room, or decline. A declined card goes to the bottom of the player deck and gives nothing, and the table sees which card it was."
              : "put a pop in a settlement with room."}{" "}
            With no room anywhere, the card is discarded.
          </Note>
          <DefList>
            {yearCards.map((card) => (
              <DefRow key={card.id} term={`${card.name} ×${card.count}`}>
                {card.text}
              </DefRow>
            ))}
          </DefList>
          <p className="compendiumNote ruleDeckLabel">Player deck</p>
          <div className="codexCardGallery">
            {getPlayerEventCards(G.definition.content).map((card) => (
              <RulebookCard card={card} key={card.id} />
            ))}
          </div>
        </Entry>
      </div>
    );
  },
};

const trade: RuleChapter = {
  id: "trade",
  title: "Trade",
  icon: "market/handshake",
  blurb: "Offers between the seats: what trades, who answers, and how a deal settles.",
  keywords: [
    "trade",
    "offer",
    "counter",
    "accept",
    "decline",
    "settle",
    "withdraw",
    "ready",
    "bank",
    "dole",
    "price",
    "deal",
    "yearly",
    "loan",
    "lease",
  ],
  entries: [
    { id: anchor("trade", "offers"), label: "Offers" },
    { id: anchor("trade", "settling"), label: "Settling" },
    { id: anchor("trade", "deals"), label: "Standing deals" },
    { id: anchor("trade", "prices"), label: "No bank" },
    { id: anchor("trade", "assembly"), label: "In the Assembly" },
  ],
  Body: ({ G }) => (
    <div className="compendiumStack">
      <Entry id={anchor("trade", "offers")} title="Offers">
        <Note>
          On your turn, once your event card is resolved, the Trade disc opens an offer. Wood,
          stone, food, gold, influence, claimed luxury goods and pops all trade; votes, Ideas, Laws,
          settlements and buildings never do.
        </Note>
        <Note>
          An offer goes to the table, or only to the seats you pick. Every seat sees it, and the
          seats it names accept, decline or counter. Each side gives at least one thing, at any
          ratio, and only what it holds.
        </Note>
      </Entry>
      <Entry id={anchor("trade", "settling")} title="Settling">
        <Note>
          The first seat to accept trades, at once; both sides are checked again as it settles. A
          counter waits for you to take it, and dies with the offer if another seat accepts first.
          You may withdraw an offer, and your open offers close when your turn ends.
        </Note>
        <Note>
          A luxury good carries its +{G.ruleset.economy.luxury.happinessPerGood} happiness to its
          new holder. Pops leave at once, travel like a move to a settlement with room picked on the
          map, and arrive at the start of their new owner&rsquo;s next turn; from the trade on they
          are its pops.
        </Note>
        <Note>
          A thing pays once a year. Pops traded after your income this year have worked: if their
          new owner&rsquo;s turn comes later this year, they land after its income, so they make
          nothing and eat nothing there until next year.
        </Note>
      </Entry>
      <Entry id={anchor("trade", "deals")} title="Standing deals">
        <Note>
          An offer may also carry stocks every year and luxury goods on loan. The trade is this
          year&rsquo;s exchange; from next year each seat settles at its own income, paying its line
          and taking what its partner has paid, so your stocks never move on another seat&rsquo;s
          turn. In a year you play before your partner, their payment reaches you at your next
          income. When the game ends, every payment still waiting reaches its receiver before the
          titles are counted.
        </Note>
        <Note>
          A lent good stays its owner&rsquo;s, Port and all; the borrower needs no Port and counts
          its +{G.ruleset.economy.luxury.happinessPerGood} while the loan stands, for one turn or
          until the deal ends. Either seat may end a deal on its own turn: the year runs out, then
          it closes. A seat short of its line pays what it holds, and its partner keeps the deal or
          cancels it at its next income. Bots weigh a deal you offer and propose none.
        </Note>
      </Entry>
      <Entry id={anchor("trade", "prices")} title="No bank">
        <Note>
          There is no bank. Trade is the only way to turn one stock into another, apart from the
          Dole, where {G.ruleset.dole.influenceCost} influence buys {G.ruleset.dole.food} food,{" "}
          {times(G.ruleset.turnCaps.dole)} a turn. Nothing anchors a price: a deal is whatever two
          seats agree.
        </Note>
      </Entry>
      <Entry id={anchor("trade", "assembly")} title="In the Assembly">
        <Note>
          Until every seat presses Ready, any seat may offer and answer. A Ready seat makes no new
          offers. When the last seat is Ready, open offers close and the ballots begin.
        </Note>
      </Entry>
    </div>
  ),
};

/** How each kind of development card reads in the Codex's card list. */
const DEV_KIND_WORDS = {
  yield: "Yield, on the draw",
  held: "Held",
  rival: "Held, played on a rival",
} as const;

const deck: RuleChapter = {
  id: "deck",
  title: "Development Cards",
  icon: "events/convoy",
  blurb: "Gold buys a card a turn: yields land at once, held cards wait in your hand.",
  keywords: [
    "development",
    "card",
    "deck",
    "hand",
    "buy",
    "yield",
    "held",
    "rival",
    "caravan",
    "settlers",
    "raiders",
    "informer",
    "free",
    "riot",
  ],
  entries: [
    { id: anchor("deck", "buying"), label: "Buying" },
    { id: anchor("deck", "hand"), label: "The hand" },
    { id: anchor("deck", "happiness"), label: "Happiness and the hand" },
    { id: anchor("deck", "cards"), label: "The cards" },
  ],
  Body: ({ G }) => {
    const cards = getDevCards(G.definition.content);
    const rules = G.ruleset.devCards;
    return (
      <div className="compendiumStack">
        <Entry id={anchor("deck", "buying")} title="Buying">
          <Note>
            Once a turn, after your event card, pay {formatResourceCost(G.ruleset.devCards.cost)}{" "}
            and draw the top development card. One deck of {countCopies(cards)} serves the table;
            when it runs out, the discards are shuffled into a new pile.
          </Note>
          <Note>
            A yield resolves the moment it is drawn: the table sees it, you take what it gives, and
            it goes to the discards. Your settlements are your capital, cities and colonies; your
            pops are every slave, freeman and citizen, those on the move included.
          </Note>
        </Entry>
        <Entry id={anchor("deck", "hand")} title="The hand">
          <Note>
            Every other development card goes into your hand, face down. Everyone sees how many each
            seat holds, never which. On your turn you may play one you did not draw this turn. It
            resolves at once and goes to the discards, face up.
          </Note>
          <Note>
            Raiders, Agitators and an Informer name a rival when you play them, and cannot take what
            that rival does not have: Raiders names a stock the rival holds, and an Informer needs a
            rival who holds a development card.
          </Note>
          <Note>
            Held cards trade. An offer names how many, never which: the seat that gives them picks,
            as it sends, accepts or takes a counter, and only the two seats see which moved. A card
            you receive is never played on the turn you received it.
          </Note>
        </Entry>
        <Entry id={anchor("deck", "happiness")} title="Happiness and the hand">
          {rules.freeCard ? (
            <Note>
              At the end of your own turn, at the riot check, a happiness level of{" "}
              {formatSignedNumber(rules.freeCardLevel)} or higher draws one card free. Calm does not
              count, the level is read after hunger, and there is no food condition. A yield lands
              at once; a held card is playable from your next turn. With the pile and the discards
              empty, nothing is drawn.
            </Note>
          ) : null}
          {rules.freeCard ? (
            <Note>
              A luxury good counts toward one free card a year. If your goods lifted you to the
              line, they have counted: lent or traded on in the same year, they still hold off a
              riot but count nothing toward another seat&rsquo;s free card. A realm at the line
              without its goods keeps them fresh.
            </Note>
          ) : null}
          {rules.riotCard ? (
            <Note>
              When a riot takes pops, you answer each one: lose the pop, or discard a held card
              drawn at random. You choose before the card is drawn. It is a discard, not your card
              for the turn. Buildings and stocks go as the row says, and a revolt still costs its
              slaves.
            </Note>
          ) : null}
        </Entry>
        <Entry id={anchor("deck", "cards")} title="The cards">
          <DefList>
            {cards.map((card) => (
              <DefRow key={card.id} term={`${card.name} ×${card.count}`}>
                {`${DEV_KIND_WORDS[card.kind]}. ${card.text}`}
              </DefRow>
            ))}
          </DefList>
        </Entry>
      </div>
    );
  },
};

const assembly: RuleChapter = {
  id: "assembly",
  title: "The Assembly",
  icon: "assembly/agora",
  blurb: "The agora: politicians, resolutions, voting, and the laws that stand.",
  keywords: [
    "assembly",
    "politician",
    "politicians",
    "resolution",
    "law",
    "laws",
    "directive",
    "stele",
    "stelae",
    "vote",
    "voting",
    "ballot",
    "bribe",
    "bribery",
    "repeal",
    "kept",
    "patron",
    "patronage",
    "agora",
    "demosthenes",
    "perdiccas",
    "kleistophenes",
    "stratokles",
  ],
  entries: [
    { id: anchor("assembly", "when"), label: "When it convenes" },
    { id: anchor("assembly", "propose"), label: "Proposing" },
    { id: anchor("assembly", "vote"), label: "Voting" },
    { id: anchor("assembly", "laws"), label: "Laws & Directives" },
    { id: anchor("assembly", "power"), label: "Power & patrons" },
    {
      id: anchor("assembly", "politicians"),
      label: `The ${numberWord(POLITICIANS.length)} politicians`,
    },
  ],
  Body: ({ G }) => {
    const rules = G.ruleset.assembly;
    const lawmakers = POLITICIANS.filter((politician) => politician.kind === "law");
    const directivemakers = POLITICIANS.filter((politician) => politician.kind !== "law");
    // The single-price-Law rule reads the cards' own effects, so the list does too.
    const priceLaws = getResolutionCards(G.definition.content)
      .filter(isPriceLaw)
      .map((card) => card.name);

    return (
      <div className="compendiumStack">
        <Entry id={anchor("assembly", "when")} title="When it convenes">
          <Note>
            The Assembly meets every{" "}
            {rules.everyYears === 2 ? "other" : numberWord(rules.everyYears)} year from Year{" "}
            <strong>{rules.firstYear}</strong>, before the year's opener takes their turn. Nothing
            else happens while it sits — the whole table proposes and votes, then play resumes.
          </Note>
          <Note>
            This is what Influence is for. Everything the Assembly asks of you to draw or repeal is
            paid in influence. Extra votes take gold or influence. Participation prices in this
            reference are base costs; Assembly controls show effective costs.
          </Note>
        </Entry>

        <Entry id={anchor("assembly", "propose")} title="Proposing">
          <Note>
            Every player decides independently and in secret whether to propose one resolution or
            pass. There is no house resolution.
          </Note>
          <DefList>
            <DefRow term="Draw">
              Pay <strong>{rules.drawCost}</strong> influence to draw from a politician{" "}
              <em>you choose</em>. The politician is your pick; the resolution is not. You see it in
              secret.
            </DefRow>
            <DefRow term="One draw">
              You may propose your draw or discard it and pass. No redraw.
            </DefRow>
            <DefRow term="Propose">
              Seal the resolution for the ballot. A Stratokles Directive must name one rival; both
              the Directive and its target are revealed before voting. One proposal per player per
              Assembly.
            </DefRow>
            {rules.keptLaws ? (
              <DefRow term="Kept Law">
                A Law that would replace a protected Law is blocked, but you may still seal it. It
                is checked again at its turn on the ballot: if it is still blocked, it is not voted
                and you keep it. Everyone sees it. At the next sitting propose it with no draw, or
                draw a new card; drawing, a repeal or a pass sends it to the discards.
              </DefRow>
            ) : null}
            <DefRow term="Repeal">
              For <strong>{rules.repealCost}</strong> influence, move to strike a standing Law whose
              protection has ended, instead. It is voted like any other resolution — undoing a law
              is as political as passing one.
            </DefRow>
            <DefRow term="Pass">Say nothing. Always available, whatever your influence.</DefRow>
          </DefList>
        </Entry>

        <Entry id={anchor("assembly", "vote")} title="Voting">
          <Note>
            The ballot is voted one resolution at a time,{" "}
            {rules.keptLaws ? "repeals first, then the rest in turn order" : "in turn order"},{" "}
            <strong>openly</strong> — every vote is visible as it lands, so the last seat to speak
            on a close vote is a kingmaker.
          </Note>
          <DefList>
            <DefRow term="Your votes">
              One seat vote plus one per citizen. Rural Bloc changes settlement votes. Isonomia
              fixes its target’s base at one.
            </DefRow>
            <DefRow term="Majority">
              More yea than nay carries. {capitalize(tieRule(G.ruleset))}.
            </DefRow>
            <DefRow term="Bribe">
              <strong>{rules.briberyCost}</strong> gold or influence buys one extra vote, up to{" "}
              <strong>{rules.briberyCap}</strong> per player per assembly, bought on your turn to
              cast. They count on every ballot left in the sitting. The cap is what stops a hoard
              from simply buying the outcome.
            </DefRow>
          </DefList>
        </Entry>

        <Entry id={anchor("assembly", "laws")} title="Laws & Directives">
          {/* Which politicians deal in what is authored data (POLITICIANS), so the
              prose counts them instead of quoting "three of the four" and naming
              Stratokles by hand. */}
          <Note>
            A resolution is not a one-year buff — it changes how the game is played.{" "}
            {capitalize(numberWord(lawmakers.length))} of the {numberWord(POLITICIANS.length)}{" "}
            politicians deal in <strong>Laws</strong>: table-wide rules that stand until repealed,
            each with a downside, so a vote is a referendum on which strategy the table backs.
          </Note>
          <Note>
            {directivemakers.length === 1 ? "The other, " : "The others, "}
            {directivemakers.map((politician) => politician.name).join(" and ")},{" "}
            {directivemakers.length === 1 ? "deals" : "deal"} in <strong>Directives</strong>:
            one-time upheavals aimed at a rival chosen by their author. Each leaves a permanent
            monument on his stack.
          </Note>
          <DefList>
            <DefRow term="The cap">
              <strong>{rules.lawCap}</strong> Laws may stand at once. At the cap, a passed Law
              automatically replaces the oldest. A new price Law also replaces the standing price
              Law; the price Laws are {priceLaws.join(", ")}. Stratokles's monuments take no slot —
              they are not rules.
            </DefRow>
            <DefRow term="Uniqueness">A Law already standing cannot be enacted again.</DefRow>
            <DefRow term="Removal">
              A new Law is protected through the following sitting, including against replacement
              and The Stele Is Broken. Capacity or slot cuts keep existing pops and buildings.
            </DefRow>
            <DefRow term="Author prize">
              A player whose resolution passes immediately receives that politician's prize. Failed
              votes and repeal motions pay nothing.
            </DefRow>
          </DefList>
        </Entry>

        <Entry id={anchor("assembly", "power")} title="Power, patrons & Voice">
          <Note>
            A politician's <strong>power</strong> is the number of their stelae standing; their{" "}
            <strong>patron</strong> is whoever authored the most of them. A tie leaves them
            unpatroned. Patron is descriptive only and grants no buff.
          </Note>
          <DefList>
            <DefRow term="Voice of the Assembly">
              Held by whoever authored the most standing Laws, with at least{" "}
              <strong>{G.ruleset.victory.minimums.voice}</strong>. A tie awards it to nobody. A
              repeal or a replaced Law takes one off its author, and a Directive never counts.
            </DefRow>
          </DefList>
        </Entry>

        <Entry
          id={anchor("assembly", "politicians")}
          title={`The ${numberWord(POLITICIANS.length)} politicians`}
        >
          <div className="ruleDefList">
            {POLITICIANS.map((politician) => {
              const deck = getResolutionCards(G.definition.content).filter(
                (card) => card.politician === politician.id,
              );

              return (
                <div className="rulePolitician" key={politician.id}>
                  {/* The heading is the name alone; the epithet opens the flavour. */}
                  <h3>{politician.name}</h3>
                  <p className="compendiumFlavor">
                    {politician.epithet}
                    <br />
                    {politician.creed}
                  </p>
                  <Note>
                    {deck.length} {politician.kind === "law" ? "Laws" : "Directives"} · author
                    prize: <strong>{formatResourceCost(rules.prizes[politician.id])}</strong>
                  </Note>
                  <ul className="ruleCardList">
                    {deck.map((card) => (
                      <li key={card.id}>
                        <strong>{card.name}</strong>
                        <span>{card.text}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </Entry>
      </div>
    );
  },
};

const ideas: RuleChapter = {
  id: "ideas",
  title: "National Ideas",
  icon: "assembly/stele",
  // The search index is built once, before any game, so the blurb reads the default ruleset.
  blurb: `One setup choice and ${numberWord(DEFAULT_RULESET.ideas.purchases)} influence ${DEFAULT_RULESET.ideas.purchases === 1 ? "purchase" : "purchases"}.`,
  keywords: ["Idea", "setup", "Civic", "asymmetry"],
  entries: [{ id: anchor("ideas", "roster"), label: "The Ideas" }],
  Body: ({ G }) => (
    <div className="ruleChapterBody">
      <p>
        <Prose>
          After placement, the seats draft one Idea each, in turn, continuing the placement snake.
          Each pick is public at once, and an Idea belongs to one seat only. Buy{" "}
          {G.ruleset.ideas.purchases === 1
            ? "a second Idea"
            : `up to ${G.ruleset.ideas.purchases} more Ideas`}{" "}
          from the untaken ones during your turn through Civic → Ideas for{" "}
          {formatResourceCost({ influence: G.ruleset.ideas.influenceCost })}. Ideas cannot be
          replaced.
        </Prose>
      </p>
      <Entry id={anchor("ideas", "roster")} title="The Ideas">
        <dl>
          {getNationalIdeas(G).map((idea) => (
            <div key={idea.id}>
              <dt>
                <strong>{idea.name}</strong>
              </dt>
              <dd>
                {idea.effects.map((effect, index) => (
                  <EffectLine
                    effect={presentLawEffect(effect, G.ruleset, G.definition.content)}
                    key={index}
                  />
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </Entry>
    </div>
  ),
};

/** A card in the rulebook's deck gallery: painted face + name + copies + effect. */
function RulebookCard({ card }: { card: EventCard }) {
  return (
    <figure className="codexGalleryCard">
      <img alt="" className="codexGalleryArt" loading="lazy" src={eventCardArtUrl(card)} />
      <figcaption>
        <strong>
          {card.name}
          {card.count > 1 ? <em className="ruleDim"> ×{card.count}</em> : null}
        </strong>
        <span className="codexGalleryText">
          <AnnotatedText text={card.text} />
        </span>
      </figcaption>
    </figure>
  );
}

function countCopies(deck: Array<{ count: number }>) {
  return deck.reduce((sum, card) => sum + card.count, 0);
}

/** The rulebook, in learn-order: win-condition first, then the board and its pieces,
 *  then the turn and everything you do in it, then the drama (unrest, years, luck). */
export const RULEBOOK: RuleChapter[] = [
  victory,
  board,
  resources,
  population,
  settlements,
  turn,
  ladder,
  buildings,
  luxuries,
  ideas,
  unrest,
  years,
  trade,
  deck,
  // Last in learn-order: the Assembly reshapes every rule above it, so it only makes
  // sense once you know what it is reshaping.
  assembly,
];
