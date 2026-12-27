import { expect, test } from "@playwright/test";

test("in-game music player toggle, volume, previous/next song, and adaptive mood", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));

  // 1. Lobby: open the plain music popover, verify Lobby mood and prev/next/volume/toggle
  await page.goto("/");
  await page.locator('[data-c="music-btn"]').waitFor();
  await page.locator('[data-c="music-btn"]').click();

  const pop = page.getByRole("dialog", { name: "Music player" });
  await expect(pop).toBeVisible();
  await expect(pop.locator(".mus-mood-tag")).toHaveText("Lobby");

  const firstTitle = await pop.locator(".mus-now-title").textContent();
  await pop.locator('[data-c="music-next"]').click();
  await expect(pop.locator(".mus-now-title")).not.toHaveText(firstTitle ?? "");
  await pop.locator('[data-c="music-prev"]').click();
  await expect(pop.locator(".mus-now-title")).toHaveText(firstTitle ?? "");

  await pop.locator('[data-c="music-volume"]').fill("42");
  await expect(pop.locator('[data-c="music-volume-readout"]')).toHaveText("42%");

  const toggleBtn = pop.locator('[data-c="music-play-toggle"]');
  await toggleBtn.click();
  await expect(toggleBtn).toContainText(/Play|Pause/);

  // 2. In-game board: verify TopBar music toggle and persisted volume
  await page.goto("/?dev=late-game&seed=42");
  await page.locator(".living-map[data-ready]").waitFor();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Lose the Food", exact: true })
    .click();

  await page.locator('[data-c="music-btn"]').click();
  await expect(page.getByRole("dialog", { name: "Music player" })).toBeVisible();
  await expect(page.locator('[data-c="music-volume-readout"]')).toHaveText("42%");
  await page.keyboard.press("Escape");

  // 3. Assembly state switches adaptive mood tag to Assembly
  await page.goto("/?dev=assembly&seed=42");
  await page.locator(".living-map[data-ready]").waitFor();
  await page.getByRole("button", { name: /Minimise/ }).click();
  await page.locator('[data-c="music-btn"]').click();
  await expect(
    page.getByRole("dialog", { name: "Music player" }).locator(".mus-mood-tag"),
  ).toHaveText("Assembly");

  expect(errors).toEqual([]);
});
