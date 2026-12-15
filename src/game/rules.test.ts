import { describe, expect, it } from "vitest";

import {
  colonyReachFrom,
  buildBuilding,
  canPlaceColonyOnTile,
  createInitialState,
  getFoundColonyStatus,
  revealYearCard,
  foundColony,
  growPop,
  happinessLevel,
  placeCapital,
  placeCity,
  placeColony,
  resolveArrivingPops,
  settlementNetYield,
  startNewYear,
  upgradeColonyToCity,
} from "./rules";
import { allocateEntityId } from "./entity";
import { DEFAULT_RULESET, deriveRuleset } from "./ruleset";
import type {
  HegemonyState,
  HexTile,
  PlayerId,
  Pops,
  Settlement,
  SettlementKind,
  TileResource,
} from "./types";

// Fixed seed so any deck draws triggered during a test are reproducible.
const SEED = 0xc0ffee;

function fresh(): HegemonyState {
  return createInitialState(SEED);
}

/** The standard metropolis+colony setup (explicit for readability). */
function freshColonySetup(): HegemonyState {
  return createInitialState(SEED, deriveRuleset(DEFAULT_RULESET, { setup: ["capital", "colony"] }));
}

/** Drop a settlement straight onto the board (no placement legality) — for tests
 *  whose subject is downstream of placement (yields, upgrades, buildings). */
function poke(
  state: HegemonyState,
  owner: PlayerId,
  tileId: string,
  kind: SettlementKind,
  pops: Pops,
) {
  tile(state, tileId).settlements.push({
    id: allocateEntityId(state, "settlement"),
    tileId,
    owner,
    kind,
    buildings: [],
    pops: { ...pops },
  });
  state.players[owner].settlements.push(tileId);
}

function tile(state: HegemonyState, id: string): HexTile {
  const found = state.board.tiles.find((candidate) => candidate.id === id);
  if (!found) throw new Error(`no tile ${id}`);
  return found;
}

function owned(state: HegemonyState, tileId: string, owner: PlayerId): Settlement {
  const settlement = tile(state, tileId).settlements.find((candidate) => candidate.owner === owner);
  if (!settlement) throw new Error(`no ${owner} settlement on ${tileId}`);
  return settlement;
}

// A material-resource tile (wood/stone) so slave output never collides with the
// gold/food/influence/happiness columns the pop formulas write to.
function materialTile(state: HegemonyState): HexTile & { resource: TileResource } {
  const found = state.board.tiles.find(
    (candidate) => candidate.resource?.type === "wood" || candidate.resource?.type === "stone",
  );
  if (!found?.resource) throw new Error("no material tile on the board");
  return found as HexTile & { resource: TileResource };
}

function wealthy(state: HegemonyState, playerID: PlayerId) {
  state.players[playerID].resources = {
    wood: 200,
    stone: 200,
    gold: 200,
    food: 200,
    influence: 0,
  };
}

