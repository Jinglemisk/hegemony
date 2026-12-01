/**
 * The map's picture and its cost: opens the late-game board on the real graphics card,
 * saves named stills and prints what a frame costs, so a change to the 3D map is judged
 * before and after. Nothing else checks the picture: the browser test draws in software,
 * where the map stops its ambient motion.
 *
 * The stills are taken under reduced motion, which holds the sea and its life at time
 * zero, so two runs of the same code give the same picture. The counts come from wrapping
 * the page's WebGL calls; the app has no hook for this.
 *
 * Usage:  npm run map:capture -- [--out <name>] [--query <extra url params>] [--stills] [--numbers]
 * Output: .playwright-mcp/map/<name>/*.png and numbers.json, and a printed table
 */
import { chromium } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "vite";
/* global window, document, HTMLCanvasElement, HTMLElement, Element, WebGL2RenderingContext */

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? null : (process.argv[i + 1] ?? "");
};
const flag = (name) => process.argv.includes(`--${name}`);
const both = !flag("stills") && !flag("numbers");
const OUT = `${process.cwd()}/.playwright-mcp/map/${arg("out") ?? "latest"}`;
const QUERY = arg("query") ? `&${arg("query")}` : "";
const VIEW = { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 };
const MODES = ["terrain", "political", "economy", "trade"];
/** Wheel clicks from the opening view: just past the threshold, and near the closest. */
const ZOOMS = { close: 5, closest: 12 };

await mkdir(OUT, { recursive: true });
const server = await createServer({ server: { port: 0, strictPort: false }, logLevel: "error" });
await server.listen();
const base = server.resolvedUrls.local[0];
const browser = await chromium.launch({
  channel: "chromium",
  args: ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu"],
});

/** Runs in the page before the app: counts draws, size reads and script time. */
const PROBE = () => {
  const cap = {
    calls: 0,
    tris: 0,
    inst: 0,
    reads: 0,
    frames: [],
    hold: false,
    queue: [],
    gl: null,
  };
  window.__cap = cap;
  const proto = WebGL2RenderingContext.prototype;
  const count = (name, of) => {
    const real = proto[name];
    proto[name] = function (...a) {
      const [mode, n, k] = of(a);
      cap.calls += 1;
      cap.inst += k;
      if (mode === 4) cap.tris += (n / 3) * k;
      return real.apply(this, a);
    };
  };
  count("drawArrays", ([m, , n]) => [m, n, 1]);
  count("drawElements", ([m, n]) => [m, n, 1]);
  count("drawArraysInstanced", ([m, , n, k]) => [m, n, k]);
  count("drawElementsInstanced", ([m, n, , , k]) => [m, n, k]);
  const context = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (...a) {
    const made = context.apply(this, a);
    if (made instanceof WebGL2RenderingContext) cap.gl = made;
    return made;
  };
  const rect = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function () {
    cap.reads += 1;
    return rect.call(this);
  };
  for (const key of ["offsetWidth", "offsetHeight"]) {
    const { get } = Object.getOwnPropertyDescriptor(HTMLElement.prototype, key);
    Object.defineProperty(HTMLElement.prototype, key, {
      configurable: true,
      get() {
        cap.reads += 1;
        return get.call(this);
      },
    });
  }
  const real = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) =>
    real((t) => {
      if (cap.hold) {
        cap.queue.push(cb);
        return;
      }
      const at = performance.now();
      const before = { calls: cap.calls, tris: cap.tris, inst: cap.inst, reads: cap.reads };
      cb(t);
      if (cap.calls > before.calls)
        cap.frames.push({
          at,
          script: performance.now() - at,
          calls: cap.calls - before.calls,
          tris: cap.tris - before.tris,
          inst: cap.inst - before.inst,
          reads: cap.reads - before.reads,
        });
    });
  /** What a finished frame costs, script and GPU: many drawn back to back with the page's
   *  own frame callbacks, then read back, so the GPU runs at full clock. */
  cap.finished = async (n) => {
    cap.hold = true;
    await new Promise((done) => window.setTimeout(done, 120));
    const sync = () =>
      cap.gl.readPixels(0, 0, 1, 1, cap.gl.RGBA, cap.gl.UNSIGNED_BYTE, new Uint8Array(4));
    let t = performance.now();
    const pump = (k) => {
      for (let i = 0; i < k; i++) {
        const queue = cap.queue.splice(0);
        t += 34;
        // The callbacks ask for their next frame at once: take it without waiting.
        const ask = window.requestAnimationFrame;
        window.requestAnimationFrame = (cb) => cap.queue.push(cb);
        for (const cb of queue) cb(t);
        window.requestAnimationFrame = ask;
      }
    };
    // Each frame is finished before the next: several in flight would have the driver copy
    // every moving model's buffer, which no real frame pays.
    const times = [];
    for (let i = 0; i < n + 20; i++) {
      const drawn = cap.calls;
      const start = performance.now();
      pump(1);
      const script = performance.now() - start;
      sync();
      if (i >= 20 && cap.calls > drawn) times.push({ script, all: performance.now() - start });
    }
    if (times.length < n / 2) throw new Error("The map did not draw: no frame was timed.");
    cap.hold = false;
    for (const cb of cap.queue.splice(0)) window.requestAnimationFrame(cb);
    return times;
  };
};

