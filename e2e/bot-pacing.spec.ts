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

  // Hold Space while bots place to speed through opening setup back to the human's Colony turn.
  await page.locator(".living-map").focus();
  await page.keyboard.down("Space");
  await expect(setupBanner).toContainText(/Place your founding Colony/i, { timeout: 15_000 });
  await page.keyboard.up("Space");
  await expect(setupBanner).toContainText(
    /placed a Colony on the tile \d+ (Wood|Food|Stone|Hill)/i,
  );
});

test("bot turns step visibly with live rival banner and Space speed-up", async ({ page }) => {
  test.slow();
  await page.addInitScript(() => {
    window.localStorage.setItem(
      "hegemony-dev-seats",
      JSON.stringify({ 0: "human", 1: "master", 2: "master", 3: "master" }),
    );
  });

  await visit(page, "/?dev=trade&seed=42");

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

  // Hold Space while bots act (pausing briefly to decline any bot trade offers) so the
  // round accelerates cleanly and returns control to the human (or opens Year II).
  const offerAlarm = page.getByRole("button", { name: /offers (Damon|the table)/i }).first();
  const humanTurnOrModal = page
    .getByRole("dialog")
    .or(page.getByRole("button", { name: /^End turn/i }));

  await page.locator(".living-map").focus();
  await page.keyboard.down("Space");
  try {
    for (let round = 0; round < 30; round += 1) {
      if (await humanTurnOrModal.isVisible()) break;
      if (await offerAlarm.isVisible()) {
        await page.keyboard.up("Space");
        await expect(botBanner).toContainText(/offered a trade/i);
        await offerAlarm.click();
        const decline = page.getByRole("button", { name: /declines$/i }).first();
        if (await decline.isVisible()) {
          await decline.click();
        }
        await page.keyboard.press("Escape");
        await page.locator(".living-map").focus();
        await page.keyboard.down("Space");
      }
      await page.waitForTimeout(300);
    }
    await expect(humanTurnOrModal).toBeVisible({ timeout: 15_000 });
  } finally {
    await page.keyboard.up("Space");
  }
});
