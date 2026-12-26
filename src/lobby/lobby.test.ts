import { describe, expect, it } from "vitest";
import { getAuthoredGameContent } from "../game/content";
import { createGameDefinition } from "../game/definition";
import { DEFAULT_RULESET, GAME_MODES, boardRulesetPatch, deriveRuleset } from "../game/ruleset";
import { dealOpening } from "../game/state";
import {
  HOST,
  blazons,
  defaultLobby,
  isDefaultRules,
  lobbyFromRecipe,
  matchRecipe,
  nextRematchSeed,
  rulesetPatch,
  reduceLobby,
  startBlocker,
  type LobbyCommand,
  type LobbyState,
} from "./lobby";

function run(state: LobbyState, actor: string, ...commands: LobbyCommand[]): LobbyState {
  return commands.reduce((s, command) => {
    const result = reduceLobby(s, actor, command);
    if (!result.ok) throw new Error(result.reason);
    return result.state;
  }, state);
}

const reason = (state: LobbyState, actor: string, command: LobbyCommand) => {
  const result = reduceLobby(state, actor, command);
  return result.ok ? null : result.reason;
};

describe("lobby", () => {
  it("starts as you against three bots, ready to begin", () => {
    const lobby = defaultLobby(7);
    expect(lobby.seats.map((s) => s.control)).toEqual(["here", "bot", "bot", "bot"]);
    expect(startBlocker(lobby)).toBeNull();
    expect(blazons(lobby)).toEqual(["Δ", "Ν", "Θ", "Κ"]);
  });

  it("swaps a coin or glaze with the seat that held it", () => {
    const lobby = run(defaultLobby(1), HOST, { type: "glaze", seat: 0, glaze: "kinnabari" });
    expect(lobby.seats[0].glaze).toBe("kinnabari");
    expect(lobby.seats[3].glaze).toBe("kyanos");
  });

  it("lets an online guest join an open seat, dress it and ready up, and nothing else", () => {
    let lobby = run(defaultLobby(1), HOST, { type: "control", seat: 2, control: "open" });
    expect(startBlocker(lobby)).toBe("A seat is open.");
    lobby = run(lobby, "ana", { type: "join", seat: 2, name: "Ana" });
    expect(startBlocker(lobby)).toBe("Waiting for Ana to be ready.");

    expect(reason(lobby, "ana", { type: "name", seat: 0, name: "x" })).toMatch(/not yours/);
    expect(reason(lobby, "ana", { type: "settings", settings: { years: 6 } })).toMatch(/host/);
    expect(reason(lobby, HOST, { type: "name", seat: 2, name: "x" })).toMatch(/not yours/);

    lobby = run(
      lobby,
      "ana",
      { type: "coin", seat: 2, coin: "owl" },
      { type: "ready", ready: true },
    );
    expect(lobby.seats[0].coin).toBe("turtle");
    expect(startBlocker(lobby)).toBeNull();
    // The host cannot take a guest's pick back.
    expect(reason(lobby, HOST, { type: "coin", seat: 0, coin: "owl" })).toBe("Ana holds it.");
  });

  it("asks guests to agree again when a rule changes", () => {
    let lobby = run(defaultLobby(1), HOST, { type: "control", seat: 1, control: "open" });
    lobby = run(
      lobby,
      "ana",
      { type: "join", seat: 1, name: "Ana" },
      { type: "ready", ready: true },
    );
    lobby = run(lobby, HOST, { type: "settings", settings: { board: "continental" } });
    expect(lobby.seats[1].ready).toBe(false);
  });

  it("frees a guest's seat on leave or by the host", () => {
    let lobby = run(defaultLobby(1), HOST, { type: "control", seat: 1, control: "open" });
    lobby = run(lobby, "ana", { type: "join", seat: 1, name: "Ana" });
    expect(reason(lobby, HOST, { type: "control", seat: 1, control: "bot" })).toMatch(/Free/);
    lobby = run(lobby, HOST, { type: "free", seat: 1 });
    expect(lobby.seats[1]).toMatchObject({ control: "open", member: undefined });
  });

  it("keeps blazons distinct and refuses twin names", () => {
    const lobby = run(
      defaultLobby(1),
      HOST,
      { type: "name", seat: 0, name: "Kallias" },
      { type: "name", seat: 3, name: "Kleon" },
    );
    expect(blazons(lobby)).toEqual(["Κ", "Ν", "Θ", "Λ"]);
    const twins = run(lobby, HOST, { type: "name", seat: 1, name: "kallias" });
    expect(startBlocker(twins)).toBe("Two seats are called kallias.");
  });

  it("reorders seats, which reorders the turn", () => {
    const lobby = run(defaultLobby(1), HOST, { type: "order", order: [3, 0, 1, 2] });
    const recipe = matchRecipe(lobby);
    expect(recipe.table["0"]).toMatchObject({ name: "Kyros", bot: "medium", coin: "lion" });
    expect(recipe.table["1"]).toMatchObject({ name: "Damon", bot: null });
    expect(reason(lobby, HOST, { type: "order", order: [0, 0, 1, 2] })).toMatch(/order/);
  });

  it("round-trips a match recipe back to the lobby with custom seats and rules intact", () => {
    const custom = run(
      defaultLobby(777),
      HOST,
      {
        type: "settings",
        settings: {
          board: "continental",
          seats: 3,
          mode: "fastStart",
          years: 12,
          turnTimer: 2,
          cardsToWin: 4,
        },
      },
      { type: "name", seat: 0, name: "Athena" },
      { type: "coin", seat: 0, coin: "dolphin" },
      { type: "glaze", seat: 0, glaze: "porphyra" },
      { type: "bot", seat: 1, level: "master" },
      { type: "control", seat: 2, control: "here" },
    );
    const recipe = matchRecipe(custom);
    const restored = lobbyFromRecipe(recipe);
    expect(restored.seats).toHaveLength(3);
    expect(restored.seats[0]).toMatchObject({
      control: "here",
      name: "Athena",
      coin: "dolphin",
      glaze: "porphyra",
    });
    expect(restored.seats[1]).toMatchObject({ control: "bot", bot: "master" });
    expect(restored.seats[2]).toMatchObject({ control: "here", name: "" });
    expect(restored.settings).toEqual(custom.settings);
    expect(matchRecipe(restored)).toEqual(recipe);
  });

  it("deals a distinct seed for a rematch even when the RNG collides", () => {
    expect(nextRematchSeed(42, () => 99)).toBe(99);
    expect(nextRematchSeed(42, () => 42)).toBe(43);
  });
});

