// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "./App";

/** Whole player journeys through the real app, engine and bots, opened on the DEV scenes.
 *  Only the map is left out: it draws with WebGL, which jsdom lacks. */
vi.mock("./components/frame/map3d/LivingMap", () => ({ default: () => null }));

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  // The hold and the bots' pace run on simulated time, so no test waits for them.
  vi.useFakeTimers();
  window.localStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockReturnValue();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  container = document.body.appendChild(document.createElement("div"));
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

async function open(url: string) {
  window.history.replaceState(null, "", url);
  await act(async () => root.render(<App />));
  await vi.waitFor(() => expect(find("button", /^End turn/)).toBeDefined());
}

const nameOf = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
const find = (selector: string, name: string | RegExp, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>(selector)].find((el) =>
    typeof name === "string" ? nameOf(el) === name : name.test(nameOf(el)),
  );

/** Press a button by its accessible name; a missing one fails with the names there are. */
async function press(name: string | RegExp, within: ParentNode = document) {
  const button = find("button, [role='option']", name, within);
  if (!button)
    throw new Error(
      `no button ${name}; there are: ${[...within.querySelectorAll("button")].map(nameOf).join(" | ")}`,
    );
  await act(async () => button.click());
}

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** End turn is a press and HOLD. */
async function holdEndTurn() {
  const button = find("button", /^End turn/)!;
  const key = (type: string) =>
    button.dispatchEvent(new KeyboardEvent(type, { key: "Enter", bubbles: true }));
  act(() => {
    button.focus();
    key("keydown");
  });
  await pass(900);
  act(() => void key("keyup"));
}

const page = () => document.body.textContent ?? "";

async function offerWoodForStone() {
  await press("Trade", find("nav", "Drawers"));
  await press("Offer a trade");
  await press("Add to I give");
  await press("wood, you hold 8");
  await press("One more wood");
  await press("Add to I want");
  await press("stone");
  await press("Offer to the table");
}

it("trades: an offer is countered, then the first accept settles it", async () => {
  await open("/?dev=trade&seed=42");
  await offerWoodForStone();
  await press(/offers the table, 0 of 3 answered/);
  await press(/ counters$/);
  await press("One more wood");
  expect(page()).toContain("was 2");
  await press("Send counter");
  expect(find("button", "Take counter")).toBeDefined();
  await press(/ accepts$/);

  expect(find("button", /offers the table/)).toBeUndefined();
  expect(page()).toMatch(/gave 2 wood; .* gave 1 stone\./i);
});

it("asks who leaves when a turn ends short of food, with a way back", async () => {
  await open("/?dev=hunger-short&seed=42");
  const hunger = () => find("button", "Let them go");
  await holdEndTurn();
  expect(hunger()).toBeDefined();
  await press("Go back");
  expect(hunger()).toBeUndefined();
  expect(find("button", /^End turn/)).toBeDefined();

  await holdEndTurn();
  await press("Let them go");
  expect(hunger()).toBeUndefined();
  expect(page()).toMatch(/’s turn/);
});

it("buys a development card, then plays one from the hand", async () => {
  await open("/?dev=cards&seed=42");
  await press("Cards", find("nav", "Drawers"));
  await press(/^Buy a card/);
  await press("Buy a card", document.querySelector('[role="alertdialog"]')!);
  expect(page()).toMatch(/Foraging/);
  await press("Take the Food");

  await press("View the hand");
  await press("Play Caravan");
  await press(/^Wood/, document.querySelector('[role="dialog"]')!);
  await press("Play Caravan");
  expect(page()).toMatch(/\+\d+ wood/i);
  await press("Done");
});

it("plays a round against three bots and hands the turn back to the person", async () => {
  window.localStorage.setItem(
    "hegemony-dev-seats",
    JSON.stringify({ 0: "human", 1: "easy", 2: "easy", 3: "easy" }),
  );
  await open("/?dev=trade&seed=42");
  await holdEndTurn();

  // Each bot takes its turn under a banner that names it; an offer waits for an answer.
  const acted = new Set<string>();
  const back = () => find("button", /^End turn/) ?? document.querySelector('[role="dialog"]');
  for (let second = 0; second < 240 && !back(); second++) {
    const banner = document.querySelector('[data-c="bot-banner"]')?.textContent ?? "";
    for (const rival of ["Nikos", "Theron", "Kyros"]) if (banner.includes(rival)) acted.add(rival);
    if (find("button", /offers (Damon|the table)/)) {
      await press(/offers (Damon|the table)/);
      if (find("button", /declines$/)) await press(/declines$/);
    }
    await pass(1000);
  }
  expect(back()).toBeTruthy();
  expect(acted.size).toBe(3);
});
