import { produce } from "immer";
import { describe, expect, it } from "vitest";
import { placeColony } from "../game/actions";
import { enumerateLegalCommands, transition, type GameCommand } from "../game/legalMoves";
import { projectForPlayer } from "../game/projection";
import { BEFORE_TRADE, owned, scenario } from "../game/testing/scenario";
import type { HegemonyState } from "../game/types";
import {
  evaluatePlacement,
  masterPolicy,
  POLICIES,
  projectPolicyHorizon,
  resolvePolicy,
} from "./policies";
import { PROFILE_PATHS, PROFILES, resolveProfile } from "./profile";
import { createSeatRngs, createSimRng } from "./rng";
import { buildNewGame } from "./setup";

describe("the bots' profiles", () => {
  it("holds master's numbers as they were in code", () => {
    // Written out by hand: a number changed in the profile by accident fails here.
    const master = {
      id: "master",
      look: { years: 6 },
      search: { width: 2, depth: 3, minGain: 1e-8 },
      opening: {
        amongBest: 1,
        topTiles: 3,
        frontierTop: 3,
        luxuryReach: 6,
        upgradeSite: 6,
        contested: 1,
      },
      weights: {
        pops: { citizens: 3, freemen: 2, slaves: 1.2 },
        materials: { food: 0.4, wood: 0.6, stone: 0.85, gold: 1 },
        cities: 6,
        colonies: 3,
        level: 6,
        influence: 2,
        luxury: 6,
        politics: 8,
        frontier: 2,
      },
      score: {
        scale: 10,
        materialDivisor: 8,
        title: 120,
        starvedPop: 6,
        foodShort: 434,
        idleSlaveShare: 0.5,
        levelCapMargin: 2,
        luxuryPull: 3,
        fullStore: 99,
      },
      unrest: { bufferRiotShare: 0.2 },
      assembly: {
        repealAt: 12,
        bribeAt: 8,
        tolerance: 12,
        draws: 1,
        contestedRepeal: 0.5,
        proposeAt: 0,
        drawAt: 0,
        frontier: 0,
      },
      trade: {
        margin: 1,
        beams: 2,
        wantsAsked: 2,
        dealRatios: [
          [1, 1],
          [2, 1],
          [1, 2],
        ],
        counterStep: 1,
        offers: 1,
        partnerEnds: 0.75,
      },
      ideas: {
        doleUsesAYear: 2,
        colonyPiece: 10,
        scarcePieceFactor: 3,
        piecesNearLimit: 1,
        upgradeGrant: 12,
        foundingGrant: 6,
        exemptClaimShare: 0.5,
        voteLimitShare: 0.5,
      },
    };
    // A personality is master with its weights, and the frontier counted in the Assembly.
    const personality = (id: string, weights: object) => ({
      ...master,
      id,
      weights: { ...master.weights, ...weights },
      assembly: { ...master.assembly, frontier: 1 },
    });
    expect(PROFILES).toEqual({
      master,
      easy: { ...master, id: "easy", look: { years: 1 } },
      medium: { ...master, id: "medium", look: { years: 2 } },
      slaver: personality("slaver", {
        pops: { citizens: 1.5, freemen: 1.5, slaves: 4.5 },
        materials: { food: 0.4, wood: 1, stone: 1, gold: 0.8 },
        cities: 8,
        colonies: 4,
        level: 4,
        politics: 4,
      }),
      civic: personality("civic", {
        pops: { citizens: 4.5, freemen: 2, slaves: 1.2 },
        materials: { food: 0.4, wood: 0.5, stone: 1.2, gold: 1 },
        level: 8,
        influence: 3,
        politics: 16,
      }),
      trader: personality("trader", {
        pops: { citizens: 1.5, freemen: 4, slaves: 1.2 },
        materials: { food: 0.4, wood: 0.5, stone: 0.7, gold: 1.8 },
        influence: 1.5,
        luxury: 9,
        politics: 4,
      }),
    });
    // What the food-short charge was derived from, at the default horizon.
    expect(master.score.foodShort).toBe(
      master.look.years * master.score.scale * master.score.starvedPop + 60 + 9 + 5,
    );
  });

  it("resolves a plain name to the named bot", () => {
    for (const name of ["random", "master", "slaver", "civic", "trader"] as const)
      expect(resolvePolicy(name)).toBe(POLICIES[name]);
    expect(resolveProfile("civic")).toBe(PROFILES.civic);
  });

  it("replaces the numbers a spec sets and leaves the named profile alone", () => {
    const profile = resolveProfile(
      "slaver:look.years=2:weights.pops.slaves=5:trade.dealRatios.1.0=3",
    );
    expect(profile.look.years).toBe(2);
    expect(profile.weights.pops).toEqual({ ...PROFILES.slaver.weights.pops, slaves: 5 });
    expect(profile.trade.dealRatios[1]).toEqual([3, 1]);
    expect(profile.assembly).toEqual(PROFILES.slaver.assembly);
    expect(PROFILES.slaver.look.years).toBe(6);
    expect(PROFILES.slaver.trade.dealRatios[1]).toEqual([2, 1]);
  });

  it("names a spec the same in any order, and resolves it to one policy", () => {
    const policy = resolvePolicy("master:search.width=2:look.years=2.0");
    expect(policy.name).toBe("master:look.years=2:search.width=2");
    expect(resolvePolicy("master:look.years=2:search.width=2")).toBe(policy);
    expect(resolvePolicy(policy.name)).toBe(policy);
    expect(resolvePolicy("master:look.years=3:search.width=2")).not.toBe(policy);
    expect(resolvePolicy("slaver:look.years=2:search.width=2")).not.toBe(policy);
    // Defaults spelled out are still their own name.
    expect(resolvePolicy("master:look.years=6").name).toBe("master:look.years=6");
  });

  it.each([
    ["an unknown name", "mastre", 'unknown policy "mastre"'],
    ["an unknown name with numbers", "mastre:look.years=2", 'unknown policy "mastre"'],
    ["an unknown path", "master:look.yeers=2", 'unknown path "look.yeers"'],
    ["a path that is no number", "master:weights.pops=2", 'unknown path "weights.pops"'],
    ["the id", "master:id=2", 'unknown path "id"'],
    ["a value that is no number", "master:look.years=two", '"look.years" needs a number'],
    ["a missing value", "master:look.years", '"look.years" needs a number'],
    ["an empty value", "master:look.years=", '"look.years" needs a number'],
    ["a path set twice", "master:look.years=2:look.years=3", '"look.years" is set twice'],
    ["an empty override", "master:", 'unknown path ""'],
  ])("refuses %s and lists the paths", (_what, spec, problem) => {
    const refused = () => resolvePolicy(spec);
    expect(refused).toThrow(problem);
    expect(refused).toThrow(`in policy "${spec}"`);
    expect(refused).toThrow(PROFILE_PATHS.join(", "));
  });

  it("refuses numbers on the random policy", () => {
    expect(() => resolvePolicy("random:look.years=2")).toThrow('"random" has no numbers to set');
  });
});