describe("setup placement", () => {
  it("places a capital as a city and indexes it on the player", () => {
    const state = fresh();
    const result = placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });

    expect(result.ok).toBe(true);
    const settlement = owned(state, "0,0", "0");
    expect(settlement.kind).toBe("city");
    expect(settlement.pops).toEqual({ citizens: 1, freemen: 2, slaves: 1 });
    expect(state.players["0"].settlements).toEqual(["0,0"]);
  });

  it("rejects a capital with the wrong starting pop count", () => {
    const state = fresh();
    expect(placeCapital(state, "0", "0,0", { citizens: 1, freemen: 0, slaves: 0 }).ok).toBe(false);
  });

  it("keeps exactly one citizen at setup, in the capital", () => {
    const state = freshColonySetup();
    // No citizen, or two, is not a capital.
    expect(placeCapital(state, "0", "0,0", { citizens: 0, freemen: 2, slaves: 2 }).ok).toBe(false);
    expect(placeCapital(state, "0", "0,0", { citizens: 2, freemen: 1, slaves: 1 }).ok).toBe(false);
    expect(placeCapital(state, "0", "0,0", { citizens: 1, freemen: 0, slaves: 3 }).ok).toBe(true);
    // The founding colony holds none.
    expect(placeColony(state, "0", "3,0", { citizens: 1, freemen: 1, slaves: 0 }).ok).toBe(false);
    expect(placeColony(state, "0", "3,0", { citizens: 0, freemen: 1, slaves: 1 }).ok).toBe(true);
  });

  it("rejects a capital on an occupied tile", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    expect(placeCapital(state, "1", "0,0", { citizens: 1, freemen: 2, slaves: 1 }).ok).toBe(false);
  });

  it("rejects a capital adjacent to an existing city", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    // "1,0" is one hex from "0,0".
    expect(placeCapital(state, "1", "1,0", { citizens: 1, freemen: 2, slaves: 1 }).ok).toBe(false);
  });

  it("founding colony: coastal voyage or beside the metropolis, never on a city tile", () => {
    const state = freshColonySetup();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    placeCapital(state, "1", "-3,0", { citizens: 1, freemen: 2, slaves: 1 });

    // "1,1" is interior and non-adjacent — neither coast nor contiguity allows it.
    expect(placeColony(state, "0", "1,1", { citizens: 0, freemen: 0, slaves: 2 }).ok).toBe(false);
    // "3,0" is far away but COASTAL — the founding voyage (roadmap-appendix Q12).
    expect(placeColony(state, "0", "3,0", { citizens: 0, freemen: 0, slaves: 2 }).ok).toBe(true);
    expect(owned(state, "3,0", "0").kind).toBe("colony");

    // "0,0" already holds a city, so a colony there is illegal.
    expect(placeColony(state, "1", "0,0", { citizens: 0, freemen: 0, slaves: 2 }).ok).toBe(false);
  });

  it("places the second city anywhere legal — never adjacent to a city (two-city mode)", () => {
    const state = createInitialState(
      SEED,
      deriveRuleset(DEFAULT_RULESET, { setup: ["capital", "city"] }),
    );
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });

    // Adjacent to the capital is illegal for a city…
    expect(placeCity(state, "0", "1,0", { citizens: 0, freemen: 2, slaves: 1 }).ok).toBe(false);
    // …but a far tile is fine (no contiguity for the starting cities).
    expect(placeCity(state, "0", "3,0", { citizens: 0, freemen: 2, slaves: 1 }).ok).toBe(true);
    expect(owned(state, "3,0", "0").kind).toBe("city");
  });
});