const open = async (reducedMotion) => {
  const context = await browser.newContext({ ...VIEW, reducedMotion });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.error(`page error: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" || m.text().includes("is stale")) console.error(m.text());
  });
  await page.addInitScript(PROBE);
  await page.goto(`${base}?dev=late-game${QUERY}`);
  await page.locator(".living-map[data-ready]").waitFor({ timeout: 120_000 });
  await page.evaluate(() => document.fonts.ready);
  // The scene opens on the seat's Fate card, over the board: take it.
  const fate = page.locator('[aria-modal="true"] button').last();
  for (let i = 0; i < 3 && (await fate.count()); i++) {
    await fate.click();
    await page.waitForTimeout(900);
  }
  if (await fate.count()) throw new Error("A dialog still covers the map.");
  await page.waitForTimeout(1200);
  return page;
};
/** The tile the close views look at: the first capital clear of the chrome. */
const anchor = (page) =>
  page.evaluate(() => {
    const at = [...document.querySelectorAll(".lm-tag:has(.lm-plate.capital)")].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    });
    const mid = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const far = (p) => Math.hypot(p.x - mid.x, p.y - mid.y);
    return at.sort((a, b) => far(a) - far(b))[0];
  });
const zoom = async (page, at, clicks) => {
  await page.mouse.move(at.x, at.y);
  for (let i = 0; i < Math.abs(clicks); i++) {
    await page.mouse.wheel(0, clicks > 0 ? -100 : 100);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(900);
};
/** Over the top bar: clear of the tiles, and of the edge that pans the map. */
const park = (page) => page.mouse.move(1720, 28);

const renderer = async (page) =>
  page.evaluate(() => {
    const { gl } = window.__cap;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  });

if (both || flag("stills")) {
  const page = await open("reduce");
  const at = await anchor(page);
  let clicks = 0;
  for (const [level, n] of [["overview", 0], ...Object.entries(ZOOMS)]) {
    await zoom(page, at, n - clicks);
    clicks = n;
    for (const [i, mode] of MODES.entries()) {
      if (level === "closest" && mode !== "terrain") continue;
      await page.keyboard.press(String(i + 1));
      await park(page);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}/${level}-${mode}.png` });
    }
    await page.keyboard.press("1");
  }
  await page.context().close();
}