describe("two profiles in one game", () => {
  /** A fed city on its own turn, with only growth, promotion and the turn's end to weigh. */
  function fedBoard() {
    const G = scenario({ patch: BEFORE_TRADE })
      .withSettlement("0", "-2,0", "city", { citizens: 1, freemen: 2, slaves: 2 })
      .withResources("0", { food: 50, wood: 0, stone: 0, gold: 2, influence: 0 })
      .build();
    G.phase = "gameplay";
    G.players["0"].collectedThisTurn = true;
    G.activeYearCard = null;
    owned(G, "-2,0", "0").buildings.push("temple");
    const keep = (move: GameCommand) =>
      move.type === "endTurn" || move.type === "growPop" || move.type === "promotePop";
    return { G, moves: enumerateLegalCommands(G, "0").filter(keep) };
  }

  it("each bot answers as it does alone when they choose in turn", () => {
    const { G, moves } = fedBoard();
    const view = projectForPlayer(G.definition, G, "0");
    const ask = (spec: string) => resolvePolicy(spec).choose(view, moves, createSimRng(1));
    // No gain reaches this bar, so the bot ends its turn: a number read from the profile
    // in force and not handed down, as the weights are.
    const idle = "master:search.minGain=1000000";
    const short = "trader:look.years=1";
    const alone = { master: ask("master"), idle: ask(idle), short: ask(short) };
    expect(alone.idle).toEqual({ type: "endTurn" });
    expect(alone.master.type).not.toBe("endTurn");

    for (let round = 0; round < 2; round += 1) {
      expect(ask(idle)).toEqual(alone.idle);
      expect(ask("master")).toEqual(alone.master);
      expect(ask(short)).toEqual(alone.short);
      expect(ask("master")).toEqual(alone.master);
    }
  });

  it("leaves master's numbers in force once a bot has chosen", () => {
    const { G, moves } = fedBoard();
    const before = projectPolicyHorizon(G, "0");
    resolvePolicy("master:look.years=1").choose(
      projectForPlayer(G.definition, G, "0"),
      moves,
      createSimRng(1),
    );
    expect(projectPolicyHorizon(G, "0")).toEqual(before);
    // The forecast under one year of income is another forecast.
    expect(projectPolicyHorizon(G, "0", 1)).not.toEqual(before);
  });
});