describe("island hopping (placement.seaReach)", () => {
  const withReach = (seaReach: number | null) =>
    createInitialState(SEED, deriveRuleset(DEFAULT_RULESET, { placement: { seaReach } }));
  const capital = { citizens: 1, freemen: 2, slaves: 1 };
  const colony = { citizens: 0, freemen: 0, slaves: 2 };
  const tooWide = expect.stringMatching(/^The sea is too wide/);

  it("holds the founding voyage to N hexes from a coastal metropolis", () => {
    const state = withReach(2);
    placeCapital(state, "0", "3,0", capital);

    // Along the rim, "3,-2" is two hexes from the metropolis and "3,-3" three.
    expect(canPlaceColonyOnTile(state, "0", tile(state, "3,-2"), "setup").can).toBe(true);
    expect(canPlaceColonyOnTile(state, "0", tile(state, "3,-3"), "setup").reasons).toEqual([
      tooWide,
    ]);
    // Beside the metropolis is never limited.
    expect(canPlaceColonyOnTile(state, "0", tile(state, "2,0"), "setup").can).toBe(true);

    // An inland metropolis has no coast to sail from, so its colony borders it.
    const inland = withReach(4);
    placeCapital(inland, "0", "0,0", capital);
    expect(placeColony(inland, "0", "3,0", colony).ok).toBe(false);
    expect(placeColony(inland, "0", "1,0", colony).ok).toBe(true);
  });

  it("holds founding in play to N hexes from one of the seat's coastal settlements", () => {
    const state = withReach(2);
    poke(state, "0", "0,0", "capital", capital);
    poke(state, "0", "3,0", "colony", colony);
    state.phase = "gameplay";

    // Measured from the coastal colony; the inland capital sails nowhere.
    expect(canPlaceColonyOnTile(state, "0", tile(state, "3,-2")).can).toBe(true);
    expect(getFoundColonyStatus(state, "0", "3,-3").reasons).toContainEqual(tooWide);
    expect(canPlaceColonyOnTile(state, "0", tile(state, "-3,0")).reasons).toEqual([tooWide]);
    expect(canPlaceColonyOnTile(state, "0", tile(state, "-1,0")).can).toBe(true);
  });

  it("lets any shore reach any shore when no reach is set", () => {
    expect(DEFAULT_RULESET.placement.seaReach).toBeNull();
    const setup = withReach(null);
    placeCapital(setup, "0", "3,0", capital);
    expect(canPlaceColonyOnTile(setup, "0", tile(setup, "-3,0"), "setup").can).toBe(true);

    const play = withReach(null);
    poke(play, "0", "3,0", "capital", capital);
    play.phase = "gameplay";
    expect(canPlaceColonyOnTile(play, "0", tile(play, "-3,0")).can).toBe(true);
    expect(canPlaceColonyOnTile(play, "0", tile(play, "0,-3")).can).toBe(true);
  });

  it("shows a spot's colony reach on its own, before anything is placed", () => {
    const state = withReach(2);
    // The coast sails two hexes along the shore; inland reaches only its neighbours,
    // the oracle at 0,1 excepted.
    const coast = colonyReachFrom(state, "0", "3,0", "setup");
    expect(coast).toContain("3,-2");
    expect(coast).not.toContain("3,-3");
    expect(coast).not.toContain("3,0");
    expect(colonyReachFrom(state, "0", "0,0", "setup").sort()).toEqual(
      ["1,0", "1,-1", "0,-1", "-1,0", "-1,1"].sort(),
    );
  });
});

describe("per-settlement income (settlementNetYield)", () => {
  it("sums citizen yields: +1 influence, -1 food each", () => {
    const state = fresh();
    const mat = materialTile(state);
    placeCapital(state, "0", mat.id, { citizens: 1, freemen: 2, slaves: 1 });
    const settlement = owned(state, mat.id, "0");
    settlement.pops = { citizens: 3, freemen: 0, slaves: 0 };

    const income = settlementNetYield(mat, settlement, state);
    expect(income.influence).toBe(3);
    expect(income.gold).toBe(0);
    // Three mouths, and the settlement grows no food of its own.
    expect(income.food).toBe(-3);
    // The land makes nothing by itself: no slave, no resource.
    expect(income[mat.resource.type]).toBe(0);
  });

  it("sums freeman yields: +1 gold, -1 food each", () => {
    const state = fresh();
    const mat = materialTile(state);
    placeCapital(state, "0", mat.id, { citizens: 1, freemen: 2, slaves: 1 });
    const settlement = owned(state, mat.id, "0");
    settlement.pops = { citizens: 0, freemen: 4, slaves: 0 };

    const income = settlementNetYield(mat, settlement, state);
    expect(income.gold).toBe(4);
    expect(income.food).toBe(-4);
  });

  it("sums slave yields: +1 tile resource each, and no food eaten", () => {
    const state = fresh();
    const mat = materialTile(state);
    placeCapital(state, "0", mat.id, { citizens: 1, freemen: 2, slaves: 1 });
    const settlement = owned(state, mat.id, "0");
    settlement.pops = { citizens: 0, freemen: 0, slaves: 2 };

    const income = settlementNetYield(mat, settlement, state);
    expect(income[mat.resource.type]).toBe(2);
    // No mouth to feed.
    expect(income.food).toBe(0);
  });

  it("a Marketplace raises every freeman here from 1 gold to 2", () => {
    const state = fresh();
    const mat = materialTile(state);
    placeCapital(state, "0", mat.id, { citizens: 1, freemen: 2, slaves: 1 });
    const settlement = owned(state, mat.id, "0");
    settlement.pops = { citizens: 0, freemen: 5, slaves: 0 };
    settlement.buildings = ["marketplace"];

    expect(settlementNetYield(mat, settlement, state).gold).toBe(10);
  });

  it("a Temple adds 1 to the level, is no income, and leaves the citizens' influence alone", () => {
    const state = fresh();
    const mat = materialTile(state);
    placeCapital(state, "0", mat.id, { citizens: 1, freemen: 2, slaves: 1 });
    const settlement = owned(state, mat.id, "0");
    settlement.pops = { citizens: 3, freemen: 0, slaves: 0 };
    settlement.buildings = ["temple"];

    const income = settlementNetYield(mat, settlement, state);
    expect(income.influence).toBe(3);
    expect(income).not.toHaveProperty("happiness");
    expect(happinessLevel(state, "0")).toBe(1);
  });
});

