import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

async function visitGame(page: Page, path: string) {
  await page.goto(path);
  await page.locator(".living-map[data-ready]").waitFor();
}

/** Mark the current document so any full-page reload wipes the sentinel. */
async function markSameDocument(page: Page) {
  await page.evaluate(() => {
    (window as Window & { __sameDocument?: boolean }).__sameDocument = true;
  });
}

async function expectSameDocument(page: Page) {
  const same = await page.evaluate(
    () => (window as Window & { __sameDocument?: boolean }).__sameDocument === true,
  );
  expect(same).toBe(true);
}

test("post-game Inspect the board shows persistent action bar and supports reopening results and in-app rematch", async ({
  page,
}) => {
  await visitGame(page, "/?dev=race&seed=42");
  await markSameDocument(page);

  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  const hero = modal.locator(".ageHeroArt");
  await expect(hero).toBeVisible();
  expect(await hero.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect(modal.getByRole("heading")).toContainText("rules the Hegemony");
  await expect(modal.locator(".ageStandings")).toContainText("pts");

  // Expanding More details smoothly collapses the photograph and extends player columns vertically.
  await modal.getByRole("button", { name: /More details/ }).click();
  await expect(modal).toHaveClass(/is-detailed/);
  await expect(modal.getByRole("button", { name: /Less details/ })).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await modal.getByRole("button", { name: /Less details/ }).click();
  await expect(modal).not.toHaveClass(/is-detailed/);
  await expect(hero).toBeVisible();

  await expect(modal.getByRole("button", { name: "Rematch (Same Table, New Seed)" })).toBeVisible();
  await expect(modal.getByRole("button", { name: "Replay Seed" })).toBeVisible();
  await expect(modal.getByRole("button", { name: "Return to Lobby" })).toBeVisible();

  // Dismissing results to inspect the board shows the persistent top bar — no soft-trap.
  await modal.getByRole("button", { name: "Inspect the board" }).click();
  await expect(modal).toBeHidden();

  const bar = page.getByRole("complementary", { name: "Match ended" });
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("Match Ended");
  await expect(bar.getByRole("button", { name: "View Results" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Rematch" })).toBeVisible();
  await expect(bar.getByRole("button", { name: "Return to Lobby" })).toBeVisible();

  // Player can inspect tiles on the finished board and still reopen the results tablet.
  await page.locator(".lm-tile").first().click();
  await expect(bar).toBeVisible();
  await bar.getByRole("button", { name: "View Results" }).click();
  await expect(modal).toBeVisible();
  await expect(bar).toBeHidden();

  // Rematch starts a fresh match on a new seed cleanly in-app without a browser reload.
  await modal.getByRole("button", { name: "Rematch (Same Table, New Seed)" }).click();
  await page.locator(".living-map[data-ready]").waitFor();
  await expectSameDocument(page);
  await expect(page.getByRole("complementary", { name: "Match ended" })).toHaveCount(0);
  await expect(page.locator(".map-caption")).toContainText("Select a tile for your metropolis");
});

test("post-game Replay Seed restarts on the same seed cleanly in-app", async ({ page }) => {
  await visitGame(page, "/?dev=age-end&seed=77");
  await markSameDocument(page);

  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await modal.getByRole("button", { name: "Replay Seed" }).click();
  await page.locator(".living-map[data-ready]").waitFor();
  await expectSameDocument(page);
  await expect(page.locator(".map-caption")).toContainText("Select a tile for your metropolis");

  // Confirm via Menu's Restart Match prompt that the restarted match kept seed 77.
  await page.locator('[data-c="menu-btn"]').click();
  await page.getByRole("button", { name: "Restart Match" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toContainText("seed 77");
  await confirm.getByRole("button", { name: "Cancel" }).click();
});

test("in-game Menu Restart Match and Return to Lobby confirm and preserve custom lobby table in-app", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".lobby")).toBeVisible();
  await markSameDocument(page);

  // Configure a custom 3-seat Continental table with a named seat.
  await page.getByRole("group", { name: "Seats" }).getByRole("button", { name: "3" }).click();
  await page
    .getByRole("group", { name: "Board" })
    .getByRole("button", { name: "Continental" })
    .click();
  const nameInput = page.getByRole("textbox", { name: "Seat 1 name" });
  await nameInput.fill("Athena");
  const initialSeed = await page.locator(".lb-seed-input").inputValue();

  await page.getByRole("button", { name: "Begin the game" }).click();
  await page.locator(".living-map[data-ready]").waitFor({ timeout: 20_000 });
  await expect(page.locator(".lobby")).toHaveCount(0);
  await expectSameDocument(page);
  // Move the pointer off Begin the game so the landing resting shield clears.
  await page.mouse.move(10, 10);
  await expect(page.locator(".resting")).toHaveCount(0);

  // Menu -> Restart Match confirms (cancel leaves match alone, confirm restarts on same seed).
  await page.locator('[data-c="menu-btn"]').click();
  await page.getByRole("button", { name: "Restart Match" }).click();
  const restartConfirm = page.getByRole("alertdialog");
  await expect(restartConfirm).toBeVisible();
  await expect(restartConfirm).toContainText(`seed ${initialSeed}`);
  await restartConfirm.getByRole("button", { name: "Cancel" }).click();
  await expect(restartConfirm).toBeHidden();

  await page.locator('[data-c="menu-btn"]').click();
  await page.getByRole("button", { name: "Restart Match" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Restart Match" }).click();
  await page.locator(".living-map[data-ready]").waitFor();
  await expectSameDocument(page);

  // Menu -> Return to Lobby confirms and restores the custom 3-seat Continental table in-app.
  await page.locator('[data-c="menu-btn"]').click();
  await page.getByRole("button", { name: "Return to Lobby" }).click();
  const lobbyConfirm = page.getByRole("alertdialog");
  await expect(lobbyConfirm).toBeVisible();
  await lobbyConfirm.getByRole("button", { name: "Return to Lobby" }).click();

  await expect(page.locator(".lobby")).toBeVisible();
  await expect(page.locator(".game")).toHaveCount(0);
  await expectSameDocument(page);
  await expect(page.getByRole("textbox", { name: "Seat 1 name" })).toHaveValue("Athena");
  await expect(
    page.getByRole("group", { name: "Seats" }).getByRole("button", { name: "3" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    page.getByRole("group", { name: "Board" }).getByRole("button", { name: "Continental" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".lb-seed-input")).toHaveValue(initialSeed);
});