describe("the opening dial", () => {
  type Step = { G: HegemonyState; commands: GameCommand[] };
  /** Master's opening on the scenario board: the state and the legal moves of each of
   *  its choices, the four capitals, the four founding colonies and the first Idea. */
  function masterOpening(): Step[] {
    let G = buildNewGame({
      seed: 7,
      mode: "standard",
      opening: "manual",
      boardLayout: "scenario",
      seatRngs: createSeatRngs(7),
    });
    const steps: Step[] = [];
    while (steps.length < 9) {
      const commands = enumerateLegalCommands(G, G.currentPlayer);
      steps.push({ G, commands });
      const move = ask(masterPolicy, steps[steps.length - 1], 11).move;
      const next = transition(G.definition, G, G.currentPlayer, move);
      if (!next.ok) throw new Error(next.reasons.join("; "));
      G = next.state;
    }
    return steps;
  }
  /** A policy's choice on a step, and where it leaves a stream seeded with `seed`. */
  function ask(policy: typeof masterPolicy, { G, commands }: Step, seed: number) {
    const rng = createSimRng(seed);
    const view = projectForPlayer(G.definition, G, G.currentPlayer);
    const move = policy.choose(view, commands, rng);
    return { move, tile: "tileId" in move ? move.tileId : null, stream: rng.state() };
  }
  /** The tiles a policy places on over forty streams. */
  function tilesDrawn(spec: string, step: Step): string[] {
    const tiles = new Set<string>();
    for (let seed = 1; seed <= 40; seed += 1)
      tiles.add(ask(resolvePolicy(spec), step, seed).tile ?? "none");
    return [...tiles].sort();
  }
  const steps = masterOpening();

  it("at 1 places as master does and draws from the stream as master does", () => {
    const explicit = resolvePolicy("master:opening.amongBest=1");
    const asked = steps.map((step) => ask(masterPolicy, step, 11));
    expect(steps.map((step) => ask(explicit, step, 11))).toEqual(asked);
    // Master's own opening, as it stood before the dial: a seat draws only to part
    // placements level on score, here two of the colonies, and nothing otherwise.
    expect(steps.map((step) => step.G.phase)).toEqual([
      ...Array(4).fill("setupCapital"),
      ...Array(4).fill("setupColony"),
      "setupIdeas",
    ]);
    expect(asked.slice(0, 8).map(({ tile }) => tile)).toEqual([
      "-3,2",
      "2,0",
      "0,-2",
      "0,3",
      "3,-2",
      "-2,-1",
      "2,-3",
      "3,0",
    ]);
    expect(asked.slice(0, 8).map(({ stream }) => stream !== 11)).toEqual([
      ...Array(4).fill(false),
      true,
      false,
      false,
      true,
    ]);
  });

  it("at 3 draws a founding colony among the three best tiles, each at its best split", () => {
    const colony = steps[5];
    const me = colony.G.currentPlayer;
    const score = (move: GameCommand) =>
      move.type === "placeColony"
        ? evaluatePlacement(
            produce(colony.G, (draft) => {
              placeColony(draft, me, move.tileId, move.pops);
            }),
            me,
          )
        : -Infinity;
    const best = new Map<string, number>();
    for (const move of colony.commands)
      if (move.type === "placeColony")
        best.set(move.tileId, Math.max(score(move), best.get(move.tileId) ?? -Infinity));
    const ranked = [...best.values()].sort((a, b) => b - a);

    // Three tiles, none worse than the third best. Tiles level at the cut may stand in
    // for one another.
    const three = resolvePolicy("master:opening.amongBest=3");
    const drawn = tilesDrawn(three.name, colony);
    expect(drawn).toHaveLength(3);
    for (const tile of drawn) expect(best.get(tile)).toBeGreaterThanOrEqual(ranked[2]);
    expect(Math.max(...drawn.map((tile) => best.get(tile)!))).toBe(ranked[0]);
    for (let seed = 1; seed <= 10; seed += 1) {
      const { move, tile } = ask(three, colony, seed);
      expect(score(move)).toBe(best.get(tile!));
    }
    expect(best.get(ask(masterPolicy, colony, 11).tile!)).toBe(ranked[0]);
  });

  it("widens a capital's choice one tile at a time, master's own tile always in it", () => {
    const capital = steps[0];
    const own = ask(masterPolicy, capital, 11).tile;
    const two = tilesDrawn("master:opening.amongBest=2", capital);
    const three = tilesDrawn("master:opening.amongBest=3", capital);
    const five = tilesDrawn("master:opening.amongBest=5", capital);
    expect([two.length, three.length, five.length]).toEqual([2, 3, 5]);
    expect(two).toContain(own);
    expect(three).toEqual(expect.arrayContaining(two));
    expect(five).toEqual(expect.arrayContaining(three));
  });

  it("leaves the Idea draft alone", () => {
    const idea = steps[8];
    expect(ask(resolvePolicy("master:opening.amongBest=5"), idea, 11)).toEqual(
      ask(masterPolicy, idea, 11),
    );
  });
});