describe("city upgrade", () => {
  it("upgrades a colony to a city, pays the cost, and displaces a shared enemy colony", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    placeCapital(state, "1", "-3,0", { citizens: 1, freemen: 2, slaves: 1 });
    const slave = { citizens: 0, freemen: 0, slaves: 1 };
    poke(state, "0", "3,0", "colony", slave);
    poke(state, "1", "3,0", "colony", slave);
    wealthy(state, "0");
    state.phase = "gameplay";
    const before = { ...state.players["0"].resources };

    const result = upgradeColonyToCity(state, "0", "3,0");
    expect(result.ok).toBe(true);

    const upgraded = tile(state, "3,0");
    expect(upgraded.settlements).toHaveLength(1);
    expect(upgraded.settlements[0].owner).toBe("0");
    expect(upgraded.settlements[0].kind).toBe("city");
    expect(state.players["0"].resources.wood).toBe(before.wood - 3);
    expect(state.players["0"].resources.stone).toBe(before.stone - 3);
    expect(state.players["0"].resources.food).toBe(before.food);
    expect(state.players["1"].settlements).not.toContain("3,0");
  });

  it("rejects an upgrade on a tile without the player's colony", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    wealthy(state, "0");
    // "0,0" holds a city, not a colony.
    expect(upgradeColonyToCity(state, "0", "0,0").ok).toBe(false);
  });

  it("preserves the colony's exact pop composition (no reclassification)", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    // A mostly-slave colony: the old modal path could launder these into citizens
    // during the upgrade, dodging the promotion cost and the ladder limit.
    const composition = { citizens: 0, freemen: 1, slaves: 2 };
    poke(state, "0", "3,0", "colony", composition);
    wealthy(state, "0");
    state.phase = "gameplay";

    const result = upgradeColonyToCity(state, "0", "3,0");
    expect(result.ok).toBe(true);

    const upgraded = owned(state, "3,0", "0");
    expect(upgraded.kind).toBe("city");
    expect(upgraded.pops).toEqual(composition);
  });
});

describe("buildings", () => {
  it("builds a Marketplace on a city, paying its cost and consuming a slot", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    state.phase = "gameplay";
    const before = { ...state.players["0"].resources };

    const result = buildBuilding(state, "0", "0,0", "marketplace");
    expect(result.ok).toBe(true);
    expect(owned(state, "0,0", "0").buildings).toContain("marketplace");
    expect(state.players["0"].resources.wood).toBe(before.wood - 3);
    expect(state.players["0"].resources.gold).toBe(before.gold - 2);
  });

  it("cannot build on a colony (no building slots)", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    poke(state, "0", "3,0", "colony", { citizens: 0, freemen: 0, slaves: 1 });
    expect(buildBuilding(state, "0", "3,0", "marketplace").ok).toBe(false);
  });
});

describe("the Forum", () => {
  it("raises every citizen here from 1 influence to 2", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    wealthy(state, "0");
    state.phase = "gameplay";

    expect(buildBuilding(state, "0", "0,0", "forum").ok).toBe(true);

    const yieldWithForum = settlementNetYield(tile(state, "0,0"), owned(state, "0,0", "0"), state);
    expect(yieldWithForum.influence).toBe(2);
  });
});

