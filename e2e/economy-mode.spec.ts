import { expect, test } from "@playwright/test";

const MAPS = [
  { id: "archipelago", url: "/?dev=late-game" },
  { id: "continental", url: "/?dev=mid-game&board=continental&seed=42" },
  { id: "fixed", url: "/?dev=mid-game&board=scenario&seed=42" },
] as const;

const VIEWPORTS = [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;

for (const map of MAPS) {
  test(`Economy mode (${map.id}): readouts avoid X/Y fractions, separate open tiles from producing settlements, and stay overlap-free`, async ({
    page,
  }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(VIEWPORTS[0]);
    await page.goto(map.url);
    await page.locator(".living-map[data-ready]").waitFor({ timeout: 90_000 });
    await page.evaluate(() => document.fonts.ready);

    const modalBtn = page.locator('[aria-modal="true"] button').last();
    for (let i = 0; i < 4 && (await modalBtn.count()); i++) {
      await modalBtn.click();
      await page.waitForTimeout(250);
    }

    await page.mouse.move(80, 120);
    await page.keyboard.press("3");
    await expect(
      page.getByRole("group", { name: "Map mode" }).getByRole("button", { name: "Economy" }),
    ).toHaveAttribute("aria-pressed", "true");

    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await page.waitForTimeout(450);

      const audit = await page.evaluate(() => {
        const stage = document.querySelector(".living-map") as HTMLElement;
        const visible = [...stage.querySelectorAll(".lm-eco")].filter((el) => {
          const parent = el.closest("[data-wx]");
          if (parent && getComputedStyle(parent).display === "none") return false;
          return Number(getComputedStyle(el).opacity) > 0.1;
        });

        const hasSlash = visible.some((el) => (el.textContent ?? "").includes("/"));
        const producing = visible.filter((el) => el.classList.contains("is-producing"));
        const idle = visible.filter((el) => el.classList.contains("is-idle"));
        const empty = visible.filter((el) => el.classList.contains("empty"));

        const producingHasIconAndPip = producing.every(
          (el) => el.querySelector(".rd-res") !== null && el.querySelector(".rd-pip") !== null,
        );
        const emptyHasOpenLabel = empty.every(
          (el) =>
            el.querySelector(".rd-pip") !== null &&
            (el.textContent ?? "").toLowerCase().includes("free"),
        );
        const emptyStyle = empty[0] ? getComputedStyle(empty[0]) : null;
        const producingStyle = producing[0] ? getComputedStyle(producing[0]) : null;
        const distinctStyles =
          emptyStyle !== null &&
          producingStyle !== null &&
          emptyStyle.borderTopStyle === "dashed" &&
          producingStyle.borderTopStyle === "solid" &&
          emptyStyle.backgroundColor !== producingStyle.backgroundColor;

        const rects = visible.map((el) => ({
          text: el.textContent?.trim() ?? "",
          r: el.getBoundingClientRect(),
        }));
        const overlaps: string[] = [];
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i];
            const b = rects[j];
            const ix = Math.max(0, Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left));
            const iy = Math.max(0, Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top));
            if (ix * iy > 4) {
              overlaps.push(`${a.text} <> ${b.text} (${Math.round(ix)}x${Math.round(iy)})`);
            }
          }
        }

        return {
          total: visible.length,
          producingCount: producing.length,
          idleCount: idle.length,
          emptyCount: empty.length,
          hasSlash,
          producingHasIconAndPip,
          emptyHasOpenLabel,
          distinctStyles,
          overlaps,
        };
      });

      expect(audit.total, `${map.id} ${vp.width}x${vp.height} eco chips`).toBeGreaterThan(10);
      expect(audit.producingCount, `${map.id} ${vp.width}x${vp.height} producing`).toBeGreaterThan(
        0,
      );
      expect(audit.emptyCount, `${map.id} ${vp.width}x${vp.height} open tiles`).toBeGreaterThan(0);
      expect(audit.hasSlash, `${map.id} ${vp.width}x${vp.height} no slash notation`).toBe(false);
      expect(
        audit.producingHasIconAndPip,
        `${map.id} ${vp.width}x${vp.height} resource icon + open-slot pip`,
      ).toBe(true);
      expect(
        audit.emptyHasOpenLabel,
        `${map.id} ${vp.width}x${vp.height} open tiles clearly labelled free`,
      ).toBe(true);
      expect(
        audit.distinctStyles,
        `${map.id} ${vp.width}x${vp.height} distinct open vs producing styles`,
      ).toBe(true);
      expect(audit.overlaps, `${map.id} ${vp.width}x${vp.height} eco chip overlaps`).toEqual([]);
    }
  });
}
