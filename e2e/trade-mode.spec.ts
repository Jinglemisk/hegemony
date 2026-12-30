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
  test(`Trade mode (${map.id}): Port chips stay collision-free and capital hints show at overview zoom`, async ({
    page,
  }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(VIEWPORTS[0]);
    await page.goto(map.url);
    await page.locator(".living-map[data-ready]").waitFor({ timeout: 90_000 });
    await page.evaluate(() => document.fonts.ready);

    // Dismiss any opening modal (e.g. a Fate card on the late-game snapshot).
    const modalBtn = page.locator('[aria-modal="true"] button').last();
    for (let i = 0; i < 4 && (await modalBtn.count()); i++) {
      await modalBtn.click();
      await page.waitForTimeout(250);
    }

    await page.mouse.move(80, 120);
    await page.keyboard.press("4");
    await expect(
      page.getByRole("group", { name: "Map mode" }).getByRole("button", { name: "Trade" }),
    ).toHaveAttribute("aria-pressed", "true");

    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      // Wait for ResizeObserver fit + settleLabels rest pass.
      await page.waitForTimeout(450);

      const audit = await page.evaluate(() => {
        const stage = document.querySelector(".living-map") as HTMLElement;
        const aHint = Number(stage.style.getPropertyValue("--a-hint"));
        const hintOn = stage.classList.contains("hint-on");

        const visibleRect = (el: Element) => {
          const cs = getComputedStyle(el);
          if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) < 0.05) {
            return null;
          }
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 ? r : null;
        };

        type Item = { kind: string; label: string; rect: DOMRect; z: number };
        const items: Item[] = [];
        const collect = (selector: string, kind: string, labelFn: (el: Element) => string) => {
          for (const el of stage.querySelectorAll(selector)) {
            const parent = el.closest("[data-wx]");
            if (parent && getComputedStyle(parent).display === "none") continue;
            const rect = visibleRect(el);
            if (!rect) continue;
            items.push({
              kind,
              label: labelFn(el),
              rect,
              z: Number(getComputedStyle(parent ?? el).zIndex) || 0,
            });
          }
        };

        collect(".lm-chip[data-alpha='port']", "port", (el) => el.textContent?.trim() || "port");
        collect(".lm-res", "res", (el) => el.textContent?.trim() || "res");
        collect(".lm-plate", "plate", (el) => el.textContent?.trim() || "plate");
        collect(".lm-hint", "hint", (el) => (el as HTMLElement).dataset.hintTile || "hint");
        collect(
          ".lm-moor > b",
          "good-icon",
          (el) => el.closest(".lm-moor")?.getAttribute("data-vertex-id") || "good",
        );
        collect(".lm-moor .m-name", "good-name", (el) => el.textContent?.trim() || "good-name");
        collect(".lm-ship", "ship", (el) => el.textContent?.trim() || "ship");

        const overlaps: string[] = [];
        for (let i = 0; i < items.length; i++) {
          for (let j = i + 1; j < items.length; j++) {
            const a = items[i];
            const b = items[j];
            const ix = Math.max(
              0,
              Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left),
            );
            const iy = Math.max(
              0,
              Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top),
            );
            if (ix * iy <= 4) continue;
            // Ignore the intentional small tuck between a tile's resource badge and its own plate.
            const isResPlate =
              (a.kind === "res" && b.kind === "plate") || (a.kind === "plate" && b.kind === "res");
            if (isResPlate && iy <= 6) continue;
            overlaps.push(
              `${a.kind}:${a.label} <> ${b.kind}:${b.label} (${Math.round(ix)}x${Math.round(iy)})`,
            );
          }
        }

        const chromeRects = [...document.querySelectorAll("[data-exclude], .rd-legend")]
          .map((el) => el.getBoundingClientRect())
          .filter((r) => r.width > 0 && r.height > 0);
        const chromeOverlaps: string[] = [];
        for (const it of items) {
          if (!["port", "hint", "good-name"].includes(it.kind)) continue;
          for (const c of chromeRects) {
            const ix = Math.max(
              0,
              Math.min(it.rect.right, c.right) - Math.max(it.rect.left, c.left),
            );
            const iy = Math.max(
              0,
              Math.min(it.rect.bottom, c.bottom) - Math.max(it.rect.top, c.top),
            );
            if (ix * iy > 4) {
              chromeOverlaps.push(
                `${it.kind}:${it.label} <> chrome (${Math.round(ix)}x${Math.round(iy)})`,
              );
            }
          }
        }

        const portItems = items.filter((it) => it.kind === "port");
        // Non-capital tile tags stack by screen y (< 5_000); capital tags with Trade hints
        // lift to 100_000; Port chips lift to 50_000 so they never slice behind tile badges.
        const plainResMaxZ = Math.max(
          0,
          ...items.filter((it) => it.kind === "res" && it.z < 50_000).map((it) => it.z),
        );
        const portAboveRes = portItems.every((p) => p.z > plainResMaxZ);

        return {
          aHint,
          hintOn,
          ports: portItems.length,
          hints: items.filter((it) => it.kind === "hint").length,
          portAboveRes,
          overlaps,
          chromeOverlaps,
        };
      });

      expect(audit.ports, `${map.id} ${vp.width}x${vp.height} ports`).toBeGreaterThan(0);
      expect(audit.portAboveRes, `${map.id} ${vp.width}x${vp.height} port zIndex`).toBe(true);
      expect(audit.hintOn, `${map.id} ${vp.width}x${vp.height} hint-on`).toBe(true);
      expect(audit.aHint, `${map.id} ${vp.width}x${vp.height} --a-hint`).toBeGreaterThan(0.95);
      expect(audit.hints, `${map.id} ${vp.width}x${vp.height} capital hints`).toBe(4);
      expect(audit.overlaps, `${map.id} ${vp.width}x${vp.height} label overlaps`).toEqual([]);
      expect(audit.chromeOverlaps, `${map.id} ${vp.width}x${vp.height} chrome overlaps`).toEqual(
        [],
      );
    }
  });
}