describe("grow pop", () => {
  it("grows a slave for food, up to the cap per settlement per turn", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    state.phase = "gameplay";
    const beforeFood = state.players["0"].resources.food;

    const result = growPop(state, "0", "0,0", "slaves");
    expect(result.ok).toBe(true);
    expect(owned(state, "0,0", "0").pops.slaves).toBe(2);
    expect(state.players["0"].resources.food).toBe(beforeFood - 2);

    // Two more grow on the same settlement this turn; a fourth is rejected.
    expect(growPop(state, "0", "0,0", "slaves").ok).toBe(true);
    expect(growPop(state, "0", "0,0", "slaves").ok).toBe(true);
    expect(growPop(state, "0", "0,0", "slaves").ok).toBe(false);
  });

  it("rejects growth at population capacity", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    owned(state, "0,0", "0").pops = { citizens: 10, freemen: 0, slaves: 0 };
    expect(growPop(state, "0", "0,0", "citizens").ok).toBe(false);
  });
});

describe("year rollover", () => {
  it("advances the year and resets per-turn flags", () => {
    const state = fresh();
    state.players["0"].collectedThisTurn = true;
    state.players["0"].grownSettlementsThisTurn = ["0,0"];
    const yearBefore = state.year;

    startNewYear(state);

    expect(state.year).toBe(yearBefore + 1);
    expect(state.players["0"].collectedThisTurn).toBe(false);
    expect(state.players["0"].grownSettlementsThisTurn).toEqual([]);
  });

  it("reveals the top card of the year deck and discards the last one", () => {
    const state = fresh();
    revealYearCard(state);
    const first = state.activeYearCard;
    const next = state.yearDrawPile[0];

    startNewYear(state);

    expect(state.activeYearCard).toBe(next);
    expect(state.yearDiscardPile).toEqual([first]);
  });
});

describe("found colony & population transfers", () => {
  it("founds a colony, sends a pop in transit, and deposits it on arrival", () => {
    const state = fresh();
    placeCapital(state, "0", "0,0", { citizens: 1, freemen: 2, slaves: 1 });
    wealthy(state, "0");
    state.phase = "gameplay";

    // Non-contiguous founding is rejected outright (roadmap-appendix D3).
    expect(foundColony(state, "0", "3,0", "0,0", "slaves").ok).toBe(false);

    const result = foundColony(state, "0", "1,0", "0,0", "slaves");
    expect(result.ok).toBe(true);

    // Colony exists but its seed pop is still in transit from the capital.
    expect(owned(state, "1,0", "0").kind).toBe("colony");
    expect(owned(state, "0,0", "0").pops.slaves).toBe(0);
    expect(state.transfers).toHaveLength(1);
    // transfer-10: the seven luxury assets (luxury-1…7) now open the match-local id
    // sequence, then the two settlements, then this transfer.
    expect(state.transfers[0]).toMatchObject({
      id: "transfer-10",
      fromSettlementId: owned(state, "0,0", "0").id,
      toSettlementId: owned(state, "1,0", "0").id,
    });

    resolveArrivingPops(state, "0");
    expect(owned(state, "1,0", "0").pops.slaves).toBe(1);
    expect(state.transfers).toHaveLength(0);
  });
});

describe("deterministic rng", () => {
  it("produces identical initial deck order for the same seed", () => {
    const a = createInitialState(42);
    const b = createInitialState(42);
    expect(a.yearDrawPile.map((card) => card.id)).toEqual(b.yearDrawPile.map((card) => card.id));
    expect(a.playerDrawPile.map((card) => card.id)).toEqual(
      b.playerDrawPile.map((card) => card.id),
    );
  });

  it("produces different deck order for different seeds", () => {
    const a = createInitialState(1);
    const b = createInitialState(2);
    expect(a.yearDrawPile.map((card) => card.id)).not.toEqual(
      b.yearDrawPile.map((card) => card.id),
    );
  });
});