describe("lobby rules", () => {
  const definitionFor = (settings: LobbyState["settings"]) =>
    createGameDefinition({
      ruleset: deriveRuleset(GAME_MODES[settings.mode].ruleset, rulesetPatch(settings)),
      content: getAuthoredGameContent(),
    });

  it("keeps the default rules on the built-in definition, so its games match every other client's", () => {
    const { settings } = defaultLobby(5);
    expect(isDefaultRules(settings)).toBe(true);
    const builtIn = createGameDefinition({
      ruleset: deriveRuleset(DEFAULT_RULESET, boardRulesetPatch("archipelago")!),
      content: getAuthoredGameContent(),
    });
    expect(definitionFor(settings).identity.id).toBe(builtIn.identity.id);
  });

  it("deals the islands the table set, and the game is pinned to them", () => {
    const defaults = defaultLobby(5);
    const fewer = run(defaults, HOST, {
      type: "settings",
      settings: { islands: "few", spread: "close" },
    });
    expect(isDefaultRules(fewer.settings)).toBe(false);
    const deal = (s: LobbyState["settings"]) =>
      dealOpening(definitionFor(s), s.seed, s.board).tiles.map((t) => t.id);
    expect(deal(fewer.settings)).not.toEqual(deal(defaults.settings));
    const { ruleset } = definitionFor(fewer.settings);
    expect(ruleset.archipelago?.islands).toEqual({ min: 4, max: 6 });
    expect(ruleset.placement.seaReach).toBe(4);
  });

  it("lays every island preset's own board, not the standby one", () => {
    for (const islands of ["few", "mixed", "many"] as const)
      for (const spread of ["close", "moderate", "wide"] as const) {
        const settings = { ...defaultLobby(0).settings, islands, spread };
        const standby = Array.from({ length: 20 }, (_, seed) => seed * 7919).filter(
          (seed) => dealOpening(definitionFor(settings), seed, "archipelago").fallback,
        );
        expect(standby.length, `${islands} islands, ${spread} spread`).toBeLessThanOrEqual(1);
      }
  });

  it("puts base income and an Open length into the rules, and the timer nowhere in them", () => {
    const lobby = run(defaultLobby(5), HOST, {
      type: "settings",
      settings: {
        years: null,
        turnTimer: 2,
        baseIncome: { ...defaultLobby(5).settings.baseIncome, food: 1, wood: 2 },
      },
    });
    const { ruleset } = definitionFor(lobby.settings);
    expect(ruleset.victory.years).toBeNull();
    expect(ruleset.economy.baseIncome).toMatchObject({ food: 1, wood: 2, gold: 0 });
    const timed = run(defaultLobby(5), HOST, { type: "settings", settings: { turnTimer: 5 } });
    expect(definitionFor(timed.settings).identity.id).toBe(
      definitionFor(defaultLobby(5).settings).identity.id,
    );
  });

  it("seats two to five: the table, its goods and the rules follow the count", () => {
    const five = run(defaultLobby(5), HOST, { type: "settings", settings: { seats: 5 } });
    expect(five.seats).toHaveLength(5);
    expect(five.seats[4]).toMatchObject({ control: "bot", coin: "wolf", glaze: "prasinos" });
    expect(blazons(five)[4]).toBe("Λ");
    expect(Object.keys(matchRecipe(five).table)).toEqual(["0", "1", "2", "3", "4"]);
    expect(definitionFor(five.settings).ruleset).toMatchObject({
      seats: 5,
      economy: { luxury: { coastalGoods: 7 } },
    });

    const three = run(five, HOST, { type: "settings", settings: { seats: 3 } });
    expect(three.seats.map((seat) => seat.coin)).toEqual(["owl", "horse", "turtle"]);
    expect(three.settings.goods).toBe(5);
    expect(isDefaultRules(three.settings)).toBe(true);
    expect(definitionFor(three.settings).ruleset).toMatchObject({
      seats: 3,
      economy: { luxury: { coastalGoods: 5 } },
    });

    // A goods count the table chose stays when the seats change.
    const chosen = run(three, HOST, { type: "settings", settings: { goods: 6 } });
    expect(run(chosen, HOST, { type: "settings", settings: { seats: 2 } }).settings.goods).toBe(6);

    expect(reason(three, HOST, { type: "settings", settings: { seats: 6 } })).toMatch(/setting/);
    expect(reason(three, "ana", { type: "settings", settings: { seats: 4 } })).toMatch(/host/);
  });

  it("will not drop an online member's seat with the count", () => {
    let lobby = run(defaultLobby(1), HOST, { type: "control", seat: 3, control: "open" });
    lobby = run(lobby, "ana", { type: "join", seat: 3, name: "Ana" });
    expect(reason(lobby, HOST, { type: "settings", settings: { seats: 3 } })).toMatch(/Free Ana/);
  });

  it("refuses values the game does not offer", () => {
    const lobby = defaultLobby(5);
    expect(reason(lobby, HOST, { type: "settings", settings: { cardsToWin: 9 } })).toMatch(
      /setting/,
    );
    expect(reason(lobby, HOST, { type: "settings", settings: { spread: "far" as never } })).toMatch(
      /setting/,
    );
  });
});
