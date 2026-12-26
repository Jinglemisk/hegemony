import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

async function visit(page: Page, path: string) {
  await page.goto(path);
  await page.locator(".living-map[data-ready]").waitFor();
}

test("setup placement banner adapts with icons as human and bots place settlements", async ({
  page,
}) => {
  test.slow();
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "hegemony-dev-seats",
      JSON.stringify({ 0: "human", 1: "master", 2: "master", 3: "master" }),
    );
    window.localStorage.setItem("hegemony.botSpeed", "normal");
  });

  await visit(page, "/?setup=manual&seed=42&board=scenario");

  const setupBanner = page.locator('[data-c="setup-banner"]');
  await expect(setupBanner).toBeVisible();
  await expect(setupBanner).toContainText(/Place your Metropolis/i);
  expect(await setupBanner.locator("img.richIcon").count()).toBeGreaterThanOrEqual(2);

  // Place seat 0's metropolis on Hex -2,0.
  await page.getByRole("button", { name: /Hex -2,0,/ }).click();
  await page.getByRole("button", { name: "Place metropolis" }).click();

  // Immediately adapts to announce seat 0's placement with tile slots + resource/terrain icon.
  await expect(setupBanner).toContainText(
    /placed a Metropolis on the tile \d+ (Wood|Food|Stone|Hill)/i,
  );
  expect(await setupBanner.locator("img.richIcon").count()).toBeGreaterThanOrEqual(2);

  // Bots place step-by-step: pace toggle is shown and accelerates from 1× -> 2× -> Skip.
  const paceToggle = setupBanner.locator('[data-c="bot-pace"]');
  await expect(paceToggle).toBeVisible();
  await paceToggle.click();
  await expect(paceToggle).toHaveText("2×");
  await paceToggle.click();
  // Switching to Instant persists immediately (bots may finish placing before the next paint).
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("hegemony.botSpeed")))
    .toBe("instant");

  // Once bots finish their metropolis + founding-colony snake placements, it returns to human for Colony.
  await expect(setupBanner).toContainText(/Place your founding Colony/i, { timeout: 15_000 });
  await expect(setupBanner).toContainText(
    /placed a Colony on the tile \d+ (Wood|Food|Stone|Hill)/i,
  );
});

test("bot turns step visibly with live rival banner, Menu AI pace, and Space speed-up", async ({
  page,
}) => {
  test.slow();
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "hegemony-dev-seats",
      JSON.stringify({ 0: "human", 1: "master", 2: "master", 3: "master" }),
    );
    window.localStorage.setItem("hegemony.botSpeed", "normal");
  });

  await visit(page, "/?dev=trade&seed=42");

  // Menu exposes the persistent AI pace control (Normal / Fast / Instant).
  await page.locator('[data-c="menu-btn"]').click();
  const aiPaceGroup = page.getByRole("group", { name: "AI pace" });
  await expect(aiPaceGroup).toBeVisible();
  await expect(aiPaceGroup.getByRole("button", { name: "Normal" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.keyboard.press("Escape");

  // End the human's turn so the three bots take paced turns visibly.
  const endTurn = page.getByRole("button", { name: /^End turn/i });
  await endTurn.focus();
  await page.keyboard.down("Enter");
  await page.waitForTimeout(900);
  await page.keyboard.up("Enter");

  // The non-intrusive AI-turn banner appears and names the acting rival.
  const botBanner = page.locator('[data-c="bot-banner"]');
  await expect(botBanner).toBeVisible();
  await expect(botBanner).toContainText(/’s turn|Fate card|Rival card|Assembly/i);

  // One-click pace toggle switches Normal (1×) -> Fast (2×) and persists the setting.
  const paceBtn = botBanner.locator('[data-c="bot-pace"]');
  await expect(paceBtn).toHaveText("1×");
  await paceBtn.click();
  await expect
    .poll(() => page.evaluate(() => window.localStorage.getItem("hegemony.botSpeed")))
    .toBe("fast");
  await expect(paceBtn).toHaveText("2×");

  // Move focus to the map so holding Space accelerates bot turns without pressing a button.
  await page.locator(".living-map").focus();
  await page.keyboard.down("Space");
  // If bots aren't paused on an incoming offer, Space shows the live Fast boost indicator.
  await page.waitForTimeout(300);
  await page.keyboard.up("Space");

  // Bots may pause on an incoming trade offer to Damon — answer any open offer so the
  // round finishes cleanly and returns control to the human (or opens Year II).
  const offerAlarm = page.getByRole("button", { name: /offers (Damon|the table)/i }).first();
  const humanTurnOrModal = page
    .getByRole("dialog")
    .or(page.getByRole("button", { name: /^End turn/i }));

  for (let round = 0; round < 30; round += 1) {
    if (await humanTurnOrModal.isVisible()) break;
    if (await offerAlarm.isVisible()) {
      await expect(botBanner).toContainText(/offered a trade/i);
      await offerAlarm.click();
      const decline = page.getByRole("button", { name: /declines$/i }).first();
      if (await decline.isVisible()) {
        await decline.click();
      }
      await page.keyboard.press("Escape");
    }
    await page.waitForTimeout(350);
  }

  await expect(humanTurnOrModal).toBeVisible({ timeout: 15_000 });
});
