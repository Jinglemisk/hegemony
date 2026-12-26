// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { createRoot } from "react-dom/client";
import { act } from "react";
import { createGame } from "../../game/turn";
import { enumerateLegalCommands, transition } from "../../game/legalMoves";
import type { BotTurnState } from "../../client/controller";
import { BotTurnBanner, SetupBanner } from "./TurnBanner";

function mount(node: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(node);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("TurnBanner", () => {
  it("renders SetupBanner with icons and adapts after a placement", () => {
    let G = createGame(42, undefined, "scenario", false);
    G.players["0"].name = "John";

    // Before any placement: human prompt mentions Metropolis and City with painted icons.
    const initial = mount(
      <SetupBanner currentPlayerId="0" G={G} humans={["0"]} phase="setupCapital" setupWhy={null} />,
    );
    expect(initial.container.textContent).toContain("Place your Metropolis");
    expect(initial.container.querySelectorAll("img.richIcon").length).toBeGreaterThanOrEqual(2);
    initial.unmount();

    // John places his Metropolis on a forest (wood) tile.
    const woodTile = G.board.tiles.find((t) => t.resource?.type === "wood")!;
    const placeCmd = enumerateLegalCommands(G, "0").find(
      (cmd) => cmd.type === "placeCapital" && cmd.tileId === woodTile.id,
    )!;
    const res = transition(G.definition, G, "0", placeCmd);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    G = res.state;

    // Now seat 1 (bot) is next: banner adapts to announce John's placement with icons + pace button.
    const setSpeed = vi.fn();
    const botTurn: BotTurnState = {
      active: true,
      actor: "1",
      deed: null,
      boosted: false,
      speed: "normal",
      setSpeed,
      hasBots: true,
    };
    const afterBotNext = mount(
      <SetupBanner
        botTurn={botTurn}
        currentPlayerId="1"
        G={G}
        humans={["0"]}
        phase="setupCapital"
        setupWhy={null}
      />,
    );
    const expected = `John placed a Metropolis on the tile ${woodTile.slots} Wood`;
    expect(afterBotNext.container.textContent).toContain(expected);
    // Both Metropolis and Wood received inline painted icons.
    expect(afterBotNext.container.querySelectorAll("img.richIcon").length).toBeGreaterThanOrEqual(
      2,
    );

    // One-click pace toggle cycles Normal -> Fast.
    const paceBtn = afterBotNext.container.querySelector<HTMLButtonElement>('[data-c="bot-pace"]');
    expect(paceBtn).not.toBeNull();
    act(() => {
      paceBtn!.click();
    });
    expect(setSpeed).toHaveBeenCalledWith("fast");
    afterBotNext.unmount();

    // In hotseat (multiple humans), the next human sees John's placement AND their own prompt.
    const afterHumanNext = mount(
      <SetupBanner
        currentPlayerId="1"
        G={G}
        humans={["0", "1", "2", "3"]}
        phase="setupCapital"
        setupWhy={null}
      />,
    );
    expect(afterHumanNext.container.textContent).toContain(expected);
    expect(afterHumanNext.container.textContent).toContain(
      `${G.players["1"].name}: place your Metropolis`,
    );
    afterHumanNext.unmount();
  });

  it("renders BotTurnBanner with live rival deed, icons, and pace toggle", () => {
    const G = createGame(42, undefined, "scenario", true);
    const setSpeed = vi.fn();
    const botTurn: BotTurnState = {
      active: true,
      actor: "1",
      deed: {
        actor: "1",
        actorName: G.players["1"].name,
        kicker: `${G.players["1"].name} · Fate card`,
        sentence: "Granary Rats: -2 food",
        icon: "events/year",
        major: true,
      },
      boosted: false,
      speed: "normal",
      setSpeed,
      hasBots: true,
    };

    const view = mount(<BotTurnBanner botTurn={botTurn} G={G} />);
    expect(view.container.textContent).toContain(`${G.players["1"].name} · Fate card`);
    expect(view.container.textContent).toContain("Granary Rats: -2 Food");
    expect(view.container.querySelectorAll("img.richIcon").length).toBeGreaterThanOrEqual(1);
    const paceBtn = view.container.querySelector<HTMLButtonElement>('[data-c="bot-pace"]');
    expect(paceBtn?.textContent).toBe("1×");
    act(() => {
      paceBtn!.click();
    });
    expect(setSpeed).toHaveBeenCalledWith("fast");
    view.unmount();
  });
});
