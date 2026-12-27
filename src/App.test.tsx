// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { App } from "./App";
import type { OpeningCues } from "./components/frame/map3d/opening";
import type { HegemonyState } from "./game/types";

// The two maps draw with WebGL, which jsdom lacks; here each only says what it was given.
const seen = vi.hoisted(() => ({
  lobby: null as HegemonyState | null,
  game: null as HegemonyState | null,
  cues: null as OpeningCues | null,
}));
vi.mock("./components/lobby/LobbyMap", () => ({
  default: ({ G, cues }: { G: HegemonyState; cues: OpeningCues }) => {
    Object.assign(seen, { lobby: G, cues });
    return null;
  },
}));
vi.mock("./components/frame/map3d/LivingMap", () => ({
  default: ({ G }: { G: HegemonyState }) => {
    seen.game = G;
    return null;
  },
}));

it("opens the game on the lobby's board, and holds the table until the shot lands", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const button = (name: string | RegExp) =>
    [...container.querySelectorAll("button")].find((b) => b.textContent!.match(name))!;
  const wait = (ms: number) => act(() => new Promise((done) => setTimeout(done, ms)));

  await act(async () => root.render(<App />));
  await vi.waitFor(() => expect(seen.lobby).not.toBeNull());
  // The first seat a bot: it would place its metropolis at once if it were let.
  await act(async () => button("At this screen").click());
  await act(async () => button("Bot · Easy").click());
  await act(async () => button("Deal again").click());
  const dealt = seen.lobby!;

  await act(async () => button("Begin the game").click());
  await act(async () => seen.cues!.onCovered());
  await vi.waitFor(() => expect(seen.game).not.toBeNull());
  expect(seen.game!.board).toEqual(dealt.board);
  // The map draws its trees from the seed it is shown: a different one moves them all.
  expect(seen.game!.seed).toBe(dealt.seed);

  await act(async () => seen.cues!.onSighted());
  await wait(400);
  expect(container.querySelector(".game")!.hasAttribute("inert")).toBe(true);
  expect(seen.game!.turn).toBe(dealt.turn);

  await act(async () => seen.cues!.onLanded());
  await wait(400);
  expect(container.querySelector(".lobby")).toBeNull();
  expect(container.querySelector(".game")!.hasAttribute("inert")).toBe(false);
  expect(seen.game!.turn).toBeGreaterThan(dealt.turn);
  act(() => root.unmount());
  container.remove();
});

it("restarts on the same seed and returns to the lobby in-app with the table preserved", async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  window.localStorage.clear();
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const button = (name: string | RegExp) =>
    [...container.querySelectorAll("button")].find((b) => b.textContent!.trim().match(name))!;

  await act(async () => root.render(<App />));
  await vi.waitFor(() => expect(seen.lobby).not.toBeNull());

  // Customize table: 3 seats, Continental board.
  await act(async () => button(/^3$/).click());
  await act(async () => button(/^Continental$/).click());
  const dealtSeed = container.querySelector<HTMLInputElement>(".lb-seed-input")!.value;

  await act(async () => button("Begin the game").click());
  await act(async () => seen.cues!.onCovered());
  await vi.waitFor(() => expect(seen.game).not.toBeNull());
  await act(async () => seen.cues!.onSighted());
  await act(async () => seen.cues!.onLanded());

  expect(seen.game!.boardLayout).toBe("continental");
  expect(Object.keys(seen.game!.players)).toHaveLength(3);

  // Restart Match from Menu confirms with the real seed and restarts cleanly in-app.
  await act(async () => container.querySelector<HTMLButtonElement>('[data-c="menu-btn"]')!.click());
  await act(async () => button(/^Restart Match$/).click());
  expect(container.querySelector('[role="alertdialog"]')?.textContent).toContain(
    `seed ${dealtSeed}`,
  );
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[role="alertdialog"] .ch-lacquer')!.click(),
  );
  expect(container.querySelector(".lobby")).toBeNull();
  expect(seen.game!.boardLayout).toBe("continental");

  // Return to Lobby from Menu confirms and restores the custom 3-seat Continental table & seed.
  await act(async () => container.querySelector<HTMLButtonElement>('[data-c="menu-btn"]')!.click());
  await act(async () => button(/^Return to Lobby$/).click());
  await act(async () =>
    container.querySelector<HTMLButtonElement>('[role="alertdialog"] .ch-lacquer')!.click(),
  );
  await vi.waitFor(() => expect(container.querySelector(".lobby")).not.toBeNull());
  expect(container.querySelector(".game")).toBeNull();
  expect(button(/^Continental$/).getAttribute("aria-pressed")).toBe("true");
  expect(button(/^3$/).getAttribute("aria-pressed")).toBe("true");
  expect(container.querySelector<HTMLInputElement>(".lb-seed-input")!.value).toBe(dealtSeed);

  act(() => root.unmount());
  container.remove();
});