if (both || flag("numbers")) {
  const page = await open("no-preference");
  const name = await renderer(page);
  if (/swiftshader|llvmpipe|software/i.test(name)) {
    console.error(`Not on the graphics card (${name}): these numbers would mean nothing.`);
    process.exitCode = 1;
  }
  const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;
  /** The GPU's clock and other work only ever add: the quick tenth repeats between runs. */
  const quickest = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 10)] ?? 0;
  const reset = () => page.evaluate(() => (window.__cap.frames.length = 0));
  const read = async () => {
    const frames = await page.evaluate(() => window.__cap.frames.slice());
    const span = (frames.at(-1).at - frames[0].at) / 1000;
    const gaps = frames.slice(1).map((f, i) => f.at - frames[i].at);
    const of = (key) => median(frames.map((f) => f[key]));
    return { frames, fps: (frames.length - 1) / span, gaps, of };
  };
  const at = await anchor(page);
  const result = { renderer: name };
  for (const [level, clicks] of [
    ["overview", 0],
    ["close", ZOOMS.close],
  ]) {
    await zoom(page, at, clicks);
    await park(page);
    await reset();
    await page.waitForTimeout(4000);
    const still = await read();
    // Turning keeps the zoom, so the level's own look is what is measured.
    await page.locator(".living-map").focus();
    await reset();
    const end = Date.now() + 4000;
    for (let i = 0; Date.now() < end; i++) {
      await page.keyboard.press(i % 8 < 4 ? "q" : "e");
      await page.waitForTimeout(60);
    }
    const moving = await read();
    await page.waitForTimeout(600);
    const finished = await page.evaluate(() => window.__cap.finished(240));
    // The frames above ran the map's clock ahead of the page's: let the page catch up.
    await page.waitForTimeout(10_000);
    result[level] = {
      "Draw calls per frame": still.of("calls"),
      "Triangles per frame": Math.round(still.of("tris")),
      "Instances per frame": still.of("inst"),
      "Frames a second, camera still": +still.fps.toFixed(1),
      "Frames a second, camera moving": +moving.fps.toFixed(1),
      "Frames later than 20 ms, moving": moving.gaps.filter((g) => g > 20).length,
      "Script ms a frame, still": +still.of("script").toFixed(2),
      "Script ms a frame, moving": +moving.of("script").toFixed(2),
      "HTML sizes read a frame, moving": moving.of("reads"),
      "Finished frame ms (script + GPU)": +quickest(finished.map((f) => f.all)).toFixed(2),
      "Of it script ms": +quickest(finished.map((f) => f.script)).toFixed(2),
    };
    await page.keyboard.press("0");
    await page.waitForTimeout(900);
  }
  console.log(`Renderer: ${name}`);
  console.table(
    Object.fromEntries(
      Object.keys(result.overview).map((k) => [
        k,
        { overview: result.overview[k], close: result.close[k] },
      ]),
    ),
  );

  // Triangles by model, from the kit and the layout themselves.
  const load = (path) => server.ssrLoadModule(path);
  const [{ createTemplates }, { layoutMap }, { boardShape, mapModel, shapeKey }] =
    await Promise.all([
      load("/src/components/frame/map3d/models.ts"),
      load("/src/components/frame/map3d/layout.ts"),
      load("/src/components/frame/map3d/mapModel.ts"),
    ]);
  const { settlementNames } = await load("/src/ui/settlementNames.ts");
  const { getAuthoredGameContent } = await load("/src/game/content.ts");
  const { createGameDefinition } = await load("/src/game/definition.ts");
  const { GAME_MODES, boardRulesetPatch, deriveRuleset } = await load("/src/game/ruleset.ts");
  // The board as `npm run dev:late-game` stored it, with its definition given back.
  const { state } = JSON.parse(await readFile("src/dev/late-game.json", "utf8"));
  const ruleset = deriveRuleset(GAME_MODES.standard.ruleset, boardRulesetPatch("archipelago"));
  const definition = createGameDefinition({ ruleset, content: getAuthoredGameContent() });
  const G = { ...state, definition, ruleset: definition.ruleset };
  const shape = boardShape(shapeKey(G.board.tiles));
  const layout = layoutMap(mapModel(G, shape, settlementNames(G.board.tiles)), G.seed);
  const tris = (g) => (g.index ?? g.getAttribute("position")).count / 3;
  result.models = Object.entries(createTemplates())
    .map(([model, tpl]) => {
      const n = (layout.models[model]?.length ?? 0) + (layout.figures[model]?.length ?? 0);
      const shaded = n * tpl.meshes.reduce((sum, [, g]) => sum + tris(g), 0);
      return { model, n, shaded, hull: tpl.outline ? n * tris(tpl.outline) : 0 };
    })
    .filter((row) => row.n)
    .sort((a, b) => b.shaded + b.hull - a.shaded - a.hull);
  console.table(result.models.slice(0, 14));
  await writeFile(`${OUT}/numbers.json`, JSON.stringify(result, null, 2));
}

await browser.close();
await server.close();
console.log(`Saved to ${OUT}`);
